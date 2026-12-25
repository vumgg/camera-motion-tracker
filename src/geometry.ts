import * as THREE from 'three';

// The grid is denser near the camera. Depth is logarithmic, so each row
// samples about the same number of metres per pixel in the hero view.
export const createLandscape = (data: ArrayBuffer, margin = 0) => {
  const [nx, ny, near, far, spread, step, sx, sd] = new Float32Array(
    data,
    0,
    8,
  );
  const pixels = new Uint8Array(data, 32, (nx + 1) * (ny + 1) * 4);
  const heights = new Float32Array(data, 32 + pixels.length);
  const width = nx / step + 1,
    height = ny / step + 1;
  const positions = new Float32Array(width * height * 3);
  const uv = new Float32Array(width * height * 2);
  const triangles = new Uint32Array((width - 1) * (height - 1) * 6);
  for (let j = 0, t = 0; j < height; j++) {
    const v = j / (height - 1);
    const d = near * (far / near) ** v;
    for (let i = 0; i < width; i++) {
      const k = j * width + i;
      positions[3 * k] = ((2 * i) / (width - 1) - 1) * spread * (d + margin);
      positions[3 * k + 1] = heights[k];
      positions[3 * k + 2] = -d;
      uv[2 * k] = (i * step + 0.5) / (nx + 1);
      uv[2 * k + 1] = (j * step + 0.5) / (ny + 1);
      if (i === width - 1 || j === height - 1) continue;
      triangles[t++] = k;
      triangles[t++] = k + 1;
      triangles[t++] = k + width;
      triangles[t++] = k + width;
      triangles[t++] = k + 1;
      triangles[t++] = k + width + 1;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(new THREE.BufferAttribute(triangles, 1));
  const map = new THREE.DataTexture(pixels, nx + 1, ny + 1);
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return {geometry, map, sun: new THREE.Vector2(sx, sd)};
};
