import { useId } from "react";

export default function FireFootprints({ footprints }) {
  const edgeId = useId();
  if (!footprints.length) return null;

  return (
    <svg className="map-fire-footprints" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <filter id={edgeId} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation={footprints[0].radius * .24} />
          <feComponentTransfer>
            <feFuncA type="table" tableValues="0 .12 .48 .86 1" />
          </feComponentTransfer>
        </filter>
      </defs>
      {footprints.map(({ id, radius, coverage: { patches, bridges, fill } }) => (
        <g className="fire-coverage" key={id} filter={`url(#${edgeId})`}>
          {fill && <path className="fire-fill" d={fill} />}
          {bridges && <path className="fire-bridges" d={bridges} stroke-width={radius * 2} />}
          {patches.map(({ cx, cy }, i) => <circle key={i} cx={cx} cy={cy} r={radius} />)}
        </g>
      ))}
    </svg>
  );
}
