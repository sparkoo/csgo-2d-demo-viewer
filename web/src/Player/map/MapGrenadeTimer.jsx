export default function MapGrenadeTimer({ timer }) {
  return (
    <svg
      className={`map-grenade-timer ${timer.team}`}
      viewBox="0 0 24 24"
      style={{ left: `${timer.x}%`, top: `${timer.y}%`, opacity: 1 - (timer.fadeprogress ?? 0) }}
      aria-hidden="true"
    >
      <circle className="map-grenade-timer-track" cx="12" cy="12" r="8.5" />
      {timer.remaining > 0 && (
        <circle
          className="map-grenade-timer-progress"
          cx="12"
          cy="12"
          r="8.5"
          pathLength="1"
          strokeDasharray={timer.remaining < 1 ? `${timer.remaining} 1` : undefined}
          transform="rotate(-90 12 12)"
        />
      )}
    </svg>
  );
}
