package parser

import (
	"slices"
	"testing"
	"time"

	"github.com/golang/geo/r3"
	"github.com/markus-wa/demoinfocs-golang/v6/pkg/demoinfocs/common"
)

func TestGrenadeTracerFollowsThrowAndFadesAtLanding(t *testing.T) {
	mapCS := &MapCS{Scale: 1}
	projectile := common.NewGrenadeProjectile(1)
	projectile.Thrower = &common.Player{Team: common.TeamCounterTerrorists}
	projectile.Trajectory = []common.TrajectoryEntry{
		{Position: r3.Vector{X: 128, Y: -256}}, // release
	}
	var state grenadeTracers
	side := projectileTeam(projectile)
	early := state.inFlight(projectile, r3.Vector{X: 256, Y: -384}, side, mapCS, true)

	// The demo recorded a wall bounce between the two playback snapshots.
	bounce := r3.Vector{X: 384, Y: -512}
	state.impact(projectile, bounce, mapCS)
	projectile.Trajectory = append(projectile.Trajectory, common.TrajectoryEntry{Position: bounce})
	flying := state.inFlight(projectile, r3.Vector{X: 512, Y: -384}, side, mapCS, true)
	wantFlying := []float32{12.5, 25, 25, 37.5, 37.5, 50, 50, 37.5}
	if flying == nil || !slices.Equal(flying.Points, wantFlying) || flying.Team != "CT" || flying.Opacity != 1 {
		t.Fatalf("unexpected in-flight path: %v", flying)
	}
	if len(early.GetImpacts()) != 0 || !slices.Equal(flying.Impacts, []uint32{2}) {
		t.Fatalf("only the recorded collision should be marked, got %v", flying.Impacts)
	}
	// A stationary sample should not add a duplicate path point.
	if got := state.inFlight(projectile, r3.Vector{X: 512, Y: -384}, side, mapCS, true); !slices.Equal(got.Points, wantFlying) {
		t.Fatalf("unexpected path after stationary sample: %v", got)
	}

	landingTime := time.Second
	state.land(projectile, r3.Vector{X: 768, Y: -640}, landingTime, mapCS)
	// The later expiry/destruction of a smoke or decoy shouldn't restart the fade.
	state.land(projectile, r3.Vector{X: 896, Y: -896}, landingTime+100*time.Millisecond, mapCS)
	landed := state.appendRecent(nil, landingTime+grenadeTracerFade/2)
	if len(landed) != 1 || !slices.Equal(landed[0].Points, append(wantFlying, 75, 62.5)) || landed[0].Opacity != 0.5 || landed[0].LandedPathId == 0 {
		t.Fatalf("unexpected landed path: %v", landed)
	}
	if !slices.Equal(landed[0].Impacts, flying.Impacts) {
		t.Fatalf("landing lost its impact points: %v", landed[0].Impacts)
	}
	fading := state.appendRecent(nil, landingTime+3*grenadeTracerFade/4)
	if len(fading) != 1 || len(fading[0].Points) != 0 || len(fading[0].Impacts) != 0 || fading[0].LandedPathId != landed[0].LandedPathId || fading[0].Opacity < 0.249 || fading[0].Opacity > 0.251 {
		t.Fatalf("expected a fade update without repeated path data: %v", fading)
	}
	if early == nil || !slices.Equal(early.Points, wantFlying[:4]) || !slices.Equal(flying.Points, wantFlying) {
		t.Fatal("later points changed an earlier snapshot")
	}
	if got := state.appendRecent(nil, landingTime+grenadeTracerFade); len(got) != 0 {
		t.Fatalf("trace persisted after fading: %v", got)
	}
	if got := state.inFlight(projectile, r3.Vector{}, "CT", mapCS, true); got != nil {
		t.Fatalf("landed projectile got a new trace: %v", got)
	}
}

func TestGrenadeTracerUpdatesTipBetweenRetainedSamples(t *testing.T) {
	mapCS := &MapCS{Scale: 1}
	projectile := common.NewGrenadeProjectile(1)
	projectile.Trajectory = []common.TrajectoryEntry{{Position: r3.Vector{X: 128, Y: -256}}}
	var state grenadeTracers
	// The bounce must be visible even on a frame that doesn't retain its tip.
	projectile.Trajectory = append(projectile.Trajectory, common.TrajectoryEntry{Position: r3.Vector{X: 256, Y: -384}})
	first := state.inFlight(projectile, r3.Vector{X: 384, Y: -384}, "CT", mapCS, false)
	second := state.inFlight(projectile, r3.Vector{X: 512, Y: -384}, "CT", mapCS, false)
	full := state.inFlight(projectile, r3.Vector{X: 768, Y: -384}, "CT", mapCS, true)
	for _, tc := range []struct {
		got  []float32
		tipX float32
	}{
		{first.GetPoints(), 37.5},
		{second.GetPoints(), 50},
		{full.GetPoints(), 75},
	} {
		if want := []float32{12.5, 25, 25, 37.5, tc.tipX, 37.5}; !slices.Equal(tc.got, want) {
			t.Fatalf("path = %v, want %v", tc.got, want)
		}
	}
}

func TestGrenadeTracerRetainsElevationThroughLanding(t *testing.T) {
	mapCS := &MapDeNuke
	projectile := common.NewGrenadeProjectile(1)
	release := r3.Vector{X: 50, Y: 100, Z: -400}
	drop := r3.Vector{X: 50, Y: 100, Z: -640}
	landing := r3.Vector{X: 100, Y: 200, Z: -640}
	projectile.Trajectory = []common.TrajectoryEntry{{Position: release}}
	var state grenadeTracers
	first := state.inFlight(projectile, drop, "CT", mapCS, false)
	state.impact(projectile, drop, mapCS)
	state.land(projectile, landing, time.Second, mapCS)
	landed := state.appendRecent(nil, time.Second)
	if !slices.Equal(first.GetElevations(), []float32{-400, -640}) || !slices.Equal(landed[0].Elevations, []float32{-400, -640, -640}) {
		t.Fatalf("missing flight elevations: first %v, landed %v", first, landed)
	}
	if fade := state.appendRecent(nil, time.Second+time.Millisecond); len(fade[0].Elevations) != 0 {
		t.Fatal("fade update repeated the path elevations")
	}
}

func TestGrenadeTracerMissingThrowData(t *testing.T) {
	projectile := common.NewGrenadeProjectile(2)
	if side := projectileTeam(projectile); side != "" {
		t.Fatalf("unexpected team for unknown thrower: %q", side)
	}
	projectile.Owner = &common.Player{Team: common.TeamTerrorists}
	if side := projectileTeam(projectile); side != "T" {
		t.Fatalf("unexpected owner team: %q", side)
	}
	var state grenadeTracers
	if got := state.inFlight(projectile, r3.Vector{}, "T", &MapCS{Scale: 1}, true); got != nil {
		t.Fatalf("created a trace without a throw position: %v", got)
	}
}
