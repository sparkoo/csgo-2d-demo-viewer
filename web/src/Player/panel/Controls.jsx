import "./Controls.css"
import { Component } from "react";
import { MSG_PLAY_CHANGE, MSG_PLAY_ROUND_INCREMENT, MSG_PLAY_SPEED, MSG_PLAY_TOGGLE } from "../constants";
import ReplayAudio, { soundMessageTypes } from "../ReplayAudio";

const playbackSpeeds = [1, 2, 4, 0.5];

class Controls extends Component {
  constructor(props) {
    super(props);
    this.state = {
      playing: false,
      playingSpeed: 1,
      soundEnabled: false,
    }
    this.messageBus = props.messageBus
    this.audio = new ReplayAudio();
  }

  componentDidMount() {
    this.unsubscribe = this.messageBus.listen([MSG_PLAY_CHANGE, ...soundMessageTypes], (msg) => {
      this.audio.handleMessage(msg);
      if (msg.msgtype === MSG_PLAY_CHANGE) this.setState({ playing: msg.playing });
    });
  }

  componentWillUnmount() {
    this.unsubscribe();
    this.audio.dispose();
  }

  async toggleSound() {
    const soundEnabled = await this.audio.setEnabled(!this.audio.requestedEnabled);
    this.setState({ soundEnabled });
  }

  togglePlay() {
    this.messageBus.emit({
      msgtype: MSG_PLAY_TOGGLE,
    })
  }

  playRoundIncrement(inc) {
    this.messageBus.emit({
      msgtype: MSG_PLAY_ROUND_INCREMENT,
      increment: inc,
    })
  }

  playSpeed(speed) {
    this.setState({
      playingSpeed: speed
    })
    this.messageBus.emit({
      msgtype: MSG_PLAY_SPEED,
      speed: speed,
    })
  }

  render() {
    const playButton = this.state.playing ? String.fromCodePoint(0xe034) : String.fromCodePoint(0xe037)
    const playAction = this.state.playing ? "Pause" : "Play";
    const { playingSpeed } = this.state;
    const speedIndex = playbackSpeeds.indexOf(playingSpeed);
    const nextSpeed = playbackSpeeds[(speedIndex + 1) % playbackSpeeds.length];
    const previousSpeed = playbackSpeeds[(speedIndex + playbackSpeeds.length - 1) % playbackSpeeds.length];
    const speedLabel = `${playingSpeed}x`;

    return (
      <div className="controls-container">
        <div className="controls-wrapper">
          <button className="control-button material-icons"
            onClick={_ => this.playRoundIncrement(-1)}>&#xe045;
          </button>
          <button className="control-button play-button material-icons"
            aria-label={playAction} aria-keyshortcuts="Space" title={`${playAction} (Space)`}
            onClick={_ => this.togglePlay()}>{playButton}
          </button>
          <button
            type="button"
            className={`control-button speed-button${playingSpeed === 1 ? "" : " active"}`}
            aria-label={`Playback speed: ${speedLabel}. Change to ${nextSpeed}x`}
            title={`Click: ${nextSpeed}x · Right-click: ${previousSpeed}x`}
            onClick={() => this.playSpeed(nextSpeed)}
            onContextMenu={(event) => {
              event.preventDefault();
              this.playSpeed(previousSpeed);
            }}>
            {speedLabel}
          </button>
          <button className="control-button material-icons"
            onClick={_ => this.playRoundIncrement(1)}>&#xe044;
          </button>
          <button
            type="button"
            className={`control-button sound-button material-icons ${this.state.soundEnabled ? "active" : ""}`}
            disabled={!this.audio.available}
            aria-label="8-bit sound effects"
            aria-pressed={this.state.soundEnabled}
            title={this.state.soundEnabled ? "Mute sound effects" : "Enable 8-bit sound effects"}
            onClick={() => this.toggleSound()}
          >
            {this.state.soundEnabled ? "volume_up" : "volume_off"}
          </button>
        </div>
      </div>
    )
  }
}

export default Controls
