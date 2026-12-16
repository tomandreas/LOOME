// GET /api/moon?i=PHASE_ANGLE&th=LIMB&a=AXIS&el=LIBLAT&eo=LIBLON&s=SIZE
// Renders the same shaded moon disc as the canvas in index.html (renderMoon) and returns it as a transparent PNG.
// It takes only the lighting angles in degrees, never a place or a time, so nothing about the viewer reaches the server.
//   i   phase angle (0 full, 180 new)          th  bright-limb angle minus parallactic angle
//   a   lunar north pole angle minus parallactic angle      el, eo  libration in latitude and longitude
const zlib = require('zlib');
const TEXFILE = require('./_moon-tex.js');

let TEX = null;
const tex = () => TEX || (TEX = { w: TEXFILE.w, h: TEXFILE.h, d: zlib.gunzipSync(Buffer.from(TEXFILE.gz, 'base64')) });

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = buf => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length, 0); out.write(type, 4, 'latin1'); data.copy(out, 8); out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length); return out; };
const png = (N, rgba) => {
  const raw = Buffer.alloc((N * 4 + 1) * N);
  for (let y = 0; y < N; y++) { raw[y * (N * 4 + 1)] = 0; rgba.copy(raw, y * (N * 4 + 1) + 1, y * N * 4, (y + 1) * N * 4); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
};

// Same per-pixel lighting as renderMoon() in index.html
const render = (N, phaseAngle, brightLimb, axis, libLat, libLon) => {
  const { w: tw, h: thh, d: td } = tex(), o = Buffer.alloc(N * N * 4), D = Math.PI / 180, r = N / 2;
  const i = phaseAngle * D, th = brightLimb * D, a = axis * D;
  const Lx = -Math.sin(i) * Math.sin(th), Ly = Math.sin(i) * Math.cos(th), Lz = Math.cos(i);
  const sa = Math.sin(a), ca = Math.cos(a), el = libLat * D, eo = libLon * D;
  const cel = Math.cos(el), sel = Math.sin(el), ceo = Math.cos(eo), seo = Math.sin(eo);
  const earth = (1 - Math.cos(i)) / 2, amb = 0.06 * earth;
  for (let py = 0; py < N; py++) {
    const y = (r - py - 0.5) / r;
    for (let px = 0; px < N; px++) {
      const x = (px + 0.5 - r) / r, d2 = x * x + y * y, k = (py * N + px) * 4;
      if (d2 > 1.02) continue;
      const z = Math.sqrt(Math.max(0, 1 - d2)), mu0 = x * Lx + y * Ly + z * Lz;
      const yn = -x * sa + y * ca, xn = x * ca + y * sa, yb = yn * cel + z * sel, z1 = -yn * sel + z * cel, xb = xn * ceo + z1 * seo, zb = -xn * seo + z1 * ceo;
      const lat = Math.asin(Math.max(-1, Math.min(1, yb))), lon = Math.atan2(xb, zb);
      const u = ((((lon / Math.PI + 1) / 2) * tw) | 0) % tw, v = Math.min(thh - 1, Math.max(0, ((0.5 - lat / Math.PI) * thh) | 0));
      let ls = mu0 > 0 ? 2 * mu0 / (mu0 + z + 1e-6) : 0;
      ls *= Math.max(0, Math.min(1, (mu0 + 0.012) / 0.045));
      const g = ls * 1.22 + amb;
      let al = td[v * tw + u] / 255; al = (al - 0.5) * 1.12 + 0.5;
      const c = Math.max(0, Math.min(255, al * g * 255));
      o[k] = o[k + 1] = o[k + 2] = c;
      o[k + 3] = Math.max(0, Math.min(1, (1 - Math.sqrt(d2)) * r + 0.5)) * 255;
    }
  }
  return o;
};

module.exports = (req, res) => {
  const q = req.query || Object.fromEntries(new URL(req.url, 'http://x').searchParams);
  const num = (key, lo, hi, dflt) => { const v = parseFloat(q[key]); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt; };
  const N = Math.round(num('s', 64, 512, 256));
  const body = png(N, render(N, num('i', 0, 180, 90), num('th', -720, 720, 0), num('a', -720, 720, 0), num('el', -20, 20, 0), num('eo', -20, 20, 0)));
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400');
  res.statusCode = 200;
  res.end(body);
};
