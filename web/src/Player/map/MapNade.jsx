import "./MapNade.css"
import {Component} from "react";
import SmokeFootprint from "./SmokeFootprint";

class MapNade extends Component {
  componentDidMount() {
    if (this.props.hide) {
      setTimeout(function () {
        this.props.removeCallback(this.props.index)
      }.bind(this), 300)
    }
  }

  render() {
    const { nade } = this.props;
    if (nade.kind === "smoke" && nade.action === "explode") {
      return nade.smokeFootprint?.path ? <SmokeFootprint nade={nade} /> : null;
    }
    const className = `mapNade ${nade.kind} ${nade.action}`
    const style = {
      left: `${nade.x}%`,
      top: `${nade.y}%`,
    }
    return (
        <div className={className} style={style}>
        </div>
    );
  }
}

export default MapNade
