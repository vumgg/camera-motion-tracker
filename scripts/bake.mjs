import {mkdirSync, writeFileSync} from 'node:fs';
import {elevation} from './terrain.mjs';

// The grid grows with distance. Extra width beyond the view allows a camera
// move, while keeping sub-metre sampling around the prominent crests.
const draft = process.argv.includes('--draft');
const flight = process.argv.includes('--flight');
const nx = draft ? 1536 : flight ? 3840 : 3072;
const ny = draft ? 1152 : flight ? 2496 : 2304;
const step = draft ? 2 : 3;
const near = flight ? 16 : 52,
  far = 2240,
  spread = 0.965;
const margin = flight ? 260 : 0;
const azimuth = (8 * Math.PI) / 180;
const sx = Math.cos(azimuth),
  sd = Math.sin(azimuth);
const dz = Math.log(far / near) / ny,
  dx = (spread * 2) / nx;
const w = nx + 1,
  h = ny + 1;
const heights = new Float32Array(w * h);
const depths = Float64Array.from(
  {length: h},
  (_, j) => near * Math.exp(j * dz),
);
const file = new ArrayBuffer(
  32 + 4 * w * h + 4 * (nx / step + 1) * (ny / step + 1),
);
new Float32Array(file, 0, 8).set([nx, ny, near, far, spread, step, sx, sd]);
const texels = new Uint8ClampedArray(file, 32, w * h * 4);
const vertices = new Float32Array(file, 32 + w * h * 4);

console.time('Sculpt');
let v = 0;
for (let j = 0; j < h; j++) {
  const d = depths[j];
  for (let i = 0; i < w; i++) {
    const value = elevation((i - nx / 2) * dx * (d + margin), d, flight);
    heights[j * w + i] = value;
    if (i % step === 0 && j % step === 0) vertices[v++] = value;
  }
}
console.timeEnd('Sculpt');

function sample(u, v) {
  const i = u | 0,
    j = v | 0,
    k = i + j * w;
  const s = u - i,
    t = v - j;
  return (
    (heights[k] * (1 - s) + heights[k + 1] * s) * (1 - t) +
    (heights[k + w] * (1 - s) + heights[k + w + 1] * s) * t
  );
}

console.time('Lighting');
// Calculate the highest obstruction along the incoming light direction.
// Its angle lets the shader vary the elevation of the sun without rebaking.
for (let j = 0; j < h; j++) {
  const d = depths[j];
  const lateral = d + margin;
  const ray = [];
  for (
    let r = Math.max(0.24, lateral * dx * 1.35);
    r < 162;
    r = 1.103 * r + 0.17
  ) {
    const end = d + sd * r;
    const y = Math.log(end / near) / dz;
    if (y >= ny) break;
    const ratio = lateral / (end + margin);
    ray.push([
      ratio,
      (sx * r) / (end + margin) / dx + (nx / 2) * (1 - ratio),
      y,
      1 / r,
    ]);
  }
  for (let i = 0; i < w; i++) {
    const k = i + j * w;
    const q = heights[k];
    const gx =
      (heights[k + (i < nx ? 1 : 0)] - heights[k - (i > 0 ? 1 : 0)]) /
      (2 * dx * lateral);
    const gd =
      (heights[k + (j < ny ? w : 0)] - heights[k - (j > 0 ? w : 0)]) /
        (2 * dz * d) -
      (i - nx / 2) * dx * gx;
    let horizon = -0.1,
      best = 0;
    for (let n = 0; n < ray.length; n++) {
      const tap = ray[n],
        u = i * tap[0] + tap[1];
      if (u >= nx) break;
      const slope = (sample(u, tap[2]) - q) * tap[3];
      if (slope > horizon) {
        horizon = slope;
        best = n;
      }
    }
    // A knife edge can fall between two taps. Bracket the best interval and
    // resample it to keep a moving view free of scallops at the shadow edge.
    if (horizon > 0.12 && best > 0 && best + 1 < ray.length) {
      const x = (i - nx / 2) * lateral * dx;
      let r = 1 / ray[best][3],
        span = 1 / ray[best + 1][3] - r;
      for (let round = 0; round < 5; round++) {
        span *= 0.5;
        const center = r;
        for (let sign = -1; sign <= 1; sign += 2) {
          const offset = center + sign * span;
          const end = d + sd * offset;
          const u = (x + sx * offset) / ((end + margin) * dx) + nx / 2;
          const v = j + Math.log1p((sd * offset) / d) / dz;
          if (u < 0 || u >= nx || v >= ny) continue;
          const slope = (sample(u, v) - q) / offset;
          if (slope > horizon) {
            horizon = slope;
            r = offset;
          }
        }
      }
    }
    let relief = 0;
    for (let r = 2; r < 55; r *= 3) {
      const ax = Math.min(Math.round(r / (dx * lateral)), i, nx - i);
      const ad = Math.min(Math.round(r / (dz * d)), j, ny - j) * w;
      relief +=
        (4 * q -
          heights[k - ax] -
          heights[k + ax] -
          heights[k - ad] -
          heights[k + ad]) /
        (4 * r);
    }
    texels[k * 4] = 128 + gx * 92;
    texels[k * 4 + 1] = 128 + gd * 92;
    texels[k * 4 + 2] = 15 + 216 * horizon;
    texels[k * 4 + 3] = 128 + 174 * relief;
  }
}
console.timeEnd('Lighting');
mkdirSync(new URL('../public/', import.meta.url), {recursive: true});
writeFileSync(
  new URL(
    flight ? '../public/flight.bin' : '../public/sand.bin',
    import.meta.url,
  ),
  new Uint8Array(file),
);
console.log(
  'Baked ' +
    vertices.length.toLocaleString() +
    ' vertices and ' +
    (w * h).toLocaleString() +
    ' lighting samples.',
);
