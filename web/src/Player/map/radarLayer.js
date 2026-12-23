export function radarLayer(z, lowerFloorMaxZ) {
  return Number.isFinite(lowerFloorMaxZ) && z < lowerFloorMaxZ ? "_lower" : "";
}

export function updateDepartingPlayers(previous, current, departing, lowerFloorMaxZ) {
  if (!Number.isFinite(lowerFloorMaxZ)) return [];

  const layers = new Map(current.map((player) => [player.playerid, radarLayer(player.z, lowerFloorMaxZ)]));
  const onOtherFloor = (player) => {
    const layer = layers.get(player.playerid);
    return layer !== undefined && layer !== radarLayer(player.z, lowerFloorMaxZ);
  };

  return [...departing.filter(onOtherFloor), ...previous.filter(onOtherFloor)];
}
