package parser

import (
	"csgo-2d-demo-player/pkg/message"
	"testing"
	"time"
)

func TestReplayClockCountsDownConfiguredRoundAndBombTimes(t *testing.T) {
	clock := replayClock{roundStart: 10 * time.Second, roundLimit: 94 * time.Second}
	bomb := bombTiming{plantedAt: 90 * time.Second, fuse: 27 * time.Second}
	check := func(now time.Duration, phase message.RoundTime_Phase, text string) {
		t.Helper()
		if got := clock.update(now, bomb, 500).GetRoundTime(); got.GetRoundTime() != text || got.GetPhase() != phase {
			t.Fatalf("at %v got %v, want %s %q", now, got, phase, text)
		}
	}
	check(10*time.Second, message.RoundTime_RoundCountdown, "1:34")
	if clock.update(10*time.Second+500*time.Millisecond, bomb, 501) != nil {
		t.Fatal("clock changed before a whole second elapsed")
	}
	check(88*time.Second, message.RoundTime_RoundCountdown, "0:16")
	if got := clock.roundReading(bomb.plantedAt).text(); got != "0:14" {
		t.Fatalf("round clock at the exact plant = %q, want 0:14 rather than the last sample", got)
	}
	clock.bombState = message.Bomb_Planted
	check(90*time.Second, message.RoundTime_BombCountdown, "0:27")
	check(107*time.Second, message.RoundTime_BombCountdown, "0:10")
	check(119*time.Second, message.RoundTime_BombCountdown, "0:00.0")
	clock.bombState = message.Bomb_Explode
	check(119*time.Second, message.RoundTime_BombCountdown, "Detonated")
	clock = replayClock{roundStart: 120 * time.Second, roundLimit: 80 * time.Second}
	check(120*time.Second, message.RoundTime_RoundCountdown, "1:20")
}

func TestReplayCountdownShowsTenthsBelowTenSeconds(t *testing.T) {
	duration := 20 * time.Second
	for _, phase := range []message.RoundTime_Phase{message.RoundTime_RoundCountdown, message.RoundTime_BombCountdown} {
		t.Run(phase.String(), func(t *testing.T) {
			clock := replayClock{roundLimit: duration}
			bomb := bombTiming{fuse: duration}
			if phase == message.RoundTime_BombCountdown {
				clock.bombState = message.Bomb_Planted
			}
			for _, tc := range []struct {
				remaining time.Duration
				want      string
			}{
				{10500 * time.Millisecond, "0:11"},
				{10 * time.Second, "0:10"},
				{9990 * time.Millisecond, ""}, // Still rounds to 0:10; no duplicate update.
				{9900 * time.Millisecond, "0:09.9"},
				{9890 * time.Millisecond, ""},
				{6620 * time.Millisecond, "0:06.7"},
				{10 * time.Millisecond, "0:00.1"},
				{0, "0:00.0"},
			} {
				got := clock.update(duration-tc.remaining, bomb, 0).GetRoundTime().GetRoundTime()
				if got != tc.want {
					t.Fatalf("remaining %v: got %q, want %q", tc.remaining, got, tc.want)
				}
			}
		})
	}
}

func TestReplayClockKeepsTheRemainingFuseAtDefuse(t *testing.T) {
	bomb := bombTiming{plantedAt: 20 * time.Second, fuse: 27 * time.Second}
	clock := replayClock{bombState: message.Bomb_Defused, bombEndedAt: 46 * time.Second}
	clock.stop(46*time.Second + 100*time.Millisecond)
	got := clock.update(clock.bombEndedAt, bomb, 500).GetRoundTime()
	if got.GetPhase() != message.RoundTime_BombCountdown || got.GetRoundTime() != "0:01.0 - Defused" {
		t.Fatalf("at defuse got %v, want remaining fuse at the recorded defuse time", got)
	}
	if clock.update(50*time.Second, bomb, 501) != nil {
		t.Fatal("defused countdown should not change as playback continues")
	}
}

func TestReplayClockUnknownTimersAndRoundEnd(t *testing.T) {
	clock := replayClock{roundStart: 10 * time.Second}
	if got := clock.update(17*time.Second, bombTiming{}, 0).GetRoundTime(); got.GetPhase() != message.RoundTime_Elapsed || got.GetRoundTime() != "0:07" {
		t.Fatalf("missing round limit: got %v, want elapsed time", got)
	}
	clock.bombState = message.Bomb_Planted
	if got := clock.update(20*time.Second, bombTiming{}, 0).GetRoundTime(); got.GetPhase() != message.RoundTime_BombCountdown || got.GetRoundTime() != "Planted" {
		t.Fatalf("missing fuse: got %v, want plant status without a guessed time", got)
	}
	clock.bombState = message.Bomb_Defused
	if got := clock.update(25*time.Second, bombTiming{}, 0).GetRoundTime().GetRoundTime(); got != "Defused" {
		t.Fatalf("got %q after defuse", got)
	}

	clock = replayClock{roundLimit: 60 * time.Second}
	clock.stop(8*time.Second + 500*time.Millisecond)
	if got := clock.update(12*time.Second, bombTiming{}, 0).GetRoundTime().GetRoundTime(); got != "0:52" {
		t.Fatalf("round ended clock = %q, want 0:52", got)
	}
}
