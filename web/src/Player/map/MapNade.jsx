import "./MapNade.css"
import {Component} from "react";
import decoy from "../assets/icons/csgo/decoy.svg";
import flash from "../assets/icons/csgo/flash.svg";
import he from "../assets/icons/csgo/he.svg";
import incendiary from "../assets/icons/csgo/incendiary.svg";
import molotov from "../assets/icons/csgo/molotov.svg";
import smoke from "../assets/icons/csgo/smoke.svg";

const nadeIcons = { decoy, flash, he, incendiary, molotov, smoke };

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
    const icon = nade.action !== "explode" && (nade.team === "T" || nade.team === "CT")
      ? nadeIcons[nade.kind]
      : undefined;
    const className = `mapNade ${nade.kind} ${nade.action} nade-team-${nade.team}${icon ? " tinted" : ""}`;
    const style = {
      left: `${nade.x}%`,
      top: `${nade.y}%`,
      ...(icon && { "--nade-icon": `url("${icon}")` }),
    };
    return (
        <div className={className} style={style}>
        </div>
    );
  }
}

export default MapNade
