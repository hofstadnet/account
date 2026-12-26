// Nivåmerkene: et ikon og navnet ved siden av, så det aldri bare er fargen som skiller nivåene.
// Felles for Konto og toppfeltet på Flylogg, Været og Status. Bygges med DOM-kall (Trusted Types tillater ikke HTML
// fra tekst). Ukjente nivåer får Basic-ikonet.

const NS = 'http://www.w3.org/2000/svg';
// [bakgrunn, [[element, attributter], …]]
const ICONS = {
  basic: ['#2E4150', [
    ['path', { d: 'M6 15c3-5 17-5 20 0', fill: 'none', stroke: '#C2D0D8', 'stroke-width': '2.4', 'stroke-linecap': 'round' }],
    ['path', { d: 'M9 15l7 9 7-9', fill: 'none', stroke: '#8FA2AE', 'stroke-width': '1.2' }],
    ['circle', { cx: '16', cy: '24', r: '1.8', fill: '#C2D0D8' }]]],
  premium: ['#155566', [
    ['path', { d: 'M5 14c3-6 19-6 22 0l-2 1c-3-4-15-4-18 0z', fill: '#7FE0E8' }],
    ['path', { d: 'M9 15l7 9 7-9', fill: 'none', stroke: '#7FE0E8', 'stroke-width': '1.2' }],
    ['circle', { cx: '16', cy: '24', r: '1.8', fill: '#7FE0E8' }],
    ['path', { d: 'M26 27v-6m-2 2 2-2 2 2', fill: 'none', stroke: '#C8F238', 'stroke-width': '1.6', 'stroke-linecap': 'round' }]]],
  vip: ['#5A4210', [
    ['path', { d: 'M5 16c3-6 19-6 22 0l-2 1c-3-4-15-4-18 0z', fill: '#F7C66B' }],
    ['path', { d: 'M9 17l7 8 7-8', fill: 'none', stroke: '#F7C66B', 'stroke-width': '1.2' }],
    ['circle', { cx: '16', cy: '25', r: '1.8', fill: '#F7C66B' }],
    ['path', { d: 'M16 3l1.6 3.3 3.6.5-2.6 2.5.6 3.6L16 11.2l-3.2 1.7.6-3.6-2.6-2.5 3.6-.5z', fill: '#FFE39A' }]]],
  admin: ['#12354A', [
    ['path', { d: 'M16 5l9 3.5v6.5c0 5.5-3.8 9.5-9 11.5-5.2-2-9-6-9-11.5V8.5z', fill: '#C8F238' }],
    ['path', { d: 'M11.5 15.5l3.2 3.2 6-6.2', fill: 'none', stroke: '#12354A', 'stroke-width': '2.4', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }]]],
};

export function levelIcon(id) {
  const [bg, parts] = ICONS[id] || ICONS.basic;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 32 32');
  svg.setAttribute('aria-hidden', 'true');
  const c = document.createElementNS(NS, 'circle');
  for (const [k, v] of Object.entries({ cx: '16', cy: '16', r: '16', fill: bg })) c.setAttribute(k, v);
  svg.append(c);
  for (const [tag, attrs] of parts) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    svg.append(el);
  }
  return svg;
}

/** Merket: <span class="hn-badge hn-badge-<id>">ikon + navn</span>. name er visningsnavnet admin har gitt nivået. */
export function levelBadge(id, name, large = false) {
  const known = ICONS[id] ? id : 'basic';
  const s = document.createElement('span');
  s.className = `hn-badge hn-badge-${known}${large ? ' hn-badge-lg' : ''}`;
  const t = document.createElement('span');
  t.textContent = name || known;
  s.append(levelIcon(known), t);
  return s;
}
