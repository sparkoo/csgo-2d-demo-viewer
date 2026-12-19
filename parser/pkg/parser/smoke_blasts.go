package parser

import (
	"encoding/binary"
	"math"
	"math/bits"
	"slices"
	"time"

	"csgo-2d-demo-player/pkg/message"

	"github.com/golang/geo/r3"
	"github.com/markus-wa/demoinfocs-golang/v6/pkg/demoinfocs/common"
)

// The smoke journal can keep its footprint through an HE blast. Approximate
// the temporary visual clearing using the recorded detonation position and time.
const (
	smokeBlastRadius   = 144 // world units
	smokeBlastHold     = 250 * time.Millisecond
	smokeBlastLifetime = 2 * time.Second
)

type smokeBlast struct {
	position r3.Vector
	at       time.Duration
}

func isActiveSmoke(projectile *common.GrenadeProjectile) bool {
	if projectile.WeaponInstance.Type != common.EqSmoke {
		return false
	}
	active, _ := projectile.Entity.PropertyValue("m_bDidSmokeEffect")
	return active.Any == true
}

func (s *smokeFootprints) recordBlast(position r3.Vector, now time.Duration, projectiles map[int]*common.GrenadeProjectile) {
	for _, projectile := range projectiles {
		if isActiveSmoke(projectile) {
			state := s.projectileState(projectile.UniqueID())
			state.blasts = append(state.blasts, smokeBlast{position: position, at: now})
		}
	}
}

func (s *smokeProjectileState) cutouts(origin r3.Vector, now time.Duration) []*message.SmokeCutout {
	s.blasts = slices.DeleteFunc(s.blasts, func(blast smokeBlast) bool { return now-blast.at >= smokeBlastLifetime })
	var cutouts []*message.SmokeCutout
	for _, blast := range s.blasts {
		if cutout := blast.cutout(origin, now, &s.mask); cutout != nil {
			cutouts = append(cutouts, cutout)
		}
	}
	return cutouts
}

func (b smokeBlast) cutout(origin r3.Vector, now time.Duration, mask *[smokeMaskBytes]byte) *message.SmokeCutout {
	age := now - b.at
	if age < 0 || age >= smokeBlastLifetime {
		return nil
	}
	delta := b.position.Sub(origin)
	radius := float64(smokeBlastRadius)
	if age > smokeBlastHold {
		radius *= float64(smokeBlastLifetime-age) / float64(smokeBlastLifetime-smokeBlastHold)
	}
	// Use the blast's cross-section at the smoke's elevation, not its full XY radius on every floor.
	radiusSquared := (radius*radius - delta.Z*delta.Z) / (smokeVoxelSize * smokeVoxelSize)
	if radiusSquared <= 0 {
		return nil
	}
	x := smokeGridWidth/2 + delta.X/smokeVoxelSize
	y := smokeGridWidth/2 - delta.Y/smokeVoxelSize
	for row := range smokeGridWidth {
		dy := float64(row) + 0.5 - y
		if dy*dy >= radiusSquared {
			continue
		}
		for cells := binary.LittleEndian.Uint32(mask[4*row:]); cells != 0; cells &= cells - 1 {
			dx := float64(bits.TrailingZeros32(cells)) + 0.5 - x
			if dx*dx+dy*dy < radiusSquared {
				return &message.SmokeCutout{X: float32(x), Y: float32(y), Radius: float32(math.Sqrt(radiusSquared))}
			}
		}
	}
	return nil
}
