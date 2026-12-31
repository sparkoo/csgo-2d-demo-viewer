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
    this.state = {
      clock: undefined,
      progress: 0,
      bombPlantProgress: undefined,
      bombExplosionProgress: undefined,
      roundTimeAtPlant: undefined,
    };
    this.messageBus = props.messageBus;
    this.messageBus.listen([MSG_TIME_UPDATE], ({ roundtime }) => this.setState({ clock: roundtime }));
    this.messageBus.listen([MSG_PLAY_ROUND_PROGRESS], ({ progress }) => this.setState({ progress }));
    this.messageBus.listen([MSG_PLAY_ROUND_UPDATE], ({ clock, bombPlantProgress, bombExplosionProgress, roundTimeAtPlant }) => {
      this.setState({ clock, bombPlantProgress, bombExplosionProgress, roundTimeAtPlant, progress: 0 });
    });
  }

  moveProgress(e) {
    const bar = e.currentTarget.getBoundingClientRect();
    if (!bar.width) return;
    const progress = Math.max(0, Math.min(1, (e.clientX - bar.left) / bar.width));
    this.messageBus.emit({ msgtype: MSG_PROGRESS_MOVE, progress });
  }

  render() {
    const { clock, progress, bombPlantProgress, bombExplosionProgress, roundTimeAtPlant } = this.state;
    const afterExplosion = bombExplosionProgress !== undefined && progress >= bombExplosionProgress;
    const bomb = clock?.phase === CLOCK_PHASE_BOMB;
    const text = clock?.roundtime || "—";
    const clockLabel = afterExplosion ? "After bomb explosion" : bomb ? "Bomb clock" :
      clock?.phase === CLOCK_PHASE_ROUND ? "Round clock" : "Elapsed round time";
    return (
      <div className="timer-container" title={clockLabel}
        style={{
          "--plant-position": `${(bombPlantProgress ?? 1) * 100}%`,
          "--explosion-position": `${(bombExplosionProgress ?? 1) * 100}%`,
          "--playhead": `${progress * 100}%`,
        }}
        onMouseDown={(e) => { if (e.button === 0) this.moveProgress(e); }}
        onMouseMove={(e) => { if (e.buttons === 1) this.moveProgress(e); }}
        onMouseUp={(e) => { if (e.button === 0) this.messageBus.emit({ msgtype: MSG_PLAY }); }}
        onMouseLeave={(e) => { if (e.buttons === 1) this.messageBus.emit({ msgtype: MSG_PLAY }); }}>
        <div className="timer-track" aria-hidden="true" />
        <div className="timer-progress" aria-hidden="true" />
        {bombPlantProgress !== undefined && <div className="timer-plant-divider" aria-hidden="true" />}
        {bombExplosionProgress !== undefined && <div className="timer-explosion-divider" aria-hidden="true" />}
        {!afterExplosion && <>
          {bomb && roundTimeAtPlant && (
            <div className="timer-text timer-text--frozen"><span>{roundTimeAtPlant}</span></div>
          )}
          <div className={`timer-text${bomb ? " timer-text--bomb" : ""}`}>
            <span className={bomb && text.includes(" - ") ? "timer-text-with-status" : undefined}>{text}</span>
          </div>
        </>}
      </div>
    );
  }
}
