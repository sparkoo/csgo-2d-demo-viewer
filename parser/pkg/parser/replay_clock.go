package parser

import (
	"csgo-2d-demo-player/pkg/message"
	"fmt"
	"time"
)

type replayClock struct {
	roundStart  time.Duration
	roundLimit  time.Duration
	stoppedAt   *time.Duration
	bombState   message.Bomb_BombState
	bombEndedAt time.Duration
	last        clockReading
}

const clockTenth = 100 * time.Millisecond
const clockTenthsThreshold = 10 * time.Second

type clockReading struct {
	phase   message.RoundTime_Phase
	value   time.Duration
	hasTime bool
	status  string
}

func (c *replayClock) stop(now time.Duration) {
	c.stoppedAt = &now
}

func (c *replayClock) update(now time.Duration, bomb bombTiming, frame int) *message.Message {
	reading := c.read(now, bomb)
	if c.last == reading {
		return nil
	}
	c.last = reading
	return &message.Message{
		MsgType: message.Message_TimeUpdateType,
		Tick:    int32(frame),
		RoundTime: &message.RoundTime{
			RoundTime: reading.text(),
			Phase:     reading.phase,
		},
	}
}

func (c *replayClock) read(now time.Duration, bomb bombTiming) clockReading {
	if c.stoppedAt != nil {
		now = *c.stoppedAt
	}
	switch c.bombState {
	case message.Bomb_Planted:
		if bomb.fuse <= 0 {
			return clockReading{phase: message.RoundTime_BombCountdown, status: "Planted"}
		}
		return countdownReading(message.RoundTime_BombCountdown, bomb.fuse, now-bomb.plantedAt)
	case message.Bomb_Defused:
		if bomb.fuse <= 0 {
			return clockReading{phase: message.RoundTime_BombCountdown, status: "Defused"}
		}
		reading := countdownReading(message.RoundTime_BombCountdown, bomb.fuse, c.bombEndedAt-bomb.plantedAt)
		reading.status = "Defused"
		return reading
	case message.Bomb_Explode:
		return clockReading{phase: message.RoundTime_BombCountdown, status: "Detonated"}
	}
	return c.roundReading(now)
}

func (c *replayClock) roundReading(now time.Duration) clockReading {
	elapsed := max(0, now-c.roundStart)
	if c.roundLimit > 0 {
		return countdownReading(message.RoundTime_RoundCountdown, c.roundLimit, elapsed)
	}
	return clockReading{phase: message.RoundTime_Elapsed, value: elapsed.Truncate(time.Second), hasTime: true}
}

func (r clockReading) text() string {
	if !r.hasTime {
		return r.status
	}
	seconds := r.value / time.Second
	text := fmt.Sprintf("%d:%02d", seconds/60, seconds%60)
	if r.phase != message.RoundTime_Elapsed && r.value < clockTenthsThreshold {
		text += fmt.Sprintf(".%d", r.value%time.Second/clockTenth)
	}
	if r.status != "" {
		text += " - " + r.status
	}
	return text
}

func countdownReading(phase message.RoundTime_Phase, duration, elapsed time.Duration) clockReading {
	remaining := max(0, duration-max(0, elapsed))
	precision := time.Second
	if remaining < clockTenthsThreshold {
		precision = clockTenth
	}
	// Round up so the clock doesn't reach zero before the recorded deadline.
	return clockReading{phase: phase, value: (remaining + precision - 1).Truncate(precision), hasTime: true}
}
