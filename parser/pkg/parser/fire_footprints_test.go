package parser

import (
	"slices"
	"testing"

	"github.com/golang/geo/r2"
	"github.com/golang/geo/r3"
	"github.com/markus-wa/demoinfocs-golang/v6/pkg/demoinfocs/common"
)

func TestFireFootprintUsesAllActiveCentersAndMapScale(t *testing.T) {
	mapCS := MapCS{PZero: r2.Point{X: -200, Y: 1000}, Scale: 2}
	fires := []common.Fire{
		{Vector: r3.Vector{X: 312, Y: 488}, IsBurning: true},
		{Vector: r3.Vector{X: 1336, Y: 488}, IsBurning: true},
		{Vector: r3.Vector{X: 1336, Y: -536}, IsBurning: true},
		{Vector: r3.Vector{X: 1080, Y: 232}, IsBurning: true},
		{Vector: r3.Vector{X: -200, Y: 1000}, IsBurning: false},
	}
	footprint := projectFireFootprint(17, fires, &mapCS)
	if footprint == nil || footprint.Id != 17 || !slices.Equal(footprint.Centers, []float32{25, 25, 75, 25, 75, 75, 62.5, 37.5}) {
		t.Fatalf("expected all burning centers, including the one inside the other centers, got %v", footprint)
	}
	if want := float32(firePatchRadius * 100 / 2048.0); footprint.Radius != want {
		t.Fatalf("radius = %v, want %v", footprint.Radius, want)
	}
}

func TestFireFootprintChangesAsPatchesIgniteAndExtinguish(t *testing.T) {
	mapCS := MapCS{Scale: 1}
	fires := []common.Fire{
		{Vector: r3.Vector{X: 256, Y: -256}, IsBurning: true},
		{Vector: r3.Vector{X: 512, Y: -512}},
	}
	initial := projectFireFootprint(1, fires, &mapCS)
	fires[1].IsBurning = true
	spread := projectFireFootprint(1, fires, &mapCS)
	fires[0].IsBurning = false
	partial := projectFireFootprint(1, fires, &mapCS)
	fires[1].IsBurning = false

	if !slices.Equal(initial.GetCenters(), []float32{25, 25}) ||
		!slices.Equal(spread.GetCenters(), []float32{25, 25, 50, 50}) ||
		!slices.Equal(partial.GetCenters(), []float32{50, 50}) {
		t.Fatalf("unexpected active centers: initial %v, spread %v, partial %v", initial, spread, partial)
	}
	if out := projectFireFootprint(1, fires, &mapCS); out != nil {
		t.Fatalf("an extinguished inferno should not render: %v", out)
	}
}
