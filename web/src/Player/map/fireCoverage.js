const maxNeighborDistanceInRadii = 2.3;
const cellsPerRadius = 8;
const closingRadius = cellsPerRadius;
const maxGridCells = 65536;
const closingDisk = [];
for (let dy = -closingRadius; dy <= closingRadius; dy++) {
  for (let dx = -closingRadius; dx <= closingRadius; dx++) {
    if (dx * dx + dy * dy <= closingRadius ** 2) closingDisk.push([dx, dy]);
  }
}

export function fireCoverage(centers, radius) {
  const patches = Array.from({ length: centers.length / 2 }, (_, i) => ({
    cx: centers[i * 2], cy: centers[i * 2 + 1],
  }));
  const maxDistanceSquared = (radius * maxNeighborDistanceInRadii) ** 2;
  let bridges = "";
  const links = [];
  for (let i = 0; i < patches.length; i++) {
    const { cx, cy } = patches[i];
    for (let j = i + 1; j < patches.length; j++) {
      const next = patches[j];
      const distanceSquared = (cx - next.cx) ** 2 + (cy - next.cy) ** 2;
      if (distanceSquared > 0 && distanceSquared <= maxDistanceSquared) {
        bridges += `M${cx} ${cy}L${next.cx} ${next.cy}`;
        links.push([i, j]);
      }
    }
  }
  return { patches, bridges, fill: gapFill(patches, links, radius) };
}

function gapFill(patches, links, radius) {
  if (!(radius > 0) || !patches.some(({ cx, cy }) => cx !== patches[0].cx || cy !== patches[0].cy)) return "";
  const step = radius / cellsPerRadius;
  const xs = patches.map(({ cx }) => cx);
  const ys = patches.map(({ cy }) => cy);
  const padding = radius + (closingRadius + 2) * step;
  const x0 = Math.min(...xs) - padding;
  const y0 = Math.min(...ys) - padding;
  const width = Math.ceil((Math.max(...xs) - x0 + padding) / step);
  const height = Math.ceil((Math.max(...ys) - y0 + padding) / step);
  if (!(width * height <= maxGridCells)) return "";

  const grid = new Uint8Array(width * height);
  const expanded = new Uint8Array(grid.length);
  const outerRadius = cellsPerRadius + closingRadius;
  const points = patches.map(({ cx, cy }) => [(cx - x0) / step, (cy - y0) / step]);
  // Rasterize the rendered disks and bridges, plus a dilated copy for closing notches.
  const stamp = ([ax, ay], [bx, by]) => {
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSquared = dx * dx + dy * dy;
    for (let y = Math.floor(Math.min(ay, by) - outerRadius); y < Math.ceil(Math.max(ay, by) + outerRadius); y++) {
      for (let x = Math.floor(Math.min(ax, bx) - outerRadius); x < Math.ceil(Math.max(ax, bx) + outerRadius); x++) {
        const px = x + .5 - ax;
        const py = y + .5 - ay;
        const t = lengthSquared ? Math.max(0, Math.min(1, (px * dx + py * dy) / lengthSquared)) : 0;
        const distanceSquared = (px - t * dx) ** 2 + (py - t * dy) ** 2;
        if (distanceSquared <= outerRadius ** 2) expanded[y * width + x] = 1;
        if (distanceSquared <= cellsPerRadius ** 2) grid[y * width + x] = 1;
      }
    }
  };
  for (const point of points) stamp(point, point);
  for (const [a, b] of links) stamp(points[a], points[b]);

  // Erode the dilated copy back to size. Only narrow concavities should gain coverage.
  const closedGap = 2;
  const offsets = closingDisk.map(([dx, dy]) => dx + dy * width);
  for (let y = closingRadius; y < height - closingRadius; y++) {
    for (let x = closingRadius; x < width - closingRadius; x++) {
      const i = y * width + x;
      if (!grid[i] && expanded[i] && offsets.every((offset) => expanded[i + offset])) grid[i] = closedGap;
    }
  }

  // Flood from outside the closed shape to find any remaining enclosed holes.
  const outside = 3;
  const queue = new Uint32Array(grid.length);
  let end = 0;
  const visit = (i) => {
    if (grid[i] !== 0) return;
    grid[i] = outside;
    queue[end++] = i;
  };
  visit(0);
  for (let head = 0; head < end; head++) {
    const i = queue[head];
    const x = i % width;
    const y = Math.floor(i / width);
    for (let row = Math.max(0, y - 1); row <= Math.min(height - 1, y + 1); row++) {
      for (let col = Math.max(0, x - 1); col <= Math.min(width - 1, x + 1); col++) visit(row * width + col);
    }
  }

  let path = "";
  const needsFill = (i) => grid[i] === 0 || grid[i] === closedGap;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      if (!needsFill(y * width + x)) continue;
      const start = x;
      while (needsFill(y * width + x + 1)) x++;
      // Overlap the edge by half a sample to avoid a seam against the SVG shapes.
      const left = (x0 + (start - .5) * step).toFixed(4);
      const right = (x0 + (x + 1.5) * step).toFixed(4);
      const top = (y0 + (y - .5) * step).toFixed(4);
      const bottom = (y0 + (y + 1.5) * step).toFixed(4);
      path += `M${left} ${top}H${right}V${bottom}H${left}Z`;
    }
  }
  return path;
}
