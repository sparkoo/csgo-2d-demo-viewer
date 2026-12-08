export const smokeGridWidth = 32;
const stride = smokeGridWidth + 2;
const outside = 2;

// Marching squares: corners are TL, TR, BR, BL; edge numbers are
// top, right, bottom, left. Diagonally touching smoke cells stay separate.
const tileEdges = [
  [], [0, 3], [0, 1], [3, 1], [1, 2], [0, 3, 1, 2], [0, 2], [2, 3],
  [2, 3], [0, 2], [0, 1, 2, 3], [1, 2], [3, 1], [0, 1], [0, 3], [],
];
const vertexStride = stride * 2; // doubled coordinates store half-cell positions as integers
const edgeOffsets = [-vertexStride, 1, vertexStride, -1];
const cornerTrim = 2.25;
const maxRoundingRadius = 4;
const minRetainedArea = 0.85;
const roundingDiscs = Array.from({ length: maxRoundingRadius + 1 }, (_, radius) => {
  const offsets = [];
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy <= radius * radius) offsets.push(dy * stride + dx);
    }
  }
  return offsets;
});

// Flood-fill the exterior so enclosed holes count as smoke.
function markOutside(grid) {
  const queue = new Uint16Array(grid.length);
  let end = 0;
  const visit = (i) => {
    if (grid[i] !== 0) return;
    grid[i] = outside;
    queue[end++] = i;
  };
  visit(0);
  for (let head = 0; head < end; head++) {
    const i = queue[head];
    const x = i % stride;
    if (x > 0) visit(i - 1);
    if (x < stride - 1) visit(i + 1);
    if (i >= stride) visit(i - stride);
    if (i < grid.length - stride) visit(i + stride);
  }
}

// Round broad corners with discs that fit entirely inside the footprint.
function roundFootprint(grid) {
  let minX = stride, minY = stride, maxX = 0, maxY = 0, area = 0;
  for (let y = 1; y <= smokeGridWidth; y++) {
    for (let x = 1; x <= smokeGridWidth; x++) {
      if (grid[y * stride + x] === outside) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
      area++;
    }
  }

  const shortSide = Math.min(maxX - minX + 1, maxY - minY + 1);
  for (let radius = Math.min(maxRoundingRadius, Math.floor(shortSide / 3)); radius >= 2; radius--) {
    const disc = roundingDiscs[radius];
    const rounded = new Uint8Array(grid.length);
    let roundedArea = 0;
    for (let y = minY + radius; y <= maxY - radius; y++) {
      for (let x = minX + radius; x <= maxX - radius; x++) {
        const i = y * stride + x;
        if (grid[i] === outside || disc.some((offset) => grid[i + offset] === outside)) continue;
        for (const offset of disc) {
          if (rounded[i + offset] === 0) {
            rounded[i + offset] = 1;
            roundedArea++;
          }
        }
      }
    }
    if (roundedArea >= area * minRetainedArea) {
      markOutside(rounded);
      return rounded;
    }
  }
  return grid;
}

function beforeCorner([x, y], [nx, ny]) {
  const dx = nx - x;
  const dy = ny - y;
  const fraction = Math.min(0.5, cornerTrim / Math.hypot(dx, dy));
  return `${(x + dx * fraction).toFixed(2)} ${(y + dy * fraction).toFixed(2)}`;
}

function roundedLoop(points) {
  const corners = points.filter(([x, y], i) => {
    const [px, py] = points[(i + points.length - 1) % points.length];
    const [nx, ny] = points[(i + 1) % points.length];
    return (x - px) * (ny - y) !== (y - py) * (nx - x);
  });
  let path = `M${beforeCorner(corners.at(-1), corners[0])}`;
  for (let i = 0; i < corners.length; i++) {
    const corner = corners[i];
    const from = beforeCorner(corner, corners[(i + corners.length - 1) % corners.length]);
    const to = beforeCorner(corner, corners[(i + 1) % corners.length]);
    path += `L${from}Q${corner.join(" ")} ${to}`;
  }
  return path + "Z";
}

function smokeOutline(grid) {
  const neighbors = new Map();
  const connect = (from, to) => {
    const links = neighbors.get(from);
    if (links) links.push(to);
    else neighbors.set(from, [to]);
  };
  for (let y = 0; y < stride - 1; y++) {
    for (let x = 0; x < stride - 1; x++) {
      const i = y * stride + x;
      const tile = Number(grid[i] !== outside) | (Number(grid[i + 1] !== outside) << 1) |
        (Number(grid[i + stride + 1] !== outside) << 2) | (Number(grid[i + stride] !== outside) << 3);
      const edges = tileEdges[tile];
      const center = (2 * y + 1) * vertexStride + 2 * x + 1;
      for (let j = 0; j < edges.length; j += 2) {
        const a = center + edgeOffsets[edges[j]];
        const b = center + edgeOffsets[edges[j + 1]];
        connect(a, b);
        connect(b, a);
      }
    }
  }

  let path = "";
  const visited = new Set();
  for (const start of neighbors.keys()) {
    if (visited.has(start)) continue;
    const points = [];
    let current = start;
    let previous;
    do {
      visited.add(current);
      points.push([(current % vertexStride - 1) / 2, (Math.floor(current / vertexStride) - 1) / 2]);
      const [a, b] = neighbors.get(current);
      [previous, current] = [current, a === previous ? b : a];
    } while (current !== start);
    path += roundedLoop(points);
  }
  return path;
}

export function smokeMaskPath(mask) {
  const bytes = Uint8Array.from(atob(mask), (char) => char.charCodeAt(0));
  if (bytes.length !== smokeGridWidth * 4) return "";
  const rows = new DataView(bytes.buffer);
  const grid = new Uint8Array(stride * stride);
  for (let y = 0; y < smokeGridWidth; y++) {
    const row = rows.getUint32(y * 4, true);
    const start = (y + 1) * stride + 1;
    for (let x = 0; x < smokeGridWidth; x++) grid[start + x] = (row >>> x) & 1;
  }
  markOutside(grid);
  return smokeOutline(roundFootprint(grid));
}
