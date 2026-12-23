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
import { radarLayer, updateDepartingPlayers } from "./radarLayer.js";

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

// Leave less vertical padding around wide radar images without changing their coordinates.
const floorOverviewHeights = { de_nuke: 0.6, de_vertigo: 0.78 };

class Map2d extends Component {
  constructor(props) {
    super(props);
    this.state = {
      mapName: "empty",
      lowerFloorMaxZ: undefined,
      annotationLayer: "",
      players: [],
      departingPlayers: [],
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
    props.messageBus.listen([MSG_PLAY_ROUND_UPDATE], () => this.setState(({ players, lowerFloorMaxZ }) => ({
      players: Number.isFinite(lowerFloorMaxZ) ? [] : players,
      departingPlayers: [],
      grenadeTracers: [],
      grenadeTimers: [],
      nades: [],
      fireFootprints: [],
    })));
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

  tickUpdate({ tickstate }) {
    if (tickstate.playersList) {
      this.setState(({ players, departingPlayers, lowerFloorMaxZ }) => ({
        players: tickstate.playersList,
        departingPlayers: updateDepartingPlayers(players, tickstate.playersList, departingPlayers, lowerFloorMaxZ),
        nades: tickstate.nadesList,
        grenadeTracers: tickstate.tracersList ?? [],
        grenadeTimers: tickstate.effecttimersList ?? [],
        fireFootprints: tickstate.firefootprintsList ?? [],
        bomb: tickstate.bomb,
      }));
    }
  }

  removeDepartedPlayer = (player) => {
    this.setState(({ departingPlayers }) => ({ departingPlayers: departingPlayers.filter((p) => p !== player) }));
  };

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
        this.setMapName(message.init.mapname, message.init.lowerFloorMaxZ);
        break;
      default:
        console.log("unknown message [Map2d.js]", message);
    }
  }

  setMapName(name, lowerFloorMaxZ) {
    this.endGesture();
    this.setState({
      mapName: name,
      lowerFloorMaxZ: mapOverviews[`${name}_lower`] ? lowerFloorMaxZ : undefined,
      players: [],
      departingPlayers: [],
      annotationLayer: "",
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

  handleKeyDown = (event) => {
    if (event.key === "Control") {
      this.setState({ markerActive: true });
    } else if (event.key === "Escape") {
      this.endGesture();
      this.clearAnnotations();
    } else if (!event.ctrlKey && !event.metaKey && event.key.toLowerCase() === "w") {
      this.resetZoom();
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

  clearAnnotations(layer = this.state.annotationLayer) {
    this.setState(({ annotations }) => ({
      annotations: { ...annotations, [layer]: [] },
    }));
  }

  handlePointerDown = (event, layer) => {
    if (!event.isPrimary || event.button !== 0 || this.gesture) return;
    const { pointerId, clientX, clientY, ctrlKey, currentTarget } = event;
    this.setState({ annotationLayer: layer });
    this.gesture = {
      pointerId,
      layer,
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
      this.setState(({ annotations }) => {
        const { layer } = gesture;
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
      this.clearAnnotations(gesture.layer);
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

  renderFloor(layer, tracers) {
    const { lowerFloorMaxZ } = this.state;
    const onFloor = (item) => radarLayer(item.z, lowerFloorMaxZ) === layer;
    const mapImage = mapOverviews[`${this.state.mapName}${layer}`] || emptyMap;
    const strokes = this.state.annotations[layer];
    const departing = this.state.departingPlayers.filter(onFloor);
    const players = this.state.players.filter(onFloor).concat(departing);
    // Keep departing markers in DOM order so their opacity transitions aren't interrupted.
    if (departing.length) players.sort((a, b) => a.playerid - b.playerid);

    const style = {
      "--map-image": `url(${mapImage})`,
      transform: `scale(${this.state.zoom}) translate(${this.state.panX}px, ${this.state.panY}px)`,
      transformOrigin: "center",
      transition: this.state.isDragging ? "none" : undefined,
      cursor: this.state.markerActive ? "crosshair" : this.state.isDragging ? "grabbing" : "grab",
    };
    const shots = this.state.shots.map((s, i) => {
      if (!s || !onFloor(s)) {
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
    const nadeExplosions = this.state.nadeExplosions.map((n, i) => {
      if (n?.id && onFloor(n)) {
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
      <div
        className="map-container"
        id={layer ? "map-lower" : "map"}
        style={style}
        onPointerDown={(event) => this.handlePointerDown(event, layer)}
        onPointerMove={this.handlePointerMove}
        onPointerUp={this.handlePointerUp}
        onPointerCancel={this.handlePointerCancel}
        onLostPointerCapture={this.handlePointerCancel}
      >
        <FireFootprints footprints={this.state.fireFootprints.filter(onFloor)} />
        {tracers.length > 0 && (
          <svg className="grenade-tracers" viewBox="0 0 100 100" aria-hidden="true">
            {tracers.map(({ trace, bands, dots, startLayer }, i) => (
              <g key={i} className={`nade-team-${trace.team}`}>
                {bands.filter((band) => (band.layer ?? "") === layer).map((band, j) => (
                  <polyline
                    key={j}
                    points={band.points}
                    opacity={band.opacity}
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
                {startLayer === layer && (
                  <circle cx={trace.pointsList[0]} cy={trace.pointsList[1]} r="0.33" opacity={trailOpacity(0, trace.opacity)} />
                )}
                {dots.filter((dot) => (dot.layer ?? "") === layer).map((dot, j) => (
                  <path
                    key={`impact-${j}`}
                    className="grenade-impact-dot"
                    d={`M${dot.x} ${dot.y}h0`}
                    opacity={dot.opacity}
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
              </g>
            ))}
          </svg>
        )}
        {players.map((p) => (
          <MapPlayer key={p.playerid} player={p} onFadeOut={departing.includes(p) ? this.removeDepartedPlayer : undefined} />
        ))}
        {this.state.nades.filter(onFloor).map((n) => <MapNade key={n.id} nade={n} />)}
        {shots}
        {nadeExplosions}
        {this.state.grenadeTimers
          .filter(onFloor)
          .map((timer) => <MapGrenadeTimer key={timer.id} timer={timer} />)}
        {this.state.bomb && onFloor(this.state.bomb) && <MapBomb bomb={this.state.bomb} />}
        {strokes.length > 0 && (
          <svg className="map-annotations" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {strokes.map((path, i) => <path key={i} d={path} vectorEffect="non-scaling-stroke" />)}
          </svg>
        )}
      </div>
    );
  }

  render() {
    const { annotations, annotationLayer, lowerFloorMaxZ } = this.state;
    const layered = Number.isFinite(lowerFloorMaxZ);
    const tracers = this.state.grenadeTracers.flatMap((trace) => {
      const { pointsList, impactsList, elevationsList, opacity } = trace;
      const bands = trailBands(pointsList, opacity, elevationsList, lowerFloorMaxZ);
      if (!bands.length) return [];
      return [{
        trace,
        bands,
        dots: trailImpactDots(pointsList, impactsList, opacity, elevationsList, lowerFloorMaxZ),
        startLayer: radarLayer(elevationsList?.[0], lowerFloorMaxZ),
      }];
    });
    return (
      <div className="map-wrapper" onWheel={this.handleWheel}>
        {layered ? (
          <div className="map-floor-stack" style={{ "--floor-overview-height": floorOverviewHeights[this.state.mapName] }}>
            {["", "_lower"].map((layer) => (
              <div className="map-floor" key={layer}>
                {this.renderFloor(layer, tracers)}
              </div>
            ))}
          </div>
        ) : this.renderFloor("", tracers)}
        <div className="map-annotation-hint">
          {annotations[annotationLayer].length ? "Click map or Esc to clear" : "Ctrl + drag to draw"}
        </div>
        <KillFeed messageBus={this.props.messageBus} />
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
