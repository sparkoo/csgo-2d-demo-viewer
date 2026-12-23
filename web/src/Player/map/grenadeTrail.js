import { radarLayer } from "./radarLayer.js";

const bandCount = 12;
const tailOpacity = 0.15;

export function trailOpacity(progress, remainingOpacity) {
  return Math.max(0, remainingOpacity - (1 - tailOpacity) * (1 - progress));
}

export function trailImpactDots(points, impacts, remainingOpacity, elevations, lowerFloorMaxZ) {
  if (!impacts?.length || points.length < 4 || remainingOpacity <= 0) return [];

  const distances = [0];
  let length = 0;
  for (let i = 2; i < points.length; i += 2) {
    length += Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1]);
    distances.push(length);
  }
  if (!length) return [];

  return impacts.flatMap((index) => {
    const opacity = trailOpacity(distances[index] / length, remainingOpacity);
    if (!(opacity > 0)) return [];
    const dot = { x: points[2 * index], y: points[2 * index + 1], opacity };
    if (Number.isFinite(lowerFloorMaxZ)) dot.layer = radarLayer(elevations?.[index], lowerFloorMaxZ);
    return [dot];
  });
}

function interpolate(from, to, fraction) {
  return {
    x: from.x + (to.x - from.x) * fraction,
    y: from.y + (to.y - from.y) * fraction,
    z: from.z + (to.z - from.z) * fraction,
  };
}

function appendBand(bands, vertices, opacity, lowerFloorMaxZ) {
  let layer = radarLayer(vertices[0].z, lowerFloorMaxZ);
  let points = [vertices[0].x, vertices[0].y];
  const append = ({ x, y }) => {
    if (x !== points.at(-2) || y !== points.at(-1)) points.push(x, y);
  };
  const emit = () => {
    if (points.length < 4) return;
    const band = { points: points.join(" "), opacity };
    if (Number.isFinite(lowerFloorMaxZ)) band.layer = layer;
    bands.push(band);
  };
  for (let i = 1; i < vertices.length; i++) {
    const point = vertices[i];
    const nextLayer = radarLayer(point.z, lowerFloorMaxZ);
    if (nextLayer !== layer) {
      const previous = vertices[i - 1];
      const split = interpolate(previous, point, (lowerFloorMaxZ - previous.z) / (point.z - previous.z));
      append(split);
      emit();
      points = [split.x, split.y];
      layer = nextLayer;
    }
    append(point);
  }
  emit();
}

export function trailBands(points, remainingOpacity, elevations, lowerFloorMaxZ) {
  if (!points || points.length < 4 || remainingOpacity <= 0) return [];

  // Use distance along the path so the fade follows it through turns.
  const layered = Number.isFinite(lowerFloorMaxZ) && elevations?.length === points.length / 2;
  const vertices = [{ x: points[0], y: points[1], z: layered ? elevations[0] : 0, distance: 0 }];
  for (let i = 2; i < points.length; i += 2) {
    const x = points[i];
    const y = points[i + 1];
    const z = layered ? elevations[i / 2] : 0;
    const prev = vertices[vertices.length - 1];
    const distance = Math.hypot(x - prev.x, y - prev.y);
    if (distance > 0 || z !== prev.z) vertices.push({ x, y, z, distance: prev.distance + distance });
  }
  const last = vertices[vertices.length - 1];
  if (!last.distance) return [];
  const bands = [];
  let next = 1;
  let start = vertices[0];
  for (let i = 0; i < bandCount; i++) {
    const progress = (i + 1) / bandCount;
    const distance = last.distance * progress;
    const bandVertices = [start];
    while (vertices[next].distance < distance) bandVertices.push(vertices[next++]);
    const to = vertices[next];
    const from = vertices[next - 1];
    const fraction = (distance - from.distance) / (to.distance - from.distance);
    const end = fraction === 1 ? to : interpolate(from, to, fraction);
    bandVertices.push(end);
    const opacity = trailOpacity(progress, remainingOpacity);
    if (opacity > 0) appendBand(bands, bandVertices, opacity, layered ? lowerFloorMaxZ : undefined);
    if (fraction === 1 && next < vertices.length - 1) next++;
    start = end;
  }
  return bands;
}
