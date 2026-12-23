package parser

import (
	"cmp"
	"slices"

	"csgo-2d-demo-player/pkg/message"

	"github.com/markus-wa/demoinfocs-golang/v6/pkg/demoinfocs/common"
)

// Demos give flame centers, not the visible or damaging radius of each patch.
const firePatchRadius = 30 // world units

func fireFootprints(infernos map[int]*common.Inferno, mapCS *MapCS) []*message.FireFootprint {
	if mapCS.Scale <= 0 {
		return nil
	}
	var footprints []*message.FireFootprint
	for id, inferno := range infernos {
		if footprint := projectFireFootprint(int32(id), inferno.Fires().List(), mapCS); footprint != nil {
			footprint.Z = float32(inferno.Entity.Position().Z)
			footprints = append(footprints, footprint)
		}
	}
	slices.SortFunc(footprints, func(a, b *message.FireFootprint) int { return cmp.Compare(a.Id, b.Id) })
	return footprints
}

func projectFireFootprint(id int32, fires []common.Fire, mapCS *MapCS) *message.FireFootprint {
	var centers []float32
	for _, fire := range fires {
		if !fire.IsBurning {
			continue
		}
		x, y := translatePosition(fire.Vector, mapCS)
		centers = append(centers, float32(x), float32(y))
	}
	if len(centers) == 0 {
		return nil
	}
	return &message.FireFootprint{
		Id:      id,
		Centers: centers,
		Radius:  float32(firePatchRadius * 100 / (mapCS.Scale * 1024)),
	}
}
