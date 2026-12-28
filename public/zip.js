// En liten ZIP-skriver for «Last ned alt ditt», uten pakker. Filene komprimeres med deflate (CompressionStream i
// nettleseren) når det gir en mindre fil, ellers lagres de som de er. Navnene er UTF-8 (bit 11). Arkivet blir en Blob,
// så nettleseren kan legge store arkiv på disk i stedet for i minnet. Ingen ZIP64: høyst 65 535 filer og under 4 GB.

const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();

/** CRC-32 av bytene, som i ZIP. */
export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function deflate(bytes) {
  if (typeof CompressionStream !== 'function') return null;
  try {
    const out = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(out).arrayBuffer());
  } catch { return null; }
}

// Dato og tid i formatet til ZIP (lokal tid, to sekunders oppløsning)
function dosTime(d) {
  return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
}

export const MAX_FILES = 65535;
const LIMIT = 0xffffffff;

/**
 * Lager arkivet. entries: [{ name, data }] der data er Uint8Array eller tekst. Gir en Blob (application/zip).
 * opts.compress: false lagrer alt ukomprimert.
 */
export async function makeZip(entries, { compress = true, now = new Date() } = {}) {
  if (entries.length > MAX_FILES) throw new Error('For mange filer i arkivet');
  const enc = new TextEncoder(), { time, date } = dosTime(now);
  const parts = [], central = [];
  let offset = 0;
  for (const e of entries) {
    const name = enc.encode(e.name);
    const raw = typeof e.data === 'string' ? enc.encode(e.data) : e.data;
    const crc = crc32(raw);
    let body = raw, method = 0;
    if (compress && raw.length > 64) { const z = await deflate(raw); if (z && z.length < raw.length) { body = z; method = 8; } }
    if (offset + body.length + 30 + name.length > LIMIT) throw new Error('Arkivet blir for stort');
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true); local.setUint16(8, method, true);
    local.setUint16(10, time, true); local.setUint16(12, date, true); local.setUint32(14, crc, true);
    local.setUint32(18, body.length, true); local.setUint32(22, raw.length, true); local.setUint16(26, name.length, true); local.setUint16(28, 0, true);
    parts.push(local.buffer, name, body);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, method, true);
    c.setUint16(12, time, true); c.setUint16(14, date, true); c.setUint32(16, crc, true); c.setUint32(20, body.length, true); c.setUint32(24, raw.length, true);
    c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    central.push(c.buffer, name);
    offset += 30 + name.length + body.length;
  }
  const size = central.reduce((n, b) => n + b.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, size, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}
