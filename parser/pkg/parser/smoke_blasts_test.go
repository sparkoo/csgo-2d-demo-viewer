package parser

import (
	"encoding/binary"
	"testing"
	"time"

	"github.com/golang/geo/r3"
)

func TestSmokeBlastCutoutUsesDetonationPositionAndElevation(t *testing.T) {
	var mask [smokeMaskBytes]byte
	binary.LittleEndian.PutUint32(mask[14*4:], 1<<19)
	origin := r3.Vector{X: 500, Y: 600, Z: 128}
	at := 3 * time.Second
	blast := smokeBlast{position: origin.Add(r3.Vector{X: 36, Y: 24, Z: 120}), at: at}
	cutout := blast.cutout(origin, at, &mask)
	// A 144-unit blast sliced 120 units above the origin spans sqrt(44) cells.
	if cutout == nil || cutout.X != 19 || cutout.Y != 14 || cutout.Radius < 6.63 || cutout.Radius > 6.64 {
		t.Fatalf("unexpected projected cutout: %v", cutout)
	}
	for _, tc := range []struct {
		name  string
		point r3.Vector
		now   time.Duration
	}{
		{"non-overlapping footprint", r3.Vector{X: -150, Y: -100}, at},
		{"outside vertical reach", r3.Vector{Z: 200}, at},
		{"before detonation", r3.Vector{}, at - time.Millisecond},
	} {
		t.Run(tc.name, func(t *testing.T) {
			b := smokeBlast{position: origin.Add(tc.point), at: at}
			if got := b.cutout(origin, tc.now, &mask); got != nil {
				t.Fatalf("unexpected clearing: %v", got)
			}
		})
	}
}

func TestSmokeBlastRefillsWithoutChangingTheRecordedFootprint(t *testing.T) {
	origin := r3.Vector{}
	at := 3 * time.Second
	state := smokeProjectileState{blasts: []smokeBlast{
		{position: origin, at: at},
		{position: r3.Vector{X: 12}, at: at + time.Second},
	}}
	binary.LittleEndian.PutUint32(state.mask[16*4:], 1<<16|1<<17)
	originalMask := state.mask
	start := state.cutouts(origin, at)
	if len(start) != 1 || start[0].Radius != 12 {
		t.Fatalf("expected full clearing from just the first blast, got %v", start)
	}
	refill := state.cutouts(origin, at+time.Second)
	if len(refill) != 2 || refill[0].Radius >= start[0].Radius || refill[1].Radius != 12 {
		t.Fatalf("expected the first opening to refill while the second is at full size, got %v", refill)
	}
	if afterFirst := state.cutouts(origin, at+2*time.Second); len(afterFirst) != 1 || afterFirst[0].X != 17 {
		t.Fatalf("expected only the second blast to remain, got %v", afterFirst)
	}
	if afterBoth := state.cutouts(origin, at+3*time.Second); len(afterBoth) != 0 || len(state.blasts) != 0 {
		t.Fatalf("expected the smoke to fully refill, got %v", afterBoth)
	}
	if state.mask != originalMask {
		t.Fatal("blast changed the original recording")
	}
}
