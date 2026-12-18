// "Ta-Da! (Mostly Round)" — a tiny, earnest kitchen robot, dusted head to
// toe in flour, proudly hoisting a hilariously lopsided sourdough loaf.
// Original procedural illustration, drawn shape by shape at 2x and
// downsampled to a 1024x1024 PNG. No external assets, no network,
// fully deterministic: same bytes on every run.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const W = 1024, H = 1024, S = 2;               // canvas, supersample factor
const PW = W * S, PH = H * S;
const px = new Uint8ClampedArray(PW * PH * 4);

type Col = [number, number, number];
const C = (hex: string): Col => [
  parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16),
];
const mix = (a: Col, b: Col, t: number): Col => [
  a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t,
];

function blend(x: number, y: number, c: Col, a: number) {
  if (x < 0 || y < 0 || x >= PW || y >= PH || a <= 0) return;
  const i = (y * PW + x) * 4, ia = 1 - a;
  px[i] = c[0] * a + px[i] * ia;
  px[i + 1] = c[1] * a + px[i + 1] * ia;
  px[i + 2] = c[2] * a + px[i + 2] * ia;
  px[i + 3] = 255;
}
// Soft-edged coverage from a signed distance (in canvas units).
const cover = (d: number) => Math.max(0, Math.min(1, 0.5 - d * S));

function eachPixel(x0: number, y0: number, x1: number, y1: number,
                   fn: (x: number, y: number) => void) {
  const ix0 = Math.max(0, Math.floor(x0 * S)), ix1 = Math.min(PW - 1, Math.ceil(x1 * S));
  const iy0 = Math.max(0, Math.floor(y0 * S)), iy1 = Math.min(PH - 1, Math.ceil(y1 * S));
  for (let iy = iy0; iy <= iy1; iy++)
    for (let ix = ix0; ix <= ix1; ix++) fn((ix + 0.5) / S, (iy + 0.5) / S);
}
const put = (x: number, y: number, c: Col, a: number) =>
  blend(Math.floor(x * S), Math.floor(y * S), c, a);

function ellipse(cx: number, cy: number, rx: number, ry: number, c: Col, a = 1, rot = 0) {
  const r = Math.max(rx, ry) + 2, cs = Math.cos(rot), sn = Math.sin(rot);
  eachPixel(cx - r, cy - r, cx + r, cy + r, (x, y) => {
    const dx = x - cx, dy = y - cy;
    const u = (dx * cs + dy * sn) / rx, v = (-dx * sn + dy * cs) / ry;
    const d = (Math.hypot(u, v) - 1) * Math.min(rx, ry);
    put(x, y, c, a * cover(d));
  });
}
function rrect(cx: number, cy: number, w: number, h: number, rad: number, c: Col, a = 1, rot = 0) {
  const r = Math.hypot(w, h) / 2 + 2, cs = Math.cos(rot), sn = Math.sin(rot);
  eachPixel(cx - r, cy - r, cx + r, cy + r, (x, y) => {
    const dx = x - cx, dy = y - cy;
    const u = Math.abs(dx * cs + dy * sn) - (w / 2 - rad);
    const v = Math.abs(-dx * sn + dy * cs) - (h / 2 - rad);
    const d = Math.hypot(Math.max(u, 0), Math.max(v, 0)) + Math.min(Math.max(u, v), 0) - rad;
    put(x, y, c, a * cover(d));
  });
}
function capsule(x1: number, y1: number, x2: number, y2: number, w: number, c: Col, a = 1) {
  const pad = w / 2 + 2, vx = x2 - x1, vy = y2 - y1, len2 = vx * vx + vy * vy;
  eachPixel(Math.min(x1, x2) - pad, Math.min(y1, y2) - pad,
            Math.max(x1, x2) + pad, Math.max(y1, y2) + pad, (x, y) => {
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - x1) * vx + (y - y1) * vy) / len2));
    const d = Math.hypot(x - (x1 + vx * t), y - (y1 + vy * t)) - w / 2;
    put(x, y, c, a * cover(d));
  });
}
type Pt = [number, number];
function poly(pts: Pt[], c: Col, a = 1) {
  let y0 = 1e9, y1 = -1e9;
  for (const [, y] of pts) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const iy0 = Math.max(0, Math.floor(y0 * S)), iy1 = Math.min(PH - 1, Math.ceil(y1 * S));
  for (let iy = iy0; iy <= iy1; iy++) {
    const y = (iy + 0.5) / S, xs: number[] = [];
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y)) xs.push(((xj - xi) * (y - yi)) / (yj - yi) + xi);
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const ix0 = Math.max(0, Math.ceil(xs[k] * S - 0.5));
      const ix1 = Math.min(PW - 1, Math.floor(xs[k + 1] * S - 0.5));
      for (let ix = ix0; ix <= ix1; ix++) blend(ix, iy, c, a);
    }
  }
}
// Smooth closed blob from polar radii (angle -> radius scale).
function blob(cx: number, cy: number, rx: number, ry: number, rot: number,
              shape: (t: number) => number, c: Col, a = 1) {
  const pts: Pt[] = [], cs = Math.cos(rot), sn = Math.sin(rot);
  for (let i = 0; i < 96; i++) {
    const t = (i / 96) * Math.PI * 2, k = shape(t);
    const u = Math.cos(t) * rx * k, v = Math.sin(t) * ry * k;
    pts.push([cx + u * cs - v * sn, cy + u * sn + v * cs]);
  }
  poly(pts, c, a);
  return pts;
}
function strokePath(pts: Pt[], w: number, c: Col, a = 1) {
  for (let i = 0; i + 1 < pts.length; i++)
    capsule(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], w, c, a);
}
function bez(p0: Pt, p1: Pt, p2: Pt, p3: Pt, n = 42): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([
      u ** 3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t ** 3 * p3[0],
      u ** 3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t ** 3 * p3[1],
    ]);
  }
  return out;
}
function arc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number,
             w: number, c: Col, alpha = 1) {
  const pts: Pt[] = [], n = 48;
  for (let i = 0; i <= n; i++) {
    const t = a0 + ((a1 - a0) * i) / n;
    pts.push([cx + Math.cos(t) * rx, cy + Math.sin(t) * ry]);
  }
  strokePath(pts, w, c, alpha);
}
// Deterministic PRNG so flour and speckles land identically every run.
let seed = 20261218;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

// ---------- palette ----------
const cream = C("#fff6e6"), flourW = C("#ffffff");
const ink = C("#33302e"), teal = C("#2e8b8b"), tealDk = C("#1f6568"), tealLt = C("#5fb8b2");
const coral = C("#ff8a75"), red = C("#e4573d"), gold = C("#f4b942");
const crust = C("#c97b2d"), crustDk = C("#9c5518"), crustLt = C("#eda94e"), crumb = C("#ffe3ae");
const wood = C("#b07a45"), woodDk = C("#8a5a30");

// ---------- room ----------
for (let iy = 0; iy < PH; iy++) {
  const t = iy / PH, c = mix(C("#ffe9c9"), C("#ffd9ae"), t);
  for (let ix = 0; ix < PW; ix++) blend(ix, iy, c, 1);
}
// subtle checker tiles on the back wall
for (let ty = 0; ty < 9; ty++) for (let tx = 0; tx < 12; tx++)
  if ((tx + ty) % 2 === 0) rrect(tx * 92 + 46, ty * 92 + 46, 88, 88, 6, C("#f7d9b0"), 0.35);
// big arched window of morning light behind the star
blob(500, 430, 400, 420, 0, (t) => 1 + 0.02 * Math.sin(t * 3), C("#fff3d6"), 0.9);
ellipse(500, 430, 372, 392, C("#ffedb8"), 0.55);
ellipse(500, 400, 300, 330, C("#fff8e2"), 0.7);
// sun rays fanning out
for (let i = 0; i < 9; i++) {
  const a = -2.75 + i * 0.34;
  poly([[500, 430],
        [500 + Math.cos(a) * 640, 430 + Math.sin(a) * 640],
        [500 + Math.cos(a + 0.13) * 640, 430 + Math.sin(a + 0.13) * 640]],
       C("#ffffff"), 0.10);
}
// shelf with jam jars, top-left
rrect(150, 292, 250, 18, 8, woodDk);
for (const [jx, jc] of [[78, "#e4573d"], [140, "#f4b942"], [202, "#7fb069"]] as const) {
  rrect(jx, 248, 46, 66, 12, C(jc), 0.92);
  rrect(jx, 212, 50, 16, 6, C("#8a5a30"));
  ellipse(jx - 10, 238, 7, 18, flourW, 0.35);
}
// hanging whisk + ladle, top-right (kept small, out of the loaf's way)
capsule(918, 60, 918, 118, 7, ink, 0.75);
arc(918, 152, 24, 38, Math.PI * 0.95, Math.PI * 2.05, 5, C("#9aa3a8"));
arc(918, 152, 13, 38, Math.PI * 0.95, Math.PI * 2.05, 5, C("#9aa3a8"));
capsule(966, 60, 966, 130, 7, ink, 0.75);
ellipse(966, 156, 22, 26, C("#c8cfd4"));
ellipse(960, 148, 8, 11, flourW, 0.5);

// little oven, right background, glowing like it just did its job
rrect(862, 660, 212, 330, 26, C("#5b7a7d"));
rrect(862, 660, 212, 330, 26, C("#49696c"), 0.35);
rrect(862, 522, 212, 44, 20, C("#49696c"));
for (const kx of [806, 862, 918]) { ellipse(kx, 522, 15, 15, C("#33484b")); ellipse(kx - 4, 517, 5, 5, flourW, 0.4); }
rrect(862, 664, 158, 168, 22, C("#2e2a28"));
rrect(862, 664, 142, 152, 18, C("#ff9a3c"), 0.9);
ellipse(862, 700, 58, 34, C("#ffc46b"), 0.9);
ellipse(862, 716, 40, 20, crustLt);            // the practice loaf still inside
rrect(862, 786, 168, 14, 7, C("#33484b"));

// ---------- counter ----------
rrect(512, 920, 1100, 230, 0, wood);
rrect(512, 818, 1100, 44, 10, C("#c98f55"));
for (let i = 0; i < 7; i++) capsule(30, 872 + i * 24, 994, 866 + i * 24, 3, woodDk, 0.35);
ellipse(448, 848, 230, 26, C("#7c4f26"), 0.35);   // soft shadow pool

// flour sack, left, slumped and spilling
blob(150, 742, 86, 96, -0.08, (t) => 1 + 0.07 * Math.sin(t * 3 + 1), C("#e8dcc4"));
blob(150, 742, 86, 96, -0.08, (t) => 1 + 0.07 * Math.sin(t * 3 + 1), C("#d9c8a6"), 0.35);
ellipse(150, 668, 64, 27, C("#cbb691"));
ellipse(150, 662, 56, 21, flourW);
ellipse(138, 656, 26, 10, C("#f3ead8"));
rrect(150, 684, 128, 26, 12, C("#d9c8a6"));
arc(150, 756, 72, 78, Math.PI * 0.65, Math.PI * 1.35, 5, C("#cbb691"), 0.8);
arc(150, 756, 72, 78, -Math.PI * 0.35, Math.PI * 0.35, 5, C("#cbb691"), 0.8);
rrect(150, 748, 104, 74, 14, C("#f3ead8"), 0.9);
ellipse(150, 736, 26, 17, gold);                       // wheat-ish badge
for (let i = -2; i <= 2; i++) capsule(150, 758, 150 + i * 13, 726 + Math.abs(i) * 5, 5, crustDk, 0.8);
ellipse(238, 830, 74, 15, flourW, 0.85);               // spilled flour
ellipse(262, 838, 44, 10, flourW, 0.7);

// mixing bowl + rolling pin, right of the robot's feet
ellipse(688, 806, 74, 20, C("#7c4f26"), 0.3);
blob(688, 776, 78, 52, 0, (t) => (Math.sin(t) > 0 ? 1 : 0.28), C("#e4573d"));
ellipse(688, 752, 78, 20, C("#c94a33"));
ellipse(688, 750, 66, 15, C("#ffe9c4"));               // leftover dough
ellipse(664, 744, 22, 8, flourW, 0.8);
capsule(596, 862, 756, 838, 30, C("#d9a566"));         // rolling pin
capsule(566, 866, 600, 861, 15, woodDk);
capsule(752, 839, 788, 833, 15, woodDk);
ellipse(650, 850, 30, 7, flourW, 0.75);

// ---------- the robot ----------
// stubby legs + oversized shoes, planted wide with effort
capsule(392, 776, 378, 826, 34, tealDk);
capsule(492, 776, 512, 826, 34, tealDk);
blob(368, 842, 58, 26, -0.05, () => 1, red);
blob(528, 842, 58, 26, 0.05, () => 1, red);
ellipse(348, 830, 20, 8, flourW, 0.35);
ellipse(508, 830, 20, 8, flourW, 0.35);
ellipse(392, 848, 26, 8, flourW, 0.8);                 // flour on the shoes
ellipse(540, 850, 22, 7, flourW, 0.8);

// round little body, leaning back under the load
blob(445, 682, 138, 128, -0.06, (t) => 1 + 0.03 * Math.sin(t * 2), teal);
blob(445, 700, 138, 128, -0.06, (t) => 1 + 0.03 * Math.sin(t * 2), tealDk, 0.28);
ellipse(392, 612, 52, 34, tealLt, 0.55, -0.5);         // sheen
// apron, tied on crooked, already wearing half the flour
poly([[372, 596], [520, 584], [548, 786], [344, 798]], cream);
poly([[372, 596], [520, 584], [528, 640], [366, 652]], C("#f3e3c2"));
capsule(372, 596, 520, 584, 10, coral);
rrect(448, 724, 92, 66, 14, C("#f3e3c2"));             // pocket
capsule(406, 700, 490, 700, 6, coral, 0.8);
ellipse(430, 668, 34, 20, flourW, 0.9, 0.4);           // flour smears
ellipse(492, 762, 28, 15, flourW, 0.85, -0.3);
ellipse(386, 742, 18, 26, flourW, 0.8, 0.2);
ellipse(438, 722, 11, 11, coral); ellipse(458, 722, 11, 11, coral); poly([[428, 726], [468, 726], [448, 752]], coral);
// chest gauge peeking over the apron: needle pinned at PROUD
ellipse(446, 572, 30, 30, C("#33484b"));
ellipse(446, 572, 24, 24, cream);
capsule(446, 572, 462, 556, 6, red);
ellipse(446, 572, 6, 6, ink);

// arms stretched heroically overhead, wobbling under the loaf
strokePath(bez([338, 632], [252, 512], [292, 398], [408, 322]), 40, tealDk);
strokePath(bez([338, 632], [252, 512], [292, 398], [408, 322]), 30, teal);
strokePath(bez([548, 622], [620, 520], [648, 420], [660, 330]), 40, tealDk);
strokePath(bez([548, 622], [620, 520], [648, 420], [660, 330]), 30, teal);
ellipse(272, 492, 17, 26, flourW, 0.75, 0.3);          // floury elbows
ellipse(636, 478, 16, 24, flourW, 0.75, -0.3);
// oven mitts gripping the crust
blob(412, 312, 42, 34, -0.4, (t) => 1 + 0.12 * Math.sin(t * 4), coral);
blob(664, 322, 42, 34, 0.4, (t) => 1 + 0.12 * Math.sin(t * 4 + 2), coral);
arc(412, 312, 30, 23, 0.4, 2.6, 6, C("#d96a55"), 0.8);
arc(664, 322, 30, 23, 0.6, 2.8, 6, C("#d96a55"), 0.8);

// head: big, earnest, tilted up at its masterpiece
ellipse(445, 486, 128, 112, tealDk);
ellipse(445, 478, 128, 112, teal);
ellipse(398, 412, 56, 32, tealLt, 0.6, -0.45);
// ear caps / side dials
ellipse(316, 492, 26, 40, tealDk);
ellipse(574, 484, 26, 40, tealDk);
ellipse(316, 492, 13, 24, gold);
ellipse(574, 484, 13, 24, gold);
// face screen
blob(445, 486, 104, 88, -0.03, () => 1, C("#2b3438"));
blob(445, 478, 104, 88, -0.03, () => 1, C("#39464c"), 0.55);
ellipse(392, 432, 44, 20, flourW, 0.14, -0.4);
// flour dusted across the face, one heroic smear over the left cheek
ellipse(372, 530, 34, 20, flourW, 0.92, 0.5);
ellipse(516, 438, 24, 13, flourW, 0.85, -0.4);
ellipse(452, 402, 30, 12, flourW, 0.8, 0.1);
for (let i = 0; i < 26; i++)
  ellipse(360 + rnd() * 180, 410 + rnd() * 150, 2 + rnd() * 4, 2 + rnd() * 3, flourW, 0.75);
// huge eyes, pupils rolled up toward the loaf in disbelief and pride
for (const ex of [404, 492]) {
  ellipse(ex, 472, 30, 38, flourW);
  ellipse(ex + 7, 452, 16, 21, ink);
  ellipse(ex + 12, 444, 6, 8, flourW);
  ellipse(ex + 2, 460, 3.5, 4.5, flourW, 0.9);
}
// raised brows
arc(404, 424, 30, 16, Math.PI * 1.08, Math.PI * 1.85, 9, cream);
arc(492, 418, 30, 16, Math.PI * 1.15, Math.PI * 1.92, 9, cream);
// glowing cheek lights
ellipse(366, 524, 20, 13, coral, 0.95, 0.3);
ellipse(528, 516, 20, 13, coral, 0.95, -0.3);
ellipse(366, 524, 30, 20, coral, 0.25, 0.3);
ellipse(528, 516, 30, 20, coral, 0.25, -0.3);
// wide-open proud grin
blob(448, 542, 46, 34, 0, (t) => (Math.sin(t) > -0.2 ? 1 : 0.4), C("#5c2e24"));
ellipse(448, 560, 24, 12, coral);                      // tongue
rrect(448, 531, 42, 13, 6, flourW);                    // top teeth
capsule(448, 525, 448, 537, 4, C("#e3d5c2"));           // tooth gap
// chef hat, knocked sideways by the effort, flour handprint on it
const hatTilt = -0.32;
rrect(372, 384, 176, 54, 24, cream, 1, hatTilt);
rrect(372, 398, 176, 20, 10, C("#eadfc6"), 1, hatTilt);
blob(298, 340, 66, 54, hatTilt, (t) => 1 + 0.1 * Math.sin(t * 3), flourW);
blob(384, 318, 72, 60, hatTilt, (t) => 1 + 0.1 * Math.sin(t * 3 + 2), flourW);
blob(476, 344, 54, 46, hatTilt, (t) => 1 + 0.1 * Math.sin(t * 3 + 4), C("#f7efdd"));
ellipse(382, 330, 20, 26, C("#e9dcc0"), 0.9, 0.4);     // handprint smudge
for (let i = 0; i < 4; i++) ellipse(366 + i * 12, 302 - (i % 2) * 6, 5, 10, C("#e9dcc0"), 0.9, -0.3 + i * 0.2);
// antenna poking out from under the hat, wheat stalk on top
strokePath(bez([540, 396], [584, 356], [596, 322], [590, 292]), 9, tealDk);
ellipse(590, 284, 13, 13, gold);
ellipse(590, 284, 20, 20, gold, 0.3);

// ---------- the loaf: gloriously, hilariously lopsided ----------
// One side ballooned, the other slumped into a droopy tail; held aloft
// like a trophy. Drawn over the mitts so the grip reads.
const loafShape = (t: number) => {
  const c = Math.cos(t), s = Math.sin(t);
  let k = 1 + 0.30 * Math.max(0, c) ** 1.5;            // giant right bulge
  k -= 0.34 * Math.max(0, -c) ** 2;                    // pinched left end
  k += 0.16 * Math.max(0, -s) * Math.max(0, c);        // proud top dome
  k -= 0.10 * Math.max(0, s);                          // flatter underside
  k += 0.035 * Math.sin(t * 5 + 1);                    // hand-shaped wobble
  return k;
};
blob(556, 238, 238, 162, -0.14, loafShape, crustDk);               // crust shadow side
blob(548, 222, 238, 162, -0.14, loafShape, crust);
blob(540, 206, 220, 146, -0.14, loafShape, crustLt, 0.85);
ellipse(648, 138, 118, 62, C("#f7c46a"), 0.75, -0.25);             // golden top light
ellipse(452, 308, 118, 42, crustDk, 0.35, -0.12);                  // toasted underside
// droopy tail tip curling down on the left, still soft
strokePath(bez([398, 238], [328, 276], [306, 324], [332, 354]), 60, crust);
strokePath(bez([398, 232], [334, 270], [316, 316], [336, 344]), 38, crustLt);
ellipse(338, 352, 19, 16, crumb);                                  // torn soft tip
// scoring slashes bursting open along the dome
for (const [sx, sy, sr] of [[468, 176, -0.62], [576, 142, -0.55], [682, 152, -0.42]] as const) {
  ellipse(sx, sy, 44, 14, crumb, 1, sr);
  ellipse(sx, sy - 3, 34, 8, C("#fff0cd"), 1, sr);
  capsule(sx - 34, sy + 16, sx + 30, sy - 14, 6, crustDk, 0.5);
}
// flour dusting still clinging to the crust + a few heroic cracks
ellipse(500, 196, 52, 18, flourW, 0.5, -0.2);
ellipse(716, 216, 40, 16, flourW, 0.45, 0.3);
ellipse(368, 214, 30, 13, flourW, 0.5, -0.4);
// mitts re-grip over the crust edge
blob(412, 316, 40, 32, -0.4, (t) => 1 + 0.12 * Math.sin(t * 4), coral);
blob(664, 326, 40, 32, 0.4, (t) => 1 + 0.12 * Math.sin(t * 4 + 2), coral);
arc(412, 316, 28, 21, 0.4, 2.6, 6, C("#d96a55"), 0.85);
arc(664, 326, 28, 21, 0.6, 2.8, 6, C("#d96a55"), 0.85);
ellipse(398, 300, 13, 9, flourW, 0.85, -0.4);
ellipse(650, 310, 13, 9, flourW, 0.85, 0.4);

// steam curls + sparkles: fresh out of the oven, still singing
for (const [sx, sy, ph] of [[470, 96, 0], [610, 72, 2], [740, 104, 4]] as const) {
  const pts: Pt[] = [];
  for (let i = 0; i <= 30; i++) {
    const t = i / 30;
    pts.push([sx + Math.sin(t * 5.2 + ph) * 16 * (0.4 + t), sy - t * 74]);
  }
  strokePath(pts, 11, flourW, 0.55);
  strokePath(pts, 5, flourW, 0.8);
}
function sparkle(cx: number, cy: number, r: number, c: Col, a = 0.95) {
  poly([[cx, cy - r], [cx + r * 0.24, cy - r * 0.24], [cx + r, cy], [cx + r * 0.24, cy + r * 0.24],
        [cx, cy + r], [cx - r * 0.24, cy + r * 0.24], [cx - r, cy], [cx - r * 0.24, cy - r * 0.24]], c, a);
}
sparkle(238, 150, 26, gold);
sparkle(846, 250, 22, gold);
sparkle(792, 128, 15, C("#ffd97a"));
sparkle(176, 420, 16, C("#ffd97a"));
sparkle(700, 420, 13, gold, 0.8);

// flour still hanging in the air everywhere
for (let i = 0; i < 150; i++) {
  const x = 90 + rnd() * 850, y = 70 + rnd() * 740;
  ellipse(x, y, 1.6 + rnd() * 4.2, 1.4 + rnd() * 3.2, flourW, 0.28 + rnd() * 0.5);
}
for (let i = 0; i < 40; i++)  // denser cloud around the robot
  ellipse(300 + rnd() * 420, 300 + rnd() * 480, 2 + rnd() * 5, 2 + rnd() * 4, flourW, 0.5 + rnd() * 0.45);

// ---------- "TA-DA!" — hand-lettered, because it earned it ----------
blob(196, 128, 118, 66, -0.06, (t) => 1 + 0.05 * Math.sin(t * 4), flourW);
poly([[262, 176], [330, 232], [238, 186]], flourW);   // bubble tail toward the loaf
const letters: Record<string, Pt[][]> = {
  T: [[[0, 0], [34, 0]], [[17, 0], [17, 48]]],
  A: [[[0, 48], [17, 0], [34, 48]], [[8, 32], [26, 32]]],
  "-": [[[4, 24], [28, 24]]],
  D: [[[4, 0], [4, 48]], [[4, 0], [20, 2], [32, 14], [32, 34], [20, 46], [4, 48]]],
  "!": [[[17, 0], [17, 32]]],
};
let lx = 118;
for (const ch of "TA-DA!") {
  for (const seg of letters[ch])
    strokePath(seg.map(([x, y]) => [lx + x, 104 + y] as Pt), 9, red);
  if (ch === "!") ellipse(lx + 17, 150, 6, 6, red);
  lx += 40;
}

// warm vignette to finish
for (let iy = 0; iy < PH; iy += 2) for (let ix = 0; ix < PW; ix += 2) {
  const dx = (ix / PW - 0.5) * 2, dy = (iy / PH - 0.52) * 2;
  const d = Math.hypot(dx, dy);
  if (d > 0.92) {
    const a = Math.min(0.30, (d - 0.92) * 0.55);
    blend(ix, iy, C("#8a4d1d"), a); blend(ix + 1, iy, C("#8a4d1d"), a);
    blend(ix, iy + 1, C("#8a4d1d"), a); blend(ix + 1, iy + 1, C("#8a4d1d"), a);
  }
}

// ---------- downsample + PNG encode (pure node, offline) ----------
const out = new Uint8Array(W * H * 4);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  let r = 0, g = 0, b = 0;
  for (let dy = 0; dy < S; dy++) for (let dx = 0; dx < S; dx++) {
    const i = ((y * S + dy) * PW + x * S + dx) * 4;
    r += px[i]; g += px[i + 1]; b += px[i + 2];
  }
  const o = (y * W + x) * 4, n = S * S;
  out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
}
const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 6;  // 8-bit RGBA
// Paeth-filtered scanlines for a small file.
const raw = Buffer.alloc(H * (1 + W * 4));
for (let y = 0; y < H; y++) {
  const ro = y * (1 + W * 4);
  raw[ro] = 4;
  for (let i = 0; i < W * 4; i++) {
    const a = i >= 4 ? out[y * W * 4 + i - 4] : 0;
    const b = y > 0 ? out[(y - 1) * W * 4 + i] : 0;
    const cc = i >= 4 && y > 0 ? out[(y - 1) * W * 4 + i - 4] : 0;
    const p = a + b - cc, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - cc);
    const pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : cc;
    raw[ro + 1 + i] = (out[y * W * 4 + i] - pred) & 0xff;
  }
}
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", new Uint8Array(0)),
]);

const dirs = [process.env.MAKEFUN_OUTPUT_DIR, "/output", "out"].filter(Boolean) as string[];
let wrote = "";
for (const dir of dirs) {
  try {
    if (dir === "/output" && !existsSync(dir)) continue;
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "entry.png"), png);
    wrote = join(dir, "entry.png");
    break;
  } catch { /* try the next location */ }
}
console.log(`entry.png ${W}x${H} ${png.length} bytes -> ${wrote || "(nowhere writable)"}`);
if (!wrote) process.exit(1);
