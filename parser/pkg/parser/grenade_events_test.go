package parser

import (
	"testing"

	"csgo-2d-demo-player/pkg/message"
	"github.com/golang/geo/r3"
	"github.com/markus-wa/demoinfocs-golang/v6/pkg/demoinfocs/events"
)

func TestGrenadeEffectMessages(t *testing.T) {
	base := events.GrenadeEvent{GrenadeEntityID: 25, Position: r3.Vector{X: 128, Y: -256, Z: 64}}
	mapCS := &MapCS{Scale: 1}
	for _, tc := range []struct {
		event  events.GrenadeEventIf
		kind   string
		action string
	}{
		{events.SmokeStart{GrenadeEvent: base}, "smoke", "start"},
		{events.DecoyStart{GrenadeEvent: base}, "decoy", "start"},
		{events.FlashExplode{GrenadeEvent: base}, "flash", "explode"},
		{events.HeExplode{GrenadeEvent: base}, "he", "explode"},
	} {
		msg := handleGrenadeEvent(tc.event, mapCS, &message.Message{Tick: 12})
		if msg == nil || msg.MsgType != message.Message_GrenadeEventType || msg.Tick != 12 {
			t.Fatalf("%s: unexpected message: %v", tc.kind, msg)
		}
		g := msg.GrenadeEvent
		if g == nil || g.Kind != tc.kind || g.Action != tc.action || g.Id != 25 || g.X != 12.5 || g.Y != 25 || g.Z != 64 {
			t.Fatalf("%s: unexpected grenade: %v", tc.kind, g)
		}
	}
	for _, event := range []events.GrenadeEventIf{
		events.SmokeExpired{GrenadeEvent: base}, events.DecoyExpired{GrenadeEvent: base},
	} {
		if msg := handleGrenadeEvent(event, mapCS, &message.Message{}); msg != nil {
			t.Fatalf("%T should not produce a cue: %v", event, msg)
		}
	}
}
