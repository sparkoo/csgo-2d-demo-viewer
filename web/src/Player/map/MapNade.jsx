import "./MapNade.css"
import {Component} from "react";

class MapNade extends Component {
  componentDidMount() {
    if (this.props.hide) {
      setTimeout(function () {
        this.props.removeCallback(this.props.index)
      }.bind(this), 300)
    }
  }

  render() {
    const className = `mapNade ${this.props.nade.kind} ${this.props.nade.action}`
    const style = {
      left: `${this.props.nade.x}%`,
      top: `${this.props.nade.y}%`,
      "--smoke-opacity": 1 - (this.props.nade.fadeprogress ?? 0),
    }
    return (
        <div className={className} style={style}>
        </div>
    );
  }
}

export default MapNade
