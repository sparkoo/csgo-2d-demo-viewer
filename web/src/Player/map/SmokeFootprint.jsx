import { useId } from "react";
import { smokeGridWidth } from "./smokeMask.js";

const filterInset = 5;
const filterSize = smokeGridWidth + 2 * filterInset;

export default function SmokeFootprint({ nade }) {
  const filterId = useId();
  const cutoutMaskId = `${filterId}-cutouts`;
  const cutoutGradientId = `${filterId}-cutout-edge`;
  const { path, size } = nade.smokeFootprint;
  const cutouts = nade.smokecutoutsList ?? [];
  return (
    <svg className="smokeFootprint" viewBox={`0 0 ${smokeGridWidth} ${smokeGridWidth}`}
      style={{ left: `${nade.x}%`, top: `${nade.y}%`, width: `${size}%`, "--smoke-opacity": 1 - (nade.fadeprogress ?? 0) }}
      aria-hidden="true">
      <defs>
        <filter id={filterId} filterUnits="userSpaceOnUse" x={-filterInset} y={-filterInset}
          width={filterSize} height={filterSize}>
          <feTurbulence type="fractalNoise" baseFrequency="0.24" numOctaves="2"
            seed={(nade.id ?? 0) % 127 + 1} result="edgeNoise" />
          <feDisplacementMap in="SourceGraphic" in2="edgeNoise" scale="2.4"
            xChannelSelector="R" yChannelSelector="G" />
          <feGaussianBlur stdDeviation="1.3" />
          <feComponentTransfer>
            <feFuncA type="table" tableValues="0 0.04 0.16 0.36 0.60 0.82 0.96 1 1" />
          </feComponentTransfer>
        </filter>
        {cutouts.length > 0 && (
          <>
            <radialGradient id={cutoutGradientId}>
              <stop offset="75%" stop-color="black" />
              <stop offset="100%" stop-color="black" stop-opacity="0" />
            </radialGradient>
            <mask id={cutoutMaskId} maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse"
              x={-filterInset} y={-filterInset} width={filterSize} height={filterSize}>
              <rect x={-filterInset} y={-filterInset} width={filterSize} height={filterSize} fill="white" />
              {cutouts.map(({ x, y, radius }, i) => (
                <circle key={i} cx={x} cy={y} r={radius} fill={`url(#${cutoutGradientId})`} />
              ))}
            </mask>
          </>
        )}
      </defs>
      <g mask={cutouts.length ? `url(#${cutoutMaskId})` : undefined}>
        <path d={path} filter={`url(#${filterId})`} />
      </g>
    </svg>
  );
}
