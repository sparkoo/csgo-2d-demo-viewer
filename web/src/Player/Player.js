import {
  MSG_GRENADE_STATE_UPDATE,
  MSG_INIT_ROUNDS,
  MSG_PLAY,
  MSG_PLAY_CHANGE,
  MSG_TEAMSTATE_UPDATE,
  MSG_PLAY_ROUND_INCREMENT,
  MSG_PLAY_ROUND_PROGRESS,
  MSG_PLAY_ROUND_UPDATE,
  MSG_PLAY_SPEED,
  MSG_PLAY_TOGGLE,
  MSG_PROGRESS_MOVE,
  MSG_TIME_UPDATE,
} from "./constants.js";

const defaultInterval = 16;

class Player {
  constructor(playerBus, loaderBus) {
    this.rounds = [];

    this.loading = true;

    this.playing = false;
    this.currentTickI = 0;
    this.playingRoundI = 0;

    this.player = {};
    this.interval = defaultInterval;

    this.messageBus = playerBus;

    loaderBus.listen(
      [4, 5, 6],
      function (msg) {
        switch (msg.msgtype) {
          case 4:
            this.messageBus.emit(msg);
            break;
          case 5:
            this.loadingDone();
            break;
          case 6:
            this.handleAddRound(msg.round);
            break;
          default:
            console.log("unknown message", msg);
        }
      }.bind(this)
    );

    this.messageBus.listen(
      [
        MSG_PLAY,
        MSG_PLAY_TOGGLE,
        MSG_PLAY_ROUND_INCREMENT,
        MSG_PLAY_SPEED,
        MSG_PROGRESS_MOVE,
      ],
      function (msg) {
        switch (msg.msgtype) {
          case MSG_PLAY:
            if (msg.round) {
              this.playRound(msg.round);
            } else {
              this.play();
            }
            break;
          case MSG_PLAY_TOGGLE:
            if (this.playing) {
              this.stop();
            } else {
              this.play();
            }
            break;
          case MSG_PLAY_ROUND_INCREMENT:
            this.playRound(this.playingRoundI + msg.increment + 1);
            break;
          case MSG_PLAY_SPEED:
            this.interval = defaultInterval / msg.speed;
            this.play();
            break;
          case MSG_PROGRESS_MOVE:
            this.seek(msg.progress);
            break;
          default:
            console.log("unknown message [Player.js]", msg);
        }
      }.bind(this)
    );
  }

  seek(progress) {
    const ticks = this.rounds[this.playingRoundI]?.ticksList;
    if (!ticks?.length || !Number.isFinite(progress)) return;
    this.stop();

    this.currentTickI = Math.max(0, Math.min(ticks.length - 1, Math.round(ticks.length * progress)));
    const tickMessages = ticks[this.currentTickI];
    if (!tickMessages.some((msg) => msg.msgtype === MSG_TIME_UPDATE)) {
      for (let i = this.currentTickI - 1; i >= 0; i--) {
        const clock = ticks[i].findLast((msg) => msg.msgtype === MSG_TIME_UPDATE);
        if (!clock) continue;
        this.messageBus.emit(clock);
        break;
      }
    }
    if (!tickMessages.some((msg) => msg.msgtype === 1)) {
      const hasGrenadeUpdate = tickMessages.some((msg) => msg.msgtype === MSG_GRENADE_STATE_UPDATE);
      let snapshot;
      let grenadeSnapshot;
      for (let i = this.currentTickI - 1; i >= 0 && !snapshot; i--) {
        snapshot = ticks[i].find((msg) => msg.msgtype === 1);
        if (!snapshot && !grenadeSnapshot && !hasGrenadeUpdate) {
          grenadeSnapshot = ticks[i].find((msg) => msg.msgtype === MSG_GRENADE_STATE_UPDATE);
        }
      }
      if (snapshot) this.messageBus.emit(snapshot);
      if (grenadeSnapshot) this.messageBus.emit(grenadeSnapshot);
    }
    this.playTick(tickMessages);
    this.emitRoundProgress(ticks.length);
  }

  handleAddRound(roundMsg) {
    this.rounds.push(roundMsg);
    this.messageBus.emit({
      msgtype: MSG_INIT_ROUNDS,
      rounds: this.rounds,
    });
    if (this.rounds.length === 1) {
      this.playRound(1);
    }
  }

  loadingDone() {
    this.loading = false;
  }

  switchPlaying(playing, finished = false) {
    this.playing = playing;
    this.messageBus.emit({
      msgtype: MSG_PLAY_CHANGE,
      playing: playing,
      finished,
    });
  }

  stop({ finished = false } = {}) {
    this.switchPlaying(false, finished);
    clearInterval(this.player);
  }

  play() {
    this.switchPlaying(true);
    let round = this.rounds[this.playingRoundI];
    clearInterval(this.player);
    this.player = setInterval(
      function () {
        if (this.currentTickI >= round.ticksList.length) {
          if (this.playingRoundI + 1 >= this.rounds.length) {
            this.stop({ finished: true });
          } else {
            this.playRound(this.playingRoundI + 2);
          }
          return;
        }
        if (!this.playing) {
          clearInterval(this.player);
          return;
        }
        this.playTick(round.ticksList[this.currentTickI]);
        this.emitRoundProgress(round.ticksList.length);

        this.currentTickI++;
      }.bind(this),
      this.interval
    );
  }

  playTick(tickMessages) {
    tickMessages.forEach((msg) => this.messageBus.emit(msg));
  }

  emitRoundProgress(tickCount) {
    this.messageBus.emit({
      msgtype: MSG_PLAY_ROUND_PROGRESS,
      progress: this.currentTickI / tickCount,
    });
  }

  playRound(round) {
    let roundI = round - 1;
    if (roundI < 0) {
      roundI = 0;
    } else if (roundI >= this.rounds.length) {
      roundI = this.rounds.length - 1;
    }
    round = roundI + 1;

    this.stop();
    this.playingRoundI = roundI;
    this.currentTickI = 0;
    this.play();
    const { ticksList, bombPlantProgress, bombExplosionProgress, roundtimeatplant } = this.rounds[this.playingRoundI];
    this.messageBus.emit({
      msgtype: MSG_PLAY_ROUND_UPDATE,
      round,
      bombPlantProgress,
      bombExplosionProgress,
      roundTimeAtPlant: roundtimeatplant,
      clock: ticksList[0]?.findLast((msg) => msg.msgtype === MSG_TIME_UPDATE)?.roundtime,
    });
    this.emitPlayRoundEvent();
  }

  emitPlayRoundEvent() {
    this.messageBus.emit({
      msgtype: MSG_TEAMSTATE_UPDATE,
      teamstate: this.rounds[this.playingRoundI].teamstate,
    });
  }
}

export default Player;
