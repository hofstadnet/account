// Kopierer skriftene fra npm (@fontsource) og GIF-koderen (gifenc) til public/shell/v1/fonts/ og skriver fonts.css med en sjekksum i adressen,
// så nettleseren henter ny fil når pakken oppdateres. Kjøres av «npm run build», lokalt og i CI. Filene er ikke i git.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const out = new URL('../public/shell/v1/fonts/', import.meta.url).pathname;
const fonts = [
  ['Inter', '@fontsource/inter', 'inter', [400, 500, 600, 700]],
  ['Inter Tight', '@fontsource/inter-tight', 'inter-tight', [500, 600, 700, 800]],
  ['IBM Plex Mono', '@fontsource/ibm-plex-mono', 'ibm-plex-mono', [500, 600]],
];
mkdirSync(out, { recursive: true });
let css = '/* Laget av scripts/vendor.mjs fra @fontsource. Ikke rediger. */\n';
for (const [family, pkg, prefix, weights] of fonts) {
  const dir = dirname(require.resolve(`${pkg}/package.json`));
  for (const w of weights) {
    const file = `${prefix}-latin-${w}-normal.woff2`;
    cpSync(join(dir, 'files', file), join(out, file));
    const sum = createHash('sha256').update(readFileSync(join(out, file))).digest('hex').slice(0, 10);
    css += `@font-face{font-family:'${family}';font-style:normal;font-display:swap;font-weight:${w};src:url(./${file}?v=${sum}) format('woff2');}\n`;
  }
}
writeFileSync(join(out, 'fonts.css'), css);
console.log('Skriftene er kopiert til public/shell/v1/fonts/');

// GIF-koderen til share.js (fellespakken), fra en låst npm-pakke. Lastes først når noen lager en GIF.
const gif = join(dirname(require.resolve('gifenc/package.json')), 'dist', 'gifenc.esm.js');
writeFileSync(new URL('../public/shell/v1/gifenc.js', import.meta.url), readFileSync(gif, 'utf8').replace(/\n\/\/# sourceMappingURL=.*$/m, '\n'));
console.log('GIF-koderen er kopiert til public/shell/v1/gifenc.js');
