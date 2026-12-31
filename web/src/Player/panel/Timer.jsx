import { Component } from "react";
import {
  CLOCK_PHASE_BOMB,
  CLOCK_PHASE_ROUND,
  MSG_PLAY,
  MSG_PLAY_ROUND_PROGRESS,
  MSG_PLAY_ROUND_UPDATE,
  MSG_PROGRESS_MOVE,
  MSG_TIME_UPDATE,
} from "../constants";
import "./Timer.css";

export default class Timer extends Component {
  constructor(props) {
    super(props);
    this.state = { clock: undefined, progress: 0, bombPlantProgress: undefined, roundTimeAtPlant: undefined, deathMarkers: [] };
    this.messageBus = props.messageBus;
    this.messageBus.listen([MSG_TIME_UPDATE], ({ roundtime }) => this.setState({ clock: roundtime }));
    this.messageBus.listen([MSG_PLAY_ROUND_PROGRESS], ({ progress }) => this.setState({ progress }));
    this.messageBus.listen([MSG_PLAY_ROUND_UPDATE], ({ clock, bombPlantProgress, roundTimeAtPlant, deathMarkers = [] }) => {
      this.setState({ clock, bombPlantProgress, roundTimeAtPlant, deathMarkers, progress: 0 });
    });
  }

  moveProgress(e) {
    const bar = e.currentTarget.getBoundingClientRect();
    if (!bar.width) return;
    const progress = Math.max(0, Math.min(1, (e.clientX - bar.left) / bar.width));
    this.setState({ progress });
    this.messageBus.emit({ msgtype: MSG_PROGRESS_MOVE, progress });
  }

  render() {
    const { clock, progress, bombPlantProgress, roundTimeAtPlant, deathMarkers } = this.state;
    const bomb = clock?.phase === CLOCK_PHASE_BOMB;
    const text = clock?.roundtime || "—";
    const clockLabel = bomb ? "Bomb clock" : clock?.phase === CLOCK_PHASE_ROUND ? "Round clock" : "Elapsed round time";
    return (
      <div className="timer-container" title={clockLabel}
        style={{ "--plant-position": `${(bombPlantProgress ?? 1) * 100}%`, "--playhead": `${progress * 100}%` }}
        onMouseDown={(e) => { if (e.button === 0) this.moveProgress(e); }}
        onMouseMove={(e) => { if (e.buttons === 1) this.moveProgress(e); }}
        onMouseUp={(e) => { if (e.button === 0) this.messageBus.emit({ msgtype: MSG_PLAY }); }}
        onMouseLeave={(e) => { if (e.buttons === 1) this.messageBus.emit({ msgtype: MSG_PLAY }); }}>
        <div className="timer-track" aria-hidden="true" />
        <div className="timer-progress" aria-hidden="true" />
        {bombPlantProgress !== undefined && <div className="timer-plant-divider" aria-hidden="true" />}
        <div className="timer-death-markers" aria-hidden="true">
          {deathMarkers.map(({ progress, team }, i) => (
            <span key={i} className={`timer-death-marker timer-death-marker--${team}`}
              style={{ "--death-position": `${progress * 100}%` }} />
          ))}
        </div>
        {bomb && roundTimeAtPlant && (
          <div className="timer-text timer-text--frozen"><span>{roundTimeAtPlant}</span></div>
        )}
        <div className={`timer-text${bomb ? " timer-text--bomb" : ""}`}>
          <span className={bomb && text.includes(" - ") ? "timer-text-with-status" : undefined}>{text}</span>
        </div>
      </div>
    );
  }
}
