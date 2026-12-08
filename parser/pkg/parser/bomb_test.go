package parser

import (
	"testing"
	"time"
)

func TestBombCountdownWarnsOnlyInFinalSeconds(t *testing.T) {
	// Simulate a demo with a custom fuse timer rather than the 40-second default.
	deadline := 35 * time.Second
	b := bombHandler{countdown: bombCountdown{deadline: deadline}}
	for remaining := 11 * time.Second; remaining >= 0; remaining -= 250 * time.Millisecond {
		var wantBeep bool
		switch {
		case remaining > 5*time.Second && remaining <= 10*time.Second:
			wantBeep = remaining%time.Second == 0
		case remaining > 0 && remaining <= 5*time.Second:
			wantBeep = remaining%(500*time.Millisecond) == 0
		}
		now := deadline - remaining
		if got := b.countdown.beepDue(now); got != wantBeep {
			t.Fatalf("beep with %v remaining = %v, want %v", remaining, got, wantBeep)
		}
		if b.countdown.beepDue(now) {
			t.Fatalf("duplicate beep with %v remaining", remaining)
		}
	}
	b.countdown = bombCountdown{deadline: deadline}
	b.stopCountdown()
	if b.countdown.beepDue(deadline - time.Second) {
		t.Fatal("beep after defuse or round end")
	}
}

func TestBombCountdownDoesNotReplayMissedBeeps(t *testing.T) {
	deadline := 40 * time.Second
	c := bombCountdown{deadline: deadline}
	now := deadline - 2*time.Second
	if !c.beepDue(now) || c.beepDue(now) {
		t.Fatal("after a gap, emit one beep rather than all missed beeps")
	}
}
