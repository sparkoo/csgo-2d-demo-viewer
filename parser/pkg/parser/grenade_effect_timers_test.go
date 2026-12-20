package parser

import (
	"testing"
	"time"

	"csgo-2d-demo-player/pkg/message"

	"github.com/markus-wa/demoinfocs-golang/v6/pkg/demoinfocs/common"
)

func TestGrenadeEffectTimerUsesRecordedLifetime(t *testing.T) {
	timers := make(grenadeEffectTimers)
	start := 10 * time.Second
	effect := timers.start(1, "T", start, defaultFireLifetime)
	first := effect.sample(42, 10, 20, -640, start)
	middle := effect.sample(42, 10, 20, -640, start+time.Second)
	timers.finish(1, start+2*time.Second)  // extinguished by smoke
	timers.finish(1, start+20*time.Second) // delayed entity removal shouldn't extend it
	timers.resolve()

	if first.Remaining != 1 || middle.Remaining != 0.5 || middle.Team != "T" || middle.Id != 42 || middle.X != 10 || middle.Y != 20 || middle.Z != -640 {
		t.Fatalf("unexpected timer snapshots: first %v, middle %v", first, middle)
	}
	if got := effect.sample(42, 10, 20, -640, start+3*time.Second); got != nil {
		t.Fatalf("expired effect still had a timer: %v", got)
	}
}

func TestSmokeAndEmptyTimerFadeTogetherAfterExpiry(t *testing.T) {
	timers := make(grenadeEffectTimers)
	effect := timers.start(1, "CT", 0, defaultSmokeLifetime)
	effect.lastSmoke = &message.Grenade{Id: 42, X: 10, Y: 20, Z: -640, Kind: "smoke", Action: "explode"}
	expiry := 20 * time.Second
	timers.finish(1, expiry)

	nades, rings := timers.appendSmokeFades(nil, nil, expiry+smokeFadeDuration/2)
	if len(nades) != 1 || len(rings) != 1 {
		t.Fatalf("expected a fading smoke and ring, got %v and %v", nades, rings)
	}
	if nades[0].FadeProgress != 0.5 || rings[0].FadeProgress != 0.5 || rings[0].Remaining != 0 || rings[0].Team != "CT" || rings[0].Z != float32(nades[0].Z) {
		t.Fatalf("unexpected fade snapshot: %v and %v", nades[0], rings[0])
	}
	if effect.lastSmoke.FadeProgress != 0 || nades[0].Id != effect.lastSmoke.Id || nades[0].X != effect.lastSmoke.X {
		t.Fatal("fade should retain the smoke's last position without modifying earlier snapshots")
	}
	if nades, rings := timers.appendSmokeFades(nil, nil, expiry+smokeFadeDuration); len(nades) != 0 || len(rings) != 0 {
		t.Fatalf("expired fade still rendered: %v and %v", nades, rings)
	}
	next := &message.Grenade{Id: 42, Kind: "flash"}
	if nades, rings := timers.appendSmokeFades([]*message.Grenade{next}, nil, expiry); len(nades) != 1 || len(rings) != 0 {
		t.Fatalf("rendered a fade on a reused grenade ID: %v and %v", nades, rings)
	}

	timers.start(2, "T", expiry, defaultFireLifetime)
	fireOut := expiry + defaultFireLifetime
	timers.finish(2, fireOut)
	if nades, rings := timers.appendSmokeFades(nil, nil, fireOut); len(nades) != 0 || len(rings) != 0 {
		t.Fatal("fire should not fade after expiry")
	}
}

func TestGrenadeEffectTimerUsesFallbackForIncompleteEffects(t *testing.T) {
	timers := make(grenadeEffectTimers)
	start := 20 * time.Second
	effect := timers.start(1, "CT", start, defaultSmokeLifetime)
	later := timers.start(1, "T", start+time.Second, defaultSmokeLifetime)
	if later != effect || later.team != "CT" || later.start != start {
		t.Fatal("sample changed the original team or start time")
	}
	middle := effect.sample(42, 10, 20, 0, start+defaultSmokeLifetime/2)
	late := effect.sample(42, 10, 20, 0, start+2*defaultSmokeLifetime)
	timers.resolve()
	if middle.Remaining != 0.5 || late.Remaining != 0 {
		t.Fatalf("unexpected fallback countdown: %v, %v", middle, late)
	}
}

func TestGrenadeEffectTimerHandlesUnknownThrower(t *testing.T) {
	g := common.NewGrenadeProjectile(1)
	g.Thrower = &common.Player{Team: common.TeamSpectators}
	g.Owner = &common.Player{Team: common.TeamCounterTerrorists}
	if side := projectileTeam(g); side != "CT" {
		t.Fatalf("expected the owner's team, got %q", side)
	}
	g.Thrower.Team = common.TeamTerrorists
	if side := projectileTeam(g); side != "T" {
		t.Fatalf("expected the thrower's team to take precedence, got %q", side)
	}
	timers := make(grenadeEffectTimers)
	effect := timers.start(1, "", 0, defaultSmokeLifetime)
	if got := effect.sample(42, 10, 20, 0, 0); got != nil {
		t.Fatalf("unknown side received a timer: %v", got)
	}
	if linked := timers.start(1, "CT", time.Second, defaultSmokeLifetime); linked.start != 0 || linked.team != "CT" {
		t.Fatalf("late owner resolution changed the activation time: %v", linked)
	}
}
