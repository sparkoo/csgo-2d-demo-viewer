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
    if (nade.kind === "smoke" && nade.action === "explode" && nade.smokeFootprint?.path && nade.smokeFootprint.size > 0) {
      return <SmokeFootprint nade={nade} />;
    }
    const className = `mapNade ${nade.kind} ${nade.action}`
    const style = {
      left: `${nade.x}%`,
      top: `${nade.y}%`,
    }
    if (nade.fadeprogress) style["--smoke-opacity"] = 1 - nade.fadeprogress;
    return (
        <div className={className} style={style}>
        </div>
    );
  }
}

export default MapNade
