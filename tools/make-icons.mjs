// Generates icons/icon{16,32,48,128}.png (a compressed calendar-bars glyph) without dependencies.
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, px) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) { raw[y * (size * 4 + 1)] = 0; px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4); }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

function draw(size) {
  const S = 128; const px = Buffer.alloc(size * size * 4);
  // shapes in 128-space: rounded background + 4 bars
  const shapes = [
    { x: 4, y: 4, w: 120, h: 120, r: 24, c: '#ffffff' },
    { x: 4, y: 4, w: 120, h: 26, r: 0, c: '#1b64be', clipTop: true },
    { x: 18, y: 44, w: 60, h: 14, r: 7, c: '#257de0' },
    { x: 48, y: 66, w: 62, h: 14, r: 7, c: '#00b894' },
    { x: 18, y: 88, w: 34, h: 14, r: 7, c: '#f47230' },
    { x: 66, y: 88, w: 44, h: 14, r: 7, c: '#257de0' },
  ];
  const inRR = (x, y, s) => {
    if (x < s.x || y < s.y || x > s.x + s.w || y > s.y + s.h) return false;
    const r = s.r; const cx = Math.min(Math.max(x, s.x + r), s.x + s.w - r); const cy = Math.min(Math.max(y, s.y + r), s.y + s.h - r);
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
  };
  const bg = shapes[0];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let acc = [0, 0, 0, 0]; const ss = 4;
    for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
      const X = ((x + (sx + 0.5) / ss) / size) * S; const Y = ((y + (sy + 0.5) / ss) / size) * S;
      let col = null;
      for (const s of shapes) {
        const inside = s.clipTop ? inRR(X, Y, bg) && Y <= s.y + s.h : inRR(X, Y, s);
        if (inside) col = s.c;
      }
      if (col) { const [r, g, b] = hex(col); acc = [acc[0] + r, acc[1] + g, acc[2] + b, acc[3] + 255]; }
    }
    const n = ss * ss; const a = acc[3] / n;
    const i = (y * size + x) * 4;
    px[i] = a ? acc[0] / (acc[3] / 255) : 0; px[i + 1] = a ? acc[1] / (acc[3] / 255) : 0; px[i + 2] = a ? acc[2] / (acc[3] / 255) : 0; px[i + 3] = a;
  }
  // border ring for contrast on light toolbars
  return png(size, px);
}
mkdirSync('icons', { recursive: true });
for (const s of [16, 32, 48, 128]) writeFileSync(`icons/icon${s}.png`, draw(s));
console.log('icons written');
