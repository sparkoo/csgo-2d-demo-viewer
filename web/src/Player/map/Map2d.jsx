import { Component } from "react";
import { MSG_GRENADE_STATE_UPDATE, MSG_PLAY_CHANGE, MSG_PLAY_ROUND_UPDATE } from "../constants";
import FireFootprints from "./FireFootprints";
import { trailBands, trailImpactDots, trailOpacity } from "./grenadeTrail";
import KillFeed from "./KillFeed";
import "./Map.css";
import MapBomb from "./MapBomb";
import MapNade from "./MapNade";
import MapGrenadeTimer from "./MapGrenadeTimer";
import MapPlayer from "./MapPlayer";
import MapShot from "./MapShot";
import { hasDragged, mapPoint } from "./mapPointer.js";

// Import map overviews
import deAncient from "../../assets/overviews/de_ancient.png";
import deAncientNight from "../../assets/overviews/de_ancient_night.png";
import deAnubis from "../../assets/overviews/de_anubis.png";
import deCache from "../../assets/overviews/de_cache.png";
import deDust2 from "../../assets/overviews/de_dust2.png";
import deInferno from "../../assets/overviews/de_inferno.png";
import deMirage from "../../assets/overviews/de_mirage.png";
import deNuke from "../../assets/overviews/de_nuke.png";
import deNukeLower from "../../assets/overviews/de_nuke_lower.png";
import deOverpass from "../../assets/overviews/de_overpass.png";
import deTrain from "../../assets/overviews/de_train.png";
import deTrainLower from "../../assets/overviews/de_train_lower.png";
import deVertigo from "../../assets/overviews/de_vertigo.png";
import deVertigoLower from "../../assets/overviews/de_vertigo_lower.png";
import emptyMap from "../../assets/overviews/empty.png";

// Map overview lookup
const mapOverviews = {
  de_ancient: deAncient,
  de_ancient_night: deAncientNight,
  de_anubis: deAnubis,
  de_cache: deCache,
  de_dust2: deDust2,
  de_inferno: deInferno,
  de_mirage: deMirage,
  de_nuke: deNuke,
  de_nuke_lower: deNukeLower,
  de_overpass: deOverpass,
  de_train: deTrain,
  de_train_lower: deTrainLower,
  de_vertigo: deVertigo,
  de_vertigo_lower: deVertigoLower,
  empty: emptyMap,
};

class Map2d extends Component {
  constructor(props) {
    super(props);
    this.state = {
      mapName: "empty",
      layer: "",
      hasLower: false,
      players: [],
      shots: [],
      nades: [],
      fireFootprints: [],
      nadeExplosions: [],
      grenadeTimers: [],
      grenadeTracers: [],
      bomb: { x: -100, y: -100 },
      zoom: 1,
      panX: 0,
      panY: 0,
      isDragging: false,
      markerActive: false,
      annotations: { "": [], _lower: [] },
    };

    props.messageBus.listen([4], this.onMessage.bind(this));
    props.messageBus.listen([1], this.tickUpdate.bind(this));
    props.messageBus.listen([MSG_GRENADE_STATE_UPDATE], ({ tickstate }) => {
      this.setState({ nades: tickstate.nadesList, grenadeTracers: tickstate.tracersList });
    });
    props.messageBus.listen([9], this.handleShot.bind(this));
    props.messageBus.listen(
      [MSG_PLAY_CHANGE],
      function () {
        this.setState({
          shots: [],
          nadeExplosions: [],
        });
      }.bind(this),
    );
    props.messageBus.listen([14], this.handleNadeExplosion.bind(this));
    props.messageBus.listen([MSG_PLAY_ROUND_UPDATE], () => this.setState({ grenadeTracers: [], grenadeTimers: [], nades: [], fireFootprints: [] }));
  }

  componentDidMount() {
    document.addEventListener("keydown", this.handleKeyDown);
    document.addEventListener("keyup", this.handleKeyUp);
    window.addEventListener("blur", this.handleBlur);
  }

  componentWillUnmount() {
    document.removeEventListener("keydown", this.handleKeyDown);
    document.removeEventListener("keyup", this.handleKeyUp);
    window.removeEventListener("blur", this.handleBlur);
  }

  tickUpdate(message) {
    if (message.tickstate.playersList) {
      this.setState({
        players: message.tickstate.playersList,
        nades: message.tickstate.nadesList,
        grenadeTracers: message.tickstate.tracersList ?? [],
        grenadeTimers: message.tickstate.effecttimersList ?? [],
        fireFootprints: message.tickstate.firefootprintsList ?? [],
        bomb: message.tickstate.bomb,
      });
    }
  }

  handleShot(msg) {
    this.setState({
      shots: [...this.state.shots, msg.shot],
    });
  }

  handleNadeExplosion(msg) {
    if (msg.grenadeevent.action !== "explode") return;
    this.setState({
      nadeExplosions: [...this.state.nadeExplosions, msg.grenadeevent],
    });
  }

  onMessage(message) {
    switch (message.msgtype) {
      case 4:
        console.log(message.init.mapname);
        this.setMapName(message.init.mapname);
        break;
      default:
        console.log("unknown message [Map2d.js]", message);
    }
  }

  setMapName(name) {
    const hasLower =
      name === "de_nuke" || name === "de_train" || name === "de_vertigo";
    this.endGesture();
    this.setState({
      mapName: name,
      layer: "",
      hasLower: hasLower,
      annotations: { "": [], _lower: [] },
    });
  }

  removeNade(index) {
    const newState = this.state.nadeExplosions;
    newState[index] = null;
    this.setState({
      nadeExplosions: newState,
    });
  }

  removeShot(index) {
    const newState = this.state.shots;
    newState[index] = null;
    this.setState({
      shots: newState,
    });
  }

  toggleLayer() {
    if (this.state.hasLower) {
      this.endGesture();
      this.setState({
        layer: this.state.layer === "_lower" ? "" : "_lower",
      });
    }
  }

  handleKeyDown = (event) => {
    if (event.key === "Control") {
      this.setState({ markerActive: true });
    } else if (event.key === "Escape") {
      this.endGesture();
      this.clearAnnotations();
    } else if (!event.ctrlKey && !event.metaKey) {
      if (event.key.toLowerCase() === "q") this.toggleLayer();
      else if (event.key.toLowerCase() === "w") this.resetZoom();
    }
  };

  handleKeyUp = (event) => {
    if (event.key !== "Control" || event.ctrlKey) return;
    if (this.gesture?.drawing) this.endGesture();
    this.setState({ markerActive: false });
  };

  handleBlur = () => {
    this.endGesture();
    this.setState({ markerActive: false });
  };

  clearAnnotations() {
    this.setState(({ annotations, layer }) => ({
      annotations: { ...annotations, [layer]: [] },
    }));
  }

  handlePointerDown = (event) => {
    if (!event.isPrimary || event.button !== 0 || this.gesture) return;
    const { pointerId, clientX, clientY, ctrlKey, currentTarget } = event;
    const { layer } = this.state;
    this.gesture = {
      pointerId,
      drawing: ctrlKey,
      dragged: false,
      start: { clientX, clientY },
      last: { clientX, clientY },
    };
    currentTarget.setPointerCapture(pointerId);

    if (ctrlKey) {
      event.preventDefault();
      const point = mapPoint(currentTarget.getBoundingClientRect(), event);
      this.gesture.lastPoint = point;
      this.setState(({ annotations }) => ({
        annotations: { ...annotations, [layer]: [...annotations[layer], `M${point} L${point}`] },
      }));
    }
  };

  handlePointerMove = (event) => {
    if (event.ctrlKey !== this.state.markerActive) {
      this.setState({ markerActive: event.ctrlKey });
    }
    const gesture = this.gesture;
    if (!gesture || gesture.pointerId !== event.pointerId) return;

    if (gesture.drawing) {
      if (!event.ctrlKey) {
        this.endGesture();
        return;
      }
      const point = mapPoint(event.currentTarget.getBoundingClientRect(), event);
      if (point === gesture.lastPoint) return;
      gesture.lastPoint = point;
      this.setState(({ layer, annotations }) => {
        const strokes = annotations[layer];
        const updated = [...strokes.slice(0, -1), `${strokes.at(-1)} L${point}`];
        return { annotations: { ...annotations, [layer]: updated } };
      });
      return;
    }

    gesture.dragged ||= hasDragged(gesture.start, event);
    if (!gesture.dragged || this.state.zoom <= 1) return;
    const { clientX, clientY } = event;
    const deltaX = clientX - gesture.last.clientX;
    const deltaY = clientY - gesture.last.clientY;
    gesture.last = { clientX, clientY };
    this.setState(({ panX, panY, zoom }) => ({
      isDragging: true,
      panX: panX + deltaX / zoom,
      panY: panY + deltaY / zoom,
    }));
  };

  handlePointerUp = (event) => {
    const gesture = this.gesture;
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    if (gesture.drawing) {
      this.handlePointerMove(event);
    } else if (!event.ctrlKey && !gesture.dragged && !hasDragged(gesture.start, event)) {
      this.clearAnnotations();
    }
    this.endGesture();
  };

  handlePointerCancel = (event) => {
    if (this.gesture?.pointerId === event.pointerId) this.endGesture();
  };

  endGesture() {
    this.gesture = null;
    this.setState({ isDragging: false });
  }

  handleWheel = (e) => {
    e.preventDefault();
    if (this.gesture?.drawing) return;
    const zoomFactor = e.deltaY > 0 ? 0.9 : 1.1;
    const zoom = Math.min(Math.max(this.state.zoom * zoomFactor, 1), 2.5);
    if (zoom === 1) this.resetZoom();
    else this.setState({ zoom });
  };

  resetZoom() {
    this.endGesture();
    this.setState({ zoom: 1, panX: 0, panY: 0 });
  }

  render() {
    const mapKey = `${this.state.mapName}${this.state.layer}`;
    const mapImage = mapOverviews[mapKey] || emptyMap;
    const strokes = this.state.annotations[this.state.layer];

    const style = {
      backgroundImage: `url(${mapImage})`,
      transform: `scale(${this.state.zoom}) translate(${this.state.panX}px, ${this.state.panY}px)`,
      transformOrigin: "center",
      transition: this.state.isDragging ? "none" : undefined,
      cursor: this.state.markerActive ? "crosshair" : this.state.isDragging ? "grabbing" : "grab",
    };
    const playerComponents = [];
    if (this.state.players && this.state.players.length > 0) {
      this.state.players.forEach((p) => {
        playerComponents.push(<MapPlayer key={p.playerid} player={p} />);
      });
    }
    const shots = this.state.shots.map((s, i) => {
      if (s === null) {
        return null;
      }
      return (
        <MapShot
          key={i}
          shot={s}
          removeCallback={this.removeShot.bind(this)}
          index={i}
        />
      );
    });
    const nadeComponents = [];
    if (this.state.nades && this.state.nades.length > 0) {
      this.state.nades.forEach((n) => {
        nadeComponents.push(<MapNade key={n.id} nade={n} />);
      });
    }
    const nadeExplosions = this.state.nadeExplosions.map((n, i) => {
      if (n != null && n.id) {
        return (
          <MapNade
            key={n.id}
            nade={n}
            hide={true}
            removeCallback={this.removeNade.bind(this)}
            index={i}
          />
        );
      }
      return null;
    });
    return (
      <div className="map-wrapper">
        <div
          className="map-container"
          id="map"
          style={style}
          onPointerDown={this.handlePointerDown}
          onPointerMove={this.handlePointerMove}
          onPointerUp={this.handlePointerUp}
          onPointerCancel={this.handlePointerCancel}
          onLostPointerCapture={this.handlePointerCancel}
          onWheel={this.handleWheel}
        >
          <FireFootprints footprints={this.state.fireFootprints} />
          {this.state.grenadeTracers.length > 0 && (
            <svg className="grenade-tracers" viewBox="0 0 100 100" aria-hidden="true">
              {this.state.grenadeTracers.map((trace, i) => {
                const points = trace.pointsList;
                const bands = trailBands(points, trace.opacity);
                if (!bands.length) return null;
                return (
                  <g key={i} className={`nade-team-${trace.team}`}>
                    {bands.map((band, j) => (
                      <polyline
                        key={j}
                        points={band.points}
                        opacity={band.opacity}
                        vectorEffect="non-scaling-stroke"
                      />
                    ))}
                    <circle cx={points[0]} cy={points[1]} r="0.33" opacity={trailOpacity(0, trace.opacity)} />
                    {trailImpactDots(points, trace.impactsList, trace.opacity).map((dot, j) => (
                      <path
                        key={`impact-${j}`}
                        className="grenade-impact-dot"
                        d={`M${dot.x} ${dot.y}h0`}
                        opacity={dot.opacity}
                        vectorEffect="non-scaling-stroke"
                      />
                    ))}
                  </g>
                );
              })}
            </svg>
          )}
          {playerComponents}
          {nadeComponents}
          {shots}
          {nadeExplosions}
          {this.state.grenadeTimers.map((timer) => <MapGrenadeTimer key={timer.id} timer={timer} />)}
          <MapBomb bomb={this.state.bomb} />
          {strokes.length > 0 && (
            <svg className="map-annotations" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {strokes.map((path, i) => <path key={i} d={path} vectorEffect="non-scaling-stroke" />)}
            </svg>
          )}
        </div>
        <div className="map-annotation-hint">
          {strokes.length ? "Click map or Esc to clear" : "Ctrl + drag to draw"}
        </div>
        <KillFeed messageBus={this.props.messageBus} />
        {this.state.hasLower && (
          <button
            className={`map-button layer-toggle ${
              this.state.layer === "_lower" ? "lower-active" : ""
            }`}
            onClick={this.toggleLayer.bind(this)}
          >
            <div className="layer-icon">⇅</div>
            <div className="layer-hint">Q</div>
          </button>
        )}
        {this.state.zoom > 1 && (
          <button
            className="map-button zoom-reset"
            onClick={this.resetZoom.bind(this)}
          >
            <div className="zoom-icon">⌕</div>
            <div className="zoom-hint">W</div>
          </button>
        )}
      </div>
    );
  }
}

export default Map2d;
