import "./MapPlayer.css";

export default function MapPlayer({ player }) {
  const position = {
    left: `${player.x}%`,
    top: `${player.y}%`,
    background: player.alive
      ? `linear-gradient(0deg, var(--${player.team}Color) ${player.hp}%, transparent 0%)`
      : undefined,
  };
  const markerState = player.alive ? (player.flashed ? "flashed" : "") : "player--dead";

  return (
    <div className={`player ${player.team} ${markerState}`} style={position}>
      <div className="playerArrowContainer">
        {player.alive ? (
          <div className={`playerArrow ${player.team}`}
            style={{ transform: `rotate(${player.rotation}deg) translateY(-50%)` }} />
        ) : (
          <svg className="playerDeathMarker" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M 3 3 L 13 13 M 13 3 L 3 13" />
          </svg>
        )}
      </div>
      <div className="playerNameTag">{player.name}</div>
      {player.alive && <div className={`playerMapWeapon ${player.weapon}`} />}
    </div>
  );
}
