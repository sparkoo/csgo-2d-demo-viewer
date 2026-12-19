const bandCount = 12;
const tailOpacity = 0.15;

export function trailOpacity(progress, remainingOpacity) {
  return Math.max(0, remainingOpacity - (1 - tailOpacity) * (1 - progress));
}

export function trailImpactDots(points, impacts, remainingOpacity) {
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
    return opacity > 0 ? [{ x: points[2 * index], y: points[2 * index + 1], opacity }] : [];
  });
}

export function trailBands(points, remainingOpacity) {
  if (!points || points.length < 4 || remainingOpacity <= 0) return [];

  // Use distance along the path so the fade follows it through turns.
  const vertices = [{ x: points[0], y: points[1], distance: 0 }];
  for (let i = 2; i < points.length; i += 2) {
    const x = points[i];
    const y = points[i + 1];
    const prev = vertices[vertices.length - 1];
    const distance = Math.hypot(x - prev.x, y - prev.y);
    if (distance > 0) vertices.push({ x, y, distance: prev.distance + distance });
  }
  if (vertices.length < 2) return [];

  const last = vertices[vertices.length - 1];
  const bands = [];
  let next = 1;
  let start = vertices[0];
  for (let i = 0; i < bandCount; i++) {
    const progress = (i + 1) / bandCount;
    const distance = last.distance * progress;
    const coords = [start.x, start.y];
    while (vertices[next].distance < distance) {
      coords.push(vertices[next].x, vertices[next].y);
      next++;
    }
    const to = vertices[next];
    const from = vertices[next - 1];
    const fraction = (distance - from.distance) / (to.distance - from.distance);
    const end = fraction === 1 ? to : {
      x: from.x + (to.x - from.x) * fraction,
      y: from.y + (to.y - from.y) * fraction,
    };
    coords.push(end.x, end.y);
    const opacity = trailOpacity(progress, remainingOpacity);
    if (opacity > 0) bands.push({ points: coords.join(" "), opacity });
    if (fraction === 1 && next < vertices.length - 1) next++;
    start = end;
  }
  return bands;
}
