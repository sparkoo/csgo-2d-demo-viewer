package parser

import (
	"testing"

	"csgo-2d-demo-player/pkg/message"
	"github.com/markus-wa/demoinfocs-golang/v6/pkg/demoinfocs/events"
)

func TestRoundWinMessage(t *testing.T) {
	for _, tc := range []struct {
		winner string
		reason events.RoundEndReason
		want   bool
	}{
		{"CT", events.RoundEndReasonCTWin, true},
		{"T", events.RoundEndReasonTerroristsWin, true},
		{"CT", events.RoundEndReasonBombDefused, false},
		{"T", events.RoundEndReasonTargetBombed, false},
		{"", events.RoundEndReasonCTWin, false},
	} {
		got := roundWinMessage(tc.winner, tc.reason, 123)
		if tc.want {
			if got == nil || got.MsgType != message.Message_RoundWonType || got.Tick != 123 || got.GetRound().GetWinner() != tc.winner {
				t.Fatalf("unexpected round cue: %v", got)
			}
		} else if got != nil {
			t.Fatalf("unexpected round cue for winner %q, reason %v: %v", tc.winner, tc.reason, got)
		}
	}
}
