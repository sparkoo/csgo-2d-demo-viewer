package parser

import (
	"slices"
	"time"

	"csgo-2d-demo-player/pkg/message"

	dem "github.com/markus-wa/demoinfocs-golang/v6/pkg/demoinfocs"
	"github.com/markus-wa/demoinfocs-golang/v6/pkg/demoinfocs/common"
	"github.com/markus-wa/demoinfocs-golang/v6/pkg/demoinfocs/events"
	"google.golang.org/protobuf/proto"
)

const (
	// Used only when the round is sent before the effect's expiry is recorded.
	defaultSmokeLifetime = 22 * time.Second
	defaultFireLifetime  = 7 * time.Second

	smokeFadeDuration = 650 * time.Millisecond
)

type grenadeEffectTimers map[common.UniqueID]*timedGrenadeEffect

type timedGrenadeEffect struct {
	team      string
	start     time.Duration
	lifetime  time.Duration
	ended     bool
	end       time.Duration
	lastSmoke *message.Grenade
	samples   []grenadeTimerSample
}

type grenadeTimerSample struct {
	at     time.Duration
	marker *message.GrenadeEffectTimer
}

func (timers grenadeEffectTimers) start(id common.UniqueID, side string, now, lifetime time.Duration) *timedGrenadeEffect {
	effect := timers[id]
	if effect == nil {
		effect = &timedGrenadeEffect{team: side, start: now, lifetime: lifetime}
		timers[id] = effect
	} else if effect.team == "" {
		effect.team = side
	}
	return effect
}

func (timers grenadeEffectTimers) finish(id common.UniqueID, now time.Duration) {
	if effect := timers[id]; effect != nil && !effect.ended {
		effect.ended = true
		effect.end = now
		if now > effect.start {
			effect.lifetime = now - effect.start
		}
	}
}

func (effect *timedGrenadeEffect) sample(id int32, x, y, z float64, now time.Duration) *message.GrenadeEffectTimer {
	if effect.ended || effect.team == "" {
		return nil
	}
	marker := &message.GrenadeEffectTimer{Id: id, X: float32(x), Y: float32(y), Z: float32(z), Team: effect.team}
	effect.samples = append(effect.samples, grenadeTimerSample{at: now, marker: marker})
	return marker
}

func (timers grenadeEffectTimers) appendSmokeFades(nades []*message.Grenade, markers []*message.GrenadeEffectTimer, now time.Duration) ([]*message.Grenade, []*message.GrenadeEffectTimer) {
	for _, effect := range timers {
		elapsed := now - effect.end
		if !effect.ended || effect.lastSmoke == nil || elapsed < 0 || elapsed >= smokeFadeDuration {
			continue
		}
		id := effect.lastSmoke.Id
		if slices.ContainsFunc(nades, func(nade *message.Grenade) bool { return nade.Id == id }) {
			continue // the entity ID was reused by another grenade
		}
		progress := float32(elapsed) / float32(smokeFadeDuration)
		smoke := proto.CloneOf(effect.lastSmoke)
		smoke.SmokeMask = nil // The active snapshot already defined this mask.
		smoke.SmokeCellSize = 0
		smoke.FadeProgress = progress
		nades = append(nades, smoke)
		if effect.team != "" && !slices.ContainsFunc(markers, func(marker *message.GrenadeEffectTimer) bool { return marker.Id == id }) {
			markers = append(markers, &message.GrenadeEffectTimer{
				Id: id, Team: effect.team, X: float32(smoke.X), Y: float32(smoke.Y), Z: float32(smoke.Z), FadeProgress: progress,
			})
		}
	}
	return nades, markers
}

// Resolve the samples before sending the round, once recorded end times are known.
func (timers grenadeEffectTimers) resolve() {
	for _, effect := range timers {
		for _, sample := range effect.samples {
			elapsed := float64(sample.at-effect.start) / float64(effect.lifetime)
			sample.marker.Remaining = float32(min(1, max(0, 1-elapsed)))
		}
	}
}

func timerTeam(p *common.Player) string {
	if p != nil && (p.Team == common.TeamTerrorists || p.Team == common.TeamCounterTerrorists) {
		return team(p.Team)
	}
	return ""
}

func projectileTeam(g *common.GrenadeProjectile) string {
	if g == nil {
		return ""
	}
	if side := timerTeam(g.Thrower); side != "" {
		return side
	}
	return timerTeam(g.Owner)
}

func (timers grenadeEffectTimers) registerEvents(parser *dem.Parser) {
	parser.RegisterEventHandler(func(e events.SmokeStart) {
		if e.Projectile == nil {
			return
		}
		side := timerTeam(e.Thrower)
		if side == "" {
			side = projectileTeam(e.Projectile)
		}
		timers.start(e.Projectile.UniqueID(), side, parser.CurrentTime(), defaultSmokeLifetime)
	})
	parser.RegisterEventHandler(func(e events.SmokeExpired) {
		if e.Projectile != nil {
			timers.finish(e.Projectile.UniqueID(), parser.CurrentTime())
		}
	})
	parser.RegisterEventHandler(func(e events.GrenadeProjectileDestroy) {
		// Some demos report only the removal of the smoke projectile.
		timers.finish(e.Projectile.UniqueID(), parser.CurrentTime())
	})
	parser.RegisterEventHandler(func(e events.InfernoStart) {
		side := projectileTeam(e.Projectile)
		if side == "" {
			side = timerTeam(e.Inferno.Thrower())
		}
		timers.start(e.Inferno.UniqueID(), side, parser.CurrentTime(), defaultFireLifetime)
	})
	parser.RegisterEventHandler(func(e events.InfernoFireOut) {
		// The entity can outlive the flames, so don't time its eventual removal.
		timers.finish(e.Inferno.UniqueID(), parser.CurrentTime())
	})
}
