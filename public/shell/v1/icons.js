// Fellespakken v1: ikonene. Bygges med createElementNS (ingen HTML fra tekst, Trusted Types). Logoene er de samme som
// Flylogg, Været og Status har i dag, og merket er Hofstad.NET-merket fra hofstad.net.
const NS = 'http://www.w3.org/2000/svg';

// Strek-ikoner: [viewBox, path …]
const LINE = {
  vaeret: ['0 0 32 32', 'M6 12h13a4 4 0 1 0-4-4M6 17h18a4 4 0 1 1-4 4M6 22h9'],
  status: ['0 0 32 32', 'M4 17h6l3-8 6 15 3-7h6'],
  kunnskap: ['0 0 32 32', 'M4 8c4-1.5 8-1.2 12 1.2 4-2.4 8-2.7 12-1.2v16c-4-1.5-8-1.2-12 1.2-4-2.4-8-2.7-12-1.2z', 'M16 9.2v16'],
  // Menyikonet for Flylogg: vinge, liner og pilot (valgt av eieren 28.12.2026). Bare i menyene: merket på forsiden,
  // faneikonet og app-ikonet i Flylogg er fortsatt kilen.
  flylogg: ['0 0 32 32', 'M3 11C8 4.5 24 4.5 29 11C24 8.5 8 8.5 3 11z', 'M5.5 11.5 14.9 21.6M26.5 11.5 17.1 21.6', 'M16 23a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zM16 24.3h.01'],
  konto: ['0 0 24 24', 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M4 21a8 8 0 0 1 16 0'],
  sok: ['0 0 24 24', 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z', 'M20 20l-4-4'],
  idag: ['0 0 24 24', 'M4 11l8-7 8 7', 'M6 10v10h12V10'],
  pluss: ['0 0 24 24', 'M12 5v14M5 12h14'],
  mer: ['0 0 24 24', 'M5 12h.01M12 12h.01M19 12h.01'],
  sol: ['0 0 24 24', 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4'],
  maane: ['0 0 24 24', 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z'],
  pil: ['0 0 24 24', 'M9 6l6 6-6 6'],
  liste: ['0 0 24 24', 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01'],
  graf: ['0 0 24 24', 'M4 20V4', 'M4 20h16', 'M8 16l4-5 3 3 5-7'],
  logg: ['0 0 24 24', 'M6 3h9l4 4v14H6z', 'M14 3v5h5', 'M9 13h7M9 17h5'],
  kart: ['0 0 24 24', 'M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z', 'M9 4v14M15 6v14'],
  tid: ['0 0 24 24', 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 7v5l3 2'],
  innstillinger: ['0 0 24 24', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z'],
  stjerne: ['0 0 24 24', 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z'],
  oversikt: ['0 0 24 24', 'M5 3h3a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z', 'M16 3h3a2 2 0 0 1 2 2v1a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z', 'M16 12h3a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2z', 'M5 16h3a2 2 0 0 1 2 2v1a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-1a2 2 0 0 1 2-2z'],
  utstyr: ['0 0 24 24', 'M2.5 9.5C6 5 18 5 21.5 9.5', 'M2.5 9.5 12 19l9.5-9.5M7 7.5 12 19l5-11.5'],
  oppgaver: ['0 0 24 24', 'M5 15.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM12 3.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM19 13.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z', 'M6.5 16 10.5 8M14 7.5l3.8 6.5'],
  dag: ['0 0 24 24', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M10 8.5v7l6-3.5z'],
  klubb: ['0 0 24 24', 'M9 4.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z', 'M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5', 'M17 6.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z', 'M16.5 14.6c2.6.2 4.4 1.9 5 4.9'],
  konkurranser: ['0 0 24 24', 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z', 'M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4'],
  sted: ['0 0 24 24', 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z', 'M12 7a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z'],
  loggut: ['0 0 24 24', 'M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4', 'M10 16l-4-4 4-4M6 12h10'],
  ekstern: ['0 0 24 24', 'M8 16 16 8M9 8h7v7'],
  hjem: ['0 0 24 24', 'M4 11l8-7 8 7', 'M6 10v10h12V10'],
  skjold: ['0 0 24 24', 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', 'M9 12l2 2 4-4'],
  nokkel: ['0 0 24 24', 'M8 15a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M11.5 11H21M18 11v3M15 11v2'],
  skjerm: ['0 0 24 24', 'M4 5h16v11H4z', 'M9 20h6M12 16v4'],
  lukk: ['0 0 24 24', 'M6 6l12 12M18 6L6 18'],
  melding: ['0 0 24 24', 'M4 5h16v11H9l-5 4z', 'M8 9h8M8 12.5h5'],
};
// Hofstad.NET-merket (fylt), som favicon.svg på hofstad.net
const MARK = [['rect', { x: 0, y: 0, width: 16, height: 16, rx: 3, fill: '#204F6D' }],
  ['path', { fill: '#F28B3D', d: 'M3 4C5 1 11 1 13 4L12 5C10 3 6 3 4 5Z' }],
  ['path', { fill: '#C8F238', d: 'M4 6H6V9H10V6H12V14H10V11H6V14H4Z' }]];

export const ICONS = [...Object.keys(LINE), 'hofstadnet'];
/** Delene som har egen logo (rundt merke med farge), i den faste rekkefølgen. */
export const PART_LOGOS = ['vaeret', 'flylogg', 'status', 'kunnskap'];

function el(name, attrs) {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/** Et ikon som SVG-element. label gir en tekst for skjermlesere, ellers er ikonet skjult for dem. */
export function icon(name, { label = '', cls = '' } = {}) {
  let svg;
  if (name === 'hofstadnet') {
    svg = el('svg', { viewBox: '0 0 16 16', class: `hn-mark ${cls}`.trim() });
    for (const [n, a] of MARK) svg.append(el(n, a));
  } else {
    const def = LINE[name];
    if (!def) throw new RangeError(`ukjent ikon ${name}`);
    svg = el('svg', { viewBox: def[0], class: `hn-ico ${cls}`.trim() });
    for (const d of def.slice(1)) svg.append(el('path', { d }));
  }
  if (label) { svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', label); } else svg.setAttribute('aria-hidden', 'true');
  return svg;
}

/** Logoen til en del: ikonet i et rundt felt med delens farge. */
export function logo(name, label = '') {
  const s = document.createElement('span');
  s.className = `hn-logo hn-logo-${name}`;
  s.append(icon(name, { label }));
  return s;
}
