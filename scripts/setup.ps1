<#
  Oppsett av GitHub for kontotjenesten (hofstadnet/account). Kjøres én gang på PC-en i vanlig Windows PowerShell
  (5.1) eller PowerShell 7, i mappen til repoet. Kan kjøres på nytt: det som alt finnes, hoppes over.

    gh auth login        # første gang, logg inn som eieren av repoet
    powershell -ExecutionPolicy Bypass -File scripts\setup.ps1

  Det skriptet gjør:
    1. Lager miljøet production, som bare main kan bruke.
    2. Kopierer repovariabelen CLOUDFLARE_ACCOUNT_ID fra hofstadnet/wx.
    3. Lager tokenet account-deploy i Cloudflare (Workers Scripts Edit og D1 Edit for kontoen) og legger det i
       CLOUDFLARE_DEPLOY_TOKEN. Du lager bare et oppstartstoken, som ikke lagres.
    4. Spør om e-postadressen og navnet til eieren (OWNER_EMAIL, OWNER_NAME). Eieren slipper alltid inn og er admin.
    5. Med -Backup: lager bøtta account-backup for sikkerhetskopien (src/backup.js), og gir lesetokenet for kopien
       utenfor Cloudflare (hofstadnet-offsite-read) lov til å lese den. Trenger et eget oppstartstoken.
    6. Tilbyr å starte publiseringen.
  Ingen verdier står i repoet. Med -Replace lages token og eier på nytt.
#>
param(
  [string]$Repo = '',
  [string]$SharedFrom = 'hofstadnet/wx',
  [switch]$Replace,
  [switch]$Backup
)
# Continue, ikke Stop: i Windows PowerShell 5.1 blir feilmeldinger fra gh på stderr ellers en stoppende feil før
# skriptet rekker å lese svaret. Hvert kall sjekker $LASTEXITCODE, og throw stopper alltid.
$ErrorActionPreference = 'Continue'
$utf8 = New-Object System.Text.UTF8Encoding $false
$OutputEncoding = $utf8
[Console]::OutputEncoding = $utf8

if (-not (Get-Command gh -ErrorAction SilentlyContinue)) { throw 'Fant ikke gh. Installer GitHub CLI: winget install GitHub.cli' }
gh auth status *> $null
if ($LASTEXITCODE -ne 0) { throw 'Ikke logget inn i gh. Kjør: gh auth login' }

if (-not $Repo) { $Repo = gh repo view --json nameWithOwner --jq '.nameWithOwner' 2>$null }
if (-not $Repo) { throw 'Fant ikke repoet. Kjør skriptet i mappen til repoet, eller gi -Repo eier/navn.' }
Write-Host "Repo: $Repo"

function Read-Secret([string]$Prompt) {
  $s = Read-Host -AsSecureString $Prompt
  $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }
}
function Set-EnvSecret([string]$Name, [string]$Value) {
  # --body, ikke røret: et rør kan legge til BOM eller linjeskift, og da blir hemmeligheten feil uten feilmelding
  gh secret set $Name --repo $Repo --env production --body $Value 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Fikk ikke lagret $Name i production." }
  Write-Host "  $Name lagret i production."
}

# 1. Miljøet production, bare main
$tmp = [IO.Path]::GetTempFileName()
try {
  [IO.File]::WriteAllText($tmp, '{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}', $utf8)
  gh api -X PUT "repos/$Repo/environments/production" --input $tmp 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Fikk ikke laget miljøet production. Er repoet offentlig? Private repoer har ikke miljøer på GitHub Free.' }
} finally { Remove-Item -Force $tmp -ErrorAction SilentlyContinue }
gh api -X POST "repos/$Repo/environments/production/deployment-branch-policies" -f name=main -f type=branch 2>&1 | Out-Null
Write-Host 'Miljøet production er klart (bare main).'

# 2. Kontoen, som i wx
$account = gh variable get CLOUDFLARE_ACCOUNT_ID --repo $Repo 2>$null
if ($LASTEXITCODE -ne 0 -or -not "$account".Trim()) {
  $account = gh variable get CLOUDFLARE_ACCOUNT_ID --repo $SharedFrom 2>$null
  if ($LASTEXITCODE -ne 0 -or -not "$account".Trim()) { $account = Read-Host 'CLOUDFLARE_ACCOUNT_ID (32 tegn, står i adressen i dashbordet)' }
  $account = "$account".Trim()
  gh variable set CLOUDFLARE_ACCOUNT_ID --repo $Repo --body $account | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Fikk ikke satt CLOUDFLARE_ACCOUNT_ID.' }
  Write-Host 'CLOUDFLARE_ACCOUNT_ID er satt.'
}
$account = "$account".Trim()

$have = @(gh secret list --repo $Repo --env production --json name --jq '.[].name' 2>$null)
if ($LASTEXITCODE -ne 0) { throw 'Fikk ikke lest hemmelighetene i production.' }

# 3. Tokenet for publiseringen
if ($Replace -or $have -notcontains 'CLOUDFLARE_DEPLOY_TOKEN') {
  Write-Host ''
  Write-Host 'Lag oppstartstokenet i Cloudflare: Manage Account → Account API Tokens → Create Token → Custom token.'
  Write-Host 'Navn account-bootstrap, utløp 1 dag, med Account: Account API Tokens Edit. Det brukes bare her og lagres ikke.'
  $boot = Read-Secret 'Oppstartstokenet'
  if (-not $boot) { throw 'Oppstartstokenet kan ikke være tomt.' }
  $api = 'https://api.cloudflare.com/client/v4'
  $h = @{ Authorization = "Bearer $boot" }
  # Hvert steg sier hva som feilet, så det er lett å se om det er oppstartstokenet eller det nye tokenet
  $step = 'sjekke oppstartstokenet (er det et kontotoken med Account API Tokens Edit, for riktig konto?)'
  try {
    $null = Invoke-RestMethod -Uri "$api/accounts/$account/tokens/verify" -Headers $h
    $step = 'lese rettighetene'
    $groups = @((Invoke-RestMethod -Uri "$api/accounts/$account/tokens/permission_groups" -Headers $h).result)
    $pick = { param($n) $g = @($groups | Where-Object { $_.name -eq $n -and @($_.scopes) -contains 'com.cloudflare.api.account' }); if (-not $g) { throw "Fant ikke rettigheten $n." }; @{ id = $g[0].id } }
    $body = @{
      name = 'account-deploy'
      expires_on = (Get-Date).ToUniversalTime().AddDays(180).ToString('yyyy-MM-ddTHH:mm:ssZ')
      policies = @(@{ effect = 'allow'; resources = @{ "com.cloudflare.api.account.$account" = '*' }; permission_groups = @((& $pick 'Workers Scripts Write'), (& $pick 'D1 Write')) })
    }
    $step = 'finne gamle account-deploy'
    $old = @((Invoke-RestMethod -Uri "$api/accounts/$account/tokens?per_page=50" -Headers $h).result | Where-Object { $_.name -eq 'account-deploy' })
    $step = 'lage account-deploy'
    $made = (Invoke-RestMethod -Method POST -Uri "$api/accounts/$account/tokens" -Headers $h -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Depth 8 -Compress)))).result
    # Et nytt token kan bruke litt tid før det virker overalt i Cloudflare: prøv i opptil ett minutt
    $step = 'prøve det nye tokenet'
    for ($i = 1; ; $i++) {
      Start-Sleep -Seconds 5
      try { $null = Invoke-RestMethod -Uri "$api/accounts/$account/d1/database" -Headers @{ Authorization = "Bearer $($made.value)" }; break }
      catch { if ($i -ge 12) { throw } }
    }
    Set-EnvSecret 'CLOUDFLARE_DEPLOY_TOKEN' $made.value
    $step = 'slette gamle account-deploy'
    foreach ($o in $old) { if ($o.id -ne $made.id) { $null = Invoke-RestMethod -Method DELETE -Uri "$api/accounts/$account/tokens/$($o.id)" -Headers $h; Write-Host '  Slettet det gamle account-deploy.' } }
    $made = $null
  } catch {
    throw "Cloudflare svarte med feil da skriptet skulle $step`: $($_.ErrorDetails.Message) $($_.Exception.Message)"
  } finally { $boot = $null }
  Write-Host 'Tokenet er laget. Du kan slette account-bootstrap i Cloudflare nå.'
} else { Write-Host 'CLOUDFLARE_DEPLOY_TOKEN finnes, hopper over.' }

# 4. Eieren
if ($Replace -or $have -notcontains 'OWNER_EMAIL') {
  Write-Host ''
  $mail = (Read-Host 'E-postadressen til Google-kontoen din (eieren)').Trim().ToLower()
  if ($mail -notmatch '^[^@\s]+@[^@\s]+\.[^@\s]+$') { throw 'Det ser ikke ut som en e-postadresse.' }
  Set-EnvSecret 'OWNER_EMAIL' $mail
  $mail = $null
} else { Write-Host 'OWNER_EMAIL finnes, hopper over.' }
if ($Replace -or $have -notcontains 'OWNER_NAME') {
  $name = (Read-Host 'Navnet ditt, slik det skal vises i Konto').Trim()
  if (-not $name) { throw 'Navnet kan ikke være tomt.' }
  Set-EnvSecret 'OWNER_NAME' $name
} else { Write-Host 'OWNER_NAME finnes, hopper over.' }

# 5. Bøtta for sikkerhetskopien. Publiseringen trenger ikke rettigheter på bøtta, bare at den finnes.
if ($Backup) {
  Write-Host ''
  Write-Host 'Lag et nytt oppstartstoken i Cloudflare: Manage Account → Account API Tokens → Create Token → Custom token.'
  Write-Host 'Navn account-backup-bootstrap, utløp 1 dag, med Account: Workers R2 Storage Edit og Account: Account API Tokens Edit.'
  $boot = Read-Secret 'Oppstartstokenet'
  if (-not $boot) { throw 'Oppstartstokenet kan ikke være tomt.' }
  $api = 'https://api.cloudflare.com/client/v4'
  $h = @{ Authorization = "Bearer $boot" }
  $step = 'lese bøttene (har oppstartstokenet Workers R2 Storage Edit?)'
  try {
    $buckets = @((Invoke-RestMethod -Uri "$api/accounts/$account/r2/buckets?name_contains=account-backup" -Headers $h).result.buckets)
    if (@($buckets | Where-Object { $_.name -eq 'account-backup' }).Count -eq 0) {
      $step = 'lage bøtta account-backup'
      $null = Invoke-RestMethod -Method POST -Uri "$api/accounts/$account/r2/buckets" -Headers $h -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes((@{ name = 'account-backup'; locationHint = 'weur' } | ConvertTo-Json -Compress)))
      Write-Host 'Bøtta account-backup er laget.'
    } else { Write-Host 'Bøtta account-backup finnes, hopper over.' }

    $step = 'finne lesetokenet hofstadnet-offsite-read (har oppstartstokenet Account API Tokens Edit?)'
    $found = @((Invoke-RestMethod -Uri "$api/accounts/$account/tokens?per_page=100" -Headers $h).result | Where-Object { $_.name -eq 'hofstadnet-offsite-read' })
    if ($found.Count -eq 1) {
      $t = (Invoke-RestMethod -Uri "$api/accounts/$account/tokens/$($found[0].id)" -Headers $h).result
      $res = "com.cloudflare.edge.r2.bucket.${account}_default_account-backup"
      $pol = @($t.policies | Where-Object { @($_.resources.PSObject.Properties.Name) -match '^com\.cloudflare\.edge\.r2\.bucket\.' })[0]
      if (-not $pol) { throw 'fant ingen bøtte i lesetokenet' }
      if (@($pol.resources.PSObject.Properties.Name) -contains $res) { Write-Host 'Lesetokenet kan alt lese account-backup.' }
      else {
        $pol.resources | Add-Member -NotePropertyName $res -NotePropertyValue '*'
        $body = @{ name = $t.name; policies = @($t.policies | ForEach-Object { @{ effect = $_.effect; resources = $_.resources; permission_groups = @($_.permission_groups | ForEach-Object { @{ id = $_.id } }) } }) }
        if ($t.status) { $body.status = $t.status }
        if ($t.expires_on) { $body.expires_on = $t.expires_on }
        if ($t.not_before) { $body.not_before = $t.not_before }
        if ($t.condition) { $body.condition = $t.condition }
        $step = 'gi lesetokenet tilgang til account-backup'
        $null = Invoke-RestMethod -Method PUT -Uri "$api/accounts/$account/tokens/$($t.id)" -Headers $h -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Depth 12 -Compress)))
        Write-Host 'Lesetokenet kan nå lese account-backup. Nøklene er de samme som før.'
      }
    } else {
      Write-Host 'Fant ikke hofstadnet-offsite-read blant kontotokenene. Gjør det for hånd: R2 → Manage API tokens →'
      Write-Host 'hofstadnet-offsite-read → Edit → legg til bøtta account-backup → Save.'
    }
  } catch {
    throw "Cloudflare svarte med feil da skriptet skulle $step`: $($_.ErrorDetails.Message) $($_.Exception.Message)"
  } finally { $boot = $null; $h = $null }
  Write-Host 'Du kan slette account-backup-bootstrap i Cloudflare nå.'
}

Write-Host ''
$svar = Read-Host 'Publisere nå? (j/n)'
if ($svar -match '^[jJyY]') {
  gh workflow run ci.yml --repo $Repo --ref main
  if ($LASTEXITCODE -ne 0) { throw 'Fikk ikke startet publiseringen.' }
  Write-Host "Startet. Følg med på https://github.com/$Repo/actions"
}
