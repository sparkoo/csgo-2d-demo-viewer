package parser

import (
	"csgo-2d-demo-player/pkg/log"
	"csgo-2d-demo-player/pkg/message"
	"time"

	"github.com/golang/geo/r3"
	dem "github.com/markus-wa/demoinfocs-golang/v6/pkg/demoinfocs"
	"github.com/markus-wa/demoinfocs-golang/v6/pkg/demoinfocs/events"
)

type bombHandler struct {
	parser       *dem.Parser
	position     r3.Vector
	state        message.Bomb_BombState
	countdown    bombCountdown
	plantPending bool
	timing       bombTiming
}

const (
	distanceDelta   float64 = 5
	defaultBombTime         = 40 * time.Second
)

var bombWarningTimes = [...]time.Duration{
	10 * time.Second, 9 * time.Second, 8 * time.Second, 7 * time.Second, 6 * time.Second,
	5 * time.Second, 4500 * time.Millisecond, 4 * time.Second, 3500 * time.Millisecond,
	3 * time.Second, 2500 * time.Millisecond, 2 * time.Second, 1500 * time.Millisecond,
	time.Second, 500 * time.Millisecond,
}

type bombTiming struct {
	plantedAt time.Duration
	fuse      time.Duration // Recorded fuse only, not the audio fallback.
}

type bombCountdown struct {
	deadline time.Duration
	nextBeep int
}

func (c *bombCountdown) beepDue(now time.Duration) bool {
	remaining := c.deadline - now
	if remaining <= 0 || c.nextBeep >= len(bombWarningTimes) || remaining > bombWarningTimes[c.nextBeep] {
		return false
	}
	// If a demo skipped frames, play one cue rather than a burst of missed beeps.
	for c.nextBeep < len(bombWarningTimes) && remaining <= bombWarningTimes[c.nextBeep] {
		c.nextBeep++
	}
	return true
}

func (b *bombHandler) stopCountdown() {
	b.countdown = bombCountdown{}
	b.plantPending = false
}

func newBombHandler(parser *dem.Parser) *bombHandler {
	return &bombHandler{
		parser: parser,
		position: r3.Vector{
			X: 0,
			Y: 0,
			Z: 0,
		},
		state: message.Bomb_Zero,
	}
}

func (b *bombHandler) registerEvents(onBombEvent func()) {
	b.parser.RegisterEventHandler(func(e events.BombEventIf) {
		switch e.(type) {
		case events.BombPlantBegin:
			b.state = message.Bomb_Planting
		case events.BombPlantAborted:
			b.state = message.Bomb_Zero
		case events.BombPlanted:
			b.state = message.Bomb_Planted
			// The entity isn't available in GameState until the plant frame has finished parsing.
			b.timing = bombTiming{plantedAt: b.parser.CurrentTime()}
			b.plantPending = true
			onBombEvent()
		case events.BombDefuseStart:
			b.state = message.Bomb_Defusing
			onBombEvent()
		case events.BombDefuseAborted:
			b.state = message.Bomb_Planted
		case events.BombDefused:
			b.state = message.Bomb_Defused
			b.stopCountdown()
			onBombEvent()
		case events.BombExplode:
			b.state = message.Bomb_Explode
			b.stopCountdown()
			onBombEvent()
		default:
			log.Printf("unknown bomb state ? '%+v'", e)
		}
	})
}

func (b *bombHandler) tick() {
	if b.plantPending {
		b.plantPending = false
		b.timing.fuse = recordedBombFuse(b.parser.GameState())
		fuse := b.timing.fuse
		if fuse <= 0 {
			fuse = defaultBombTime
		}
		b.countdown = bombCountdown{deadline: b.timing.plantedAt + fuse}
	}

	// Bomb movement after planting can signal a round reset without a bomb event.
	bombPos := b.parser.GameState().Bomb().Position()
	bombPos.Z = 0
	oldBombPos := b.position
	oldBombPos.Z = 0
	distance := bombPos.Distance(oldBombPos)

	if distance > distanceDelta &&
		(b.state == message.Bomb_Planted || b.state == message.Bomb_Explode || b.state == message.Bomb_Defused) {
		b.state = message.Bomb_Zero
	}

	b.position = b.parser.GameState().Bomb().Position()
}

func recordedBombFuse(gs *dem.GameState) time.Duration {
	for _, entity := range gs.Entities() {
		if entity.ServerClass().Name() != "CPlantedC4" || !entity.InPVS() {
			continue
		}
		ticking, _ := entity.PropertyValue("m_bBombTicking")
		if ticking.Any != true {
			continue
		}
		length, _ := entity.PropertyValue("m_flTimerLength")
		if seconds, ok := length.Any.(float32); ok {
			if fuse := time.Duration(float64(seconds) * float64(time.Second)); fuse > 0 {
				return fuse
			}
		}
	}
	fuse, _ := gs.Rules().BombTime()
	return max(0, fuse)
}

func (b *bombHandler) message(mapCS *MapCS) *message.Bomb {
	x, y := translatePosition(b.position, mapCS)
	return &message.Bomb{
		X:     x,
		Y:     y,
		Z:     b.position.Z,
		State: b.state,
	}
}
