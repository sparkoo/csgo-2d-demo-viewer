export function mapPoint(bounds, { clientX, clientY }) {
  const x = ((clientX - bounds.left) / bounds.width) * 100;
  const y = ((clientY - bounds.top) / bounds.height) * 100;
  return `${x.toFixed(3)},${y.toFixed(3)}`;
}

export function hasDragged(start, current) {
  return Math.hypot(current.clientX - start.clientX, current.clientY - start.clientY) >= 4;
}
