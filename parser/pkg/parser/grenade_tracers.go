package parser

import (
	"csgo-2d-demo-player/pkg/message"
	"time"

	"github.com/golang/geo/r3"
	"github.com/markus-wa/demoinfocs-golang/v6/pkg/demoinfocs/common"
)

const grenadeTracerFade = 950 * time.Millisecond

type grenadeFlight struct {
	points         []float32
	impacts        []uint32
	trajectorySeen int
}

type grenadeLanding struct {
	points  []float32
	impacts []uint32
	team    string
	at      time.Duration
	pathID  uint32
}

type grenadeTracers struct {
	flights map[common.UniqueID]grenadeFlight
	// Smokes and decoys can remain in the game state long after landing.
	landed           map[common.UniqueID]bool
	recent           []grenadeLanding
	nextLandedPathID uint32
}

func grenadeTeam(thrower *common.Player) string {
	if thrower != nil {
		switch thrower.Team {
		case common.TeamTerrorists:
			return "T"
		case common.TeamCounterTerrorists:
			return "CT"
		}
	}
	return ""
}

func projectileTeam(g *common.GrenadeProjectile) string {
	if side := grenadeTeam(g.Thrower); side != "" {
		return side
	}
	return grenadeTeam(g.Owner)
}

func (t *grenadeTracers) record(g *common.GrenadeProjectile, pos r3.Vector, mapCS *MapCS, retainSample bool) grenadeFlight {
	if g == nil || len(g.Trajectory) == 0 || t.landed[g.UniqueID()] || mapCS.Scale == 0 {
		return grenadeFlight{}
	}
	if t.flights == nil {
		t.flights = make(map[common.UniqueID]grenadeFlight)
	}
	id := g.UniqueID()
	flight := t.flights[id]
	for _, entry := range g.Trajectory[flight.trajectorySeen:] {
		flight.addPoint(entry.Position, mapCS)
	}
	flight.trajectorySeen = len(g.Trajectory)
	if retainSample {
		flight.addPoint(pos, mapCS)
	}
	t.flights[id] = flight
	if !retainSample {
		// Limit capacity so append can't overwrite points shared by other snapshots.
		flight.points = flight.points[:len(flight.points):len(flight.points)]
		flight.addPoint(pos, mapCS)
	}
	return flight
}

// demoinfocs dispatches the bounce before appending it to the trajectory.
func (t *grenadeTracers) impact(g *common.GrenadeProjectile, pos r3.Vector, mapCS *MapCS) {
	flight := t.record(g, pos, mapCS, true)
	if len(flight.points) == 0 {
		return
	}
	index := uint32(len(flight.points)/2 - 1)
	if n := len(flight.impacts); n == 0 || flight.impacts[n-1] != index {
		flight.impacts = append(flight.impacts, index)
		t.flights[g.UniqueID()] = flight
	}
}

func (f *grenadeFlight) addPoint(pos r3.Vector, mapCS *MapCS) {
	x, y := translatePosition(pos, mapCS)
	px, py := float32(x), float32(y)
	if n := len(f.points); n >= 2 && f.points[n-2] == px && f.points[n-1] == py {
		return
	}
	f.points = append(f.points, px, py)
}

func (t *grenadeTracers) land(g *common.GrenadeProjectile, pos r3.Vector, now time.Duration, mapCS *MapCS) {
	flight := t.record(g, pos, mapCS, true)
	if len(flight.points) == 0 {
		return
	}
	id := g.UniqueID()
	if t.landed == nil {
		t.landed = make(map[common.UniqueID]bool)
	}
	t.landed[id] = true
	delete(t.flights, id)
	if len(flight.points) >= 4 {
		t.nextLandedPathID++
		t.recent = append(t.recent, grenadeLanding{
			points:  flight.points,
			impacts: flight.impacts,
			team:    projectileTeam(g),
			at:      now,
			pathID:  t.nextLandedPathID,
		})
	}
}

func (t *grenadeTracers) inFlight(g *common.GrenadeProjectile, pos r3.Vector, side string, mapCS *MapCS, retainSample bool) *message.GrenadeTracer {
	flight := t.record(g, pos, mapCS, retainSample)
	if len(flight.points) < 4 {
		return nil
	}
	return &message.GrenadeTracer{Points: flight.points, Impacts: flight.impacts, Team: side, Opacity: 1}
}

func (t *grenadeTracers) appendRecent(tracers []*message.GrenadeTracer, now time.Duration) []*message.GrenadeTracer {
	for len(t.recent) > 0 && now-t.recent[0].at >= grenadeTracerFade {
		t.recent = t.recent[1:]
	}
	for i := range t.recent {
		landing := &t.recent[i]
		opacity := 1 - float32(now-landing.at)/float32(grenadeTracerFade)
		tracers = append(tracers, &message.GrenadeTracer{
			Points:       landing.points,
			Impacts:      landing.impacts,
			Team:         landing.team,
			Opacity:      opacity,
			LandedPathId: landing.pathID,
		})
		landing.points = nil
		landing.impacts = nil
	}
	return tracers
}
