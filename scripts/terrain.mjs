// Units are metres. In plan view +x is camera right and +d is towards the horizon.
// A dune is [crest x, crest d, height, half-span, windward bearing in
// degrees from +x, horn depth, windward run / height, asymmetry, lee slope].
const near = [
  // The large central crescent, its split horn and the low sand behind it
  [43, 283, 8.6, 74, 86, 14, 6.7, 0.04, 0.39],
  [-100, 279, 12.3, 58, -10, 20, 6.6, -0.2, 0.57],
  [-125, 316, 15.1, 93, -18, 25, 5.5, 0.3, 0.56],
  [-188, 299, 9.2, 99, 94, 12, 6.7, 0.36, 0.36],
  [-200, 330, 17, 74, 19, 34, 4.8, 0.26, 0.66],
  [4, 357, 11, 61, 50, 22, 6.5, 0.35, 0.6],

  // Interlocking right wall and a long descending spur
  [89, 231, 14.7, 60, -29, 18, 4.3, 0.31, 0.62],
  [145, 284, 20.2, 92, 29, 27, 5.2, -0.15, 0.6],
  [62, 227, 7.8, 78, 124, 9, 5.3, 0.18, 0.54],
  [88, 293, 13.8, 73, 40, 31, 5.3, -0.23, 0.58],
  [182, 311, 11, 82, 33, 48, 5.0, 0.1, 0.62],

  // The near left scarp curves south through the basin
  [-77, 205, 9.2, 48, 16, 13, 6.4, -0.27, 0.66],
  [-71, 181, 5.4, 34, -3, 16, 7.5, 0.26, 0.66],
  [-81, 165, 2.4, 21, 39, 10, 5.6, -0.16, 0.59],
  [-91, 236, 6.0, 65, 76, 9, 6.0, 0.2, 0.41],
  [-148, 243, 8.5, 86, 99, 23, 6.4, -0.32, 0.4],
  [-43, 207, 2.7, 53, 128, 6, 6.1, -0.1, 0.34],
  [20, 194, 2.8, 76, 104, 8, 7.9, 0.25, 0.23],

  // Low foreground tongues, keeping the right and middle of the frame open
  [-13, 102, 6.2, 31, 48, 12.5, 5.9, 0.23, 0.7],
  [-32, 114, 3.8, 21, 23, 14, 6.3, -0.3, 0.58],
  [-35, 130, 4.2, 26, -19, 11, 4.7, 0.15, 0.66],
  [-60, 130, 3.4, 37, 6, 8, 5.8, -0.12, 0.54],
  [-76, 120, 6.9, 41, 70, 14, 6.4, 0.25, 0.54],
  [-26, 141, 2.5, 18, -13, 7, 6.0, 0.1, 0.6],
  [6, 117, 2.6, 17, -31, 12, 6.7, 0.19, 0.71],
  [74, 110, 3.4, 60, 106, 12, 8.5, -0.11, 0.27],
  [47, 145, 2.1, 80, 113, 6, 11.8, 0.1, 0.15],
  [24, 156, 2.2, 75, 109, 6, 12.6, -0.1, 0.22],
];

const skyline = [
  [-224, 1144, 39, 147, 29, 46, 5.9, 0.03, 0.58],
  [342, 1218, 34, 135, 60, 61, 5.2, 0.35, 0.5],
  [-792, 1342, 42, 259, 89, 75, 6.1, 0.19, 0.62],
  [142, 384, 22, 68, 22, 28, 5.6, 0.3, 0.64],
  [51, 402, 20, 93, 44, 36, 4.5, 0.14, 0.64],
  [-63, 397, 18, 87, 39, 30, 4.8, 0.03, 0.68],
  [-237, 427, 15.4, 73, 11, 29, 5.3, -0.12, 0.64],
  [227, 392, 17.4, 78, 20, 43, 5.6, -0.17, 0.66],
];

let seed = 129087;
function rand() {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return seed / 4294967296;
}
const random = (a, b) => a + (b - a) * rand();
const perm = Float64Array.from({length: 65536}, () => rand() * 2 - 1);
function noise(x, y) {
  const i = Math.floor(x),
    j = Math.floor(y);
  let u = x - i,
    v = y - j;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  const n = (i + j * 331) & 65535;
  const a = perm[n] * (1 - u) + perm[(n + 1) & 65535] * u;
  const b = perm[(n + 331) & 65535] * (1 - u) + perm[(n + 332) & 65535] * u;
  return a + (b - a) * v;
}

function scatter(start, end, spacing, min, max) {
  const field = [];
  for (let d = start; d < end; d += spacing) {
    for (let x = -d - 200; x <= d + 200; x += spacing * 1.13) {
      const h = random(min, max);
      const a = random(-44, 47);
      field.push([
        x + random(-0.58, 0.58) * spacing,
        d + random(-0.5, 0.5) * spacing,
        h,
        random(3.6, 6.8) * h,
        a,
        random(0.45, 2.95) * h,
        random(3.7, 6.5),
        random(-0.54, 0.54),
        random(0.5, 0.72),
      ]);
    }
  }
  return field;
}

// Index the curved ridges once for fast evaluation at every sample.
function index(raw, size) {
  const bins = new Map();
  for (const [x, d, h, w, bearing, bend, run, skew, slope] of raw) {
    const a = (bearing * Math.PI) / 180;
    const c = Math.cos(a),
      s = Math.sin(a);
    const dune = {
      x,
      d,
      h,
      w,
      bend,
      run,
      skew,
      slope,
      c,
      s,
      phase: random(0, 6.28),
    };
    const L = run * h + 2,
      M = bend * 1.25 + (1.65 / slope) * h + 3;
    const dx = w * Math.abs(s),
      dd = w * Math.abs(c);
    const x0 = Math.floor((x - dx - (c > 0 ? M : L) * Math.abs(c)) / size);
    const x1 = Math.floor((x + dx + (c > 0 ? L : M) * Math.abs(c)) / size);
    const d0 = Math.floor((d - dd - (s > 0 ? M : L) * Math.abs(s)) / size);
    const d1 = Math.floor((d + dd + (s > 0 ? L : M) * Math.abs(s)) / size);
    for (let j = d0; j <= d1; j++)
      for (let i = x0; i <= x1; i++) {
        const k = j * 1024 + i;
        if (!bins.has(k)) bins.set(k, []);
        bins.get(k).push(dune);
      }
  }
  return (x, d) => bins.get(Math.floor(x / size) + Math.floor(d / size) * 1024);
}

const big = index([...near, ...skyline, ...scatter(439, 2110, 88, 7, 20)], 43);
const small = index(scatter(299, 1780, 43, 2.7, 9.3), 20);
const tongues = index(scatter(75, 580, 21, 1.25, 4.1), 12);

function smoothMax(a, b, k) {
  const e = Math.max(0, k - Math.abs(a - b));
  return Math.max(a, b) + (e * e) / (4 * k);
}

function crests(x, d, dunes) {
  let height = 0;
  if (!dunes) return height;
  for (let i = 0; i < dunes.length; i++) {
    const q = dunes[i];
    const dx = x - q.x,
      dd = d - q.d;
    const t = (dd * q.c - dx * q.s) / q.w;
    if (t <= -1 || t >= 1) continue;
    const h = q.h * (1 - t * t) * (1 + t * q.skew);
    if (h * 1.9 < height) continue;
    const u = dx * q.c + dd * q.s + q.bend * t * t * (1 - 0.48 * t * q.skew);
    if (u < -q.h * 0.15 - (2.3 * h) / q.slope || u > q.h * (q.run + 0.3))
      continue;
    const crest =
      u +
      0.081 * q.h * Math.sin(7.1 * t + q.phase) +
      0.037 * q.h * Math.sin(t * 12 - q.phase);
    const run = q.run * q.h * Math.sqrt(1 - t * t);
    const grade =
      q.slope / Math.sqrt(1 + (2.4 * t * t * q.bend * q.bend) / (q.w * q.w));
    const v = Math.max(0, crest / run);
    if (v > 1) continue;
    // Convex stoss side, then a sharp lip and a concave talus toe.
    const up = h * (1 - v) * (1 - v) * (1 + 1.23 * v);
    const lee = h + grade * crest;
    const lip = -smoothMax(-up, -lee, 0.011 * q.h);
    const toe = Math.min(0.87 * h, 0.68 * q.h);
    if (lip <= -toe) continue;
    const shape = crest < 0 ? smoothMax(0, lip, toe) : lip;
    const blend = Math.min(0.41 * q.h, shape * 0.9);
    if (blend > 0) height = smoothMax(height, shape, blend);
  }
  return height;
}

const fade = (a, b, x) => {
  const f = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return f * f * (3 - 2 * f);
};

// Intersections of sloping planes give the featured ridges their distinct
// broken lips. Blend the slip faces into the basin at the angle of repose.
const cut = (a, b, k) => -smoothMax(-a, -b, k);
function hero(x, d) {
  const u = x + 46,
    v = d - 283;
  const back = 16.0 - 0.066 * u - 0.00048 * u * u - 0.028 * v - 0.00155 * v * v;
  const west = 16.8 + 0.66 * u + 0.051 * v - 0.0012 * v * v;
  const front =
    17.5 +
    0.342 * v -
    0.0013 * v * v +
    cut(smoothMax(0.286 * u, -3, 2.7), 8.1 - 0.142 * u, 5.5) +
    0.57 * Math.sin(u * 0.11);
  const lip = cut(cut(west, front, 2.6), back, 0.68);
  const central = smoothMax(0, lip, 7);

  const a = x - 109,
    b = d - 227;
  const edge = a - 0.54 * b + 0.0041 * b * b + 1.5 * Math.sin(0.14 * b);
  const h = 17 + 0.108 * b - 0.00285 * b * b - 0.00091 * a * a;
  const face = h + 0.678 * edge;
  const ramp = h - 0.061 * edge - 0.00071 * edge * edge;
  const right = smoothMax(0, cut(face, ramp, 0.57), 11.1);
  return smoothMax(
    central,
    right,
    Math.max(0.001, Math.min(5, central, right)),
  );
}

// Extend the near dunes to the sides of the original, stationary view.
const wings = index(
  [...scatter(55, 370, 56, 5, 13), ...scatter(80, 370, 90, 8, 17)],
  27,
);
export function elevation(x, d, flight = false) {
  // Rotate the noise domains to keep the wind scours off the texture axes.
  const a = x * 0.84 + d * 0.54,
    b = d * 0.84 - x * 0.54;
  const scale = 0.44 + 0.56 * fade(95, 360, d);
  const shiftX =
    8 * noise(a / 69, b / 66) +
    2.6 * noise(x / 26, d / 22) +
    0.86 * noise(b / 11, a / 9);
  const shiftD =
    8 * noise(b / 78 + 71, a / 56) +
    2.2 * noise(d / 26, x / 27) +
    0.75 * noise(a / 11 + 77, b / 13);
  const X = x + shiftX * scale,
    D = d + shiftD * scale;
  let large = crests(X, D, big(X, D));
  if (d < 458 && x > -135 && x < 315) {
    const broad = hero(x + (X - x) * 0.43, d + (D - d) * 0.35);
    large = smoothMax(large, broad, Math.max(0.001, Math.min(4, large, broad)));
  }
  if (flight && d < 440) {
    const fadeIn =
      fade(0.51 * d, 0.62 * d + 36, Math.abs(x)) * (1 - fade(317, 439, d));
    if (fadeIn > 0) {
      const more = crests(X, D, wings(X, D)) * fadeIn;
      large = smoothMax(large, more, Math.max(0.001, Math.min(4, large, more)));
    }
  }
  const mid = d > 255 ? crests(X, D, small(X, D)) * fade(255, 382, d) : 0;
  let low = 0;
  if (d < 610) {
    const coverage = 0.18 + 0.82 * fade(-0.5, 0.68, noise(b / 79, a / 51));
    low = crests(X, D, tongues(X, D)) * coverage * (1 - fade(420, 595, d));
  }
  const roll =
    3.1 * noise(a / 117, b / 144) +
    1.7 * noise(b / 58, a / 42) +
    0.69 * noise(a / 23, b / 33);
  const drift =
    0.26 * noise((a + shiftX * 0.4) / 11, b / 24) +
    0.095 * noise(a / 4.4, b / 13) +
    0.038 * noise((x + 2 * d) / 5.3, b / 8);
  const open =
    fade(76, 126, d) * fade(-10, 81, x + 71) * (1 - fade(190, 237, d));
  const shelf =
    fade(195, 235, d) *
    (1 - fade(290, 340, d)) *
    fade(-133, -65, x) *
    (1 - fade(48, 98, x));
  const scours =
    noise((d - 0.26 * x + 1.3 * shiftD) / 5.8, x / 29) *
    (1 - fade(206, 350, d));
  return (
    large * (1 - 0.22 * fade(319, 468, d)) +
    (mid * 0.73 + low * 0.69 * (1 - open)) * (1 - 0.94 * shelf) +
    scale * roll +
    drift * (0.45 + 0.65 * scale) +
    scours * 0.219
  );
}
