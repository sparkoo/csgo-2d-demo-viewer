package parser

import (
	"encoding/binary"
	"math/bits"
	"time"

	"csgo-2d-demo-player/pkg/message"

	"github.com/markus-wa/demoinfocs-golang/v6/pkg/demoinfocs/common"
)

const (
	smokeGridWidth = 32
	smokeVoxelSize = 12 // world units
	smokeMaskBytes = smokeGridWidth * 4

	smokeRecordHeaderBytes = 4
	smokeSeedBytes         = 8
	smokeBlockBytes        = 10
	smokeDeltaFrame        = 2
	smokeKeyframe          = 3
)

// Smoke records are little-endian: uint16 sequence, uint16 payload length, payload.
// Blocks and their voxels use Morton order (X/Y/Z).
// Format reference: CS2-insight-agent, backend/app/features/demo_analysis/smoke_voxel_decode.py.
type smokeJournal struct {
	offset int
	ready  bool
	seeds  [smokeGridWidth]uint32
	blocks [512]uint64
	mask   [smokeMaskBytes]byte
}

func (s *smokeJournal) appendRecords(data []any) {
	if len(data) < s.offset {
		*s = smokeJournal{}
	}
	if len(data)-s.offset < smokeRecordHeaderBytes {
		return
	}

	buf := make([]byte, 0, len(data)-s.offset)
	for _, value := range data[s.offset:] {
		n, ok := value.(uint64)
		if !ok || n > 255 {
			break // don't turn an unset or invalid send-table entry into a zero byte
		}
		buf = append(buf, byte(n))
	}
	changed := false
	for len(buf) >= smokeRecordHeaderBytes {
		size := smokeRecordHeaderBytes + int(binary.LittleEndian.Uint16(buf[2:4]))
		if size > len(buf) {
			break // an incomplete record can finish on a later tick
		}
		if s.applyRecord(buf[smokeRecordHeaderBytes:size]) {
			changed = true
		}
		s.offset += size
		buf = buf[size:]
	}
	if changed {
		s.projectMask()
	}
}

func (s *smokeJournal) applyRecord(payload []byte) bool {
	if len(payload) < 2 {
		return false
	}
	var seedData []byte
	blockData := payload[2:]
	keyframe := payload[1] == smokeKeyframe
	switch {
	case keyframe && len(blockData) > 0:
		seedEnd := 1 + smokeSeedBytes*int(blockData[0])
		if seedEnd > len(blockData) {
			return false
		}
		seedData, blockData = blockData[1:seedEnd], blockData[seedEnd:]
	case payload[1] == smokeDeltaFrame && s.ready:
	default:
		return false
	}
	if len(blockData) < 2 {
		return false
	}
	n := int(binary.LittleEndian.Uint16(blockData[:2]))
	blockData = blockData[2:]
	if n > len(blockData)/smokeBlockBytes || n > len(s.blocks) {
		return false
	}

	if keyframe {
		clear(s.blocks[:])
		clear(s.seeds[:])
		for len(seedData) > 0 {
			x, y, z, density := seedData[0], seedData[1], seedData[2], seedData[3]
			if x < smokeGridWidth && y < smokeGridWidth && z < smokeGridWidth && density != 0 {
				s.seeds[y] |= 1 << x
			}
			seedData = seedData[smokeSeedBytes:]
		}
		s.ready = true
	}
	for i := range n {
		entry := blockData[i*smokeBlockBytes:][:smokeBlockBytes]
		block := binary.LittleEndian.Uint16(entry[:2])
		if int(block) < len(s.blocks) {
			s.blocks[block] = binary.LittleEndian.Uint64(entry[2:])
		}
	}
	return keyframe || n > 0
}

func mortonXY(code int) (x, y int) {
	for bit := 0; bit < 3; bit++ {
		x |= (code >> (3 * bit) & 1) << bit
		y |= (code >> (3*bit + 1) & 1) << bit
	}
	return x, y
}

func (s *smokeJournal) projectMask() {
	// The overhead projection of the boundary is also the projection of its
	// interior: every vertical ray through the interior crosses the boundary.
	rows := s.seeds
	for block, mask := range s.blocks {
		if mask == 0 {
			continue
		}
		bx, by := mortonXY(block)
		for mask != 0 {
			x, y := mortonXY(bits.TrailingZeros64(mask))
			rows[4*by+y] |= 1 << (4*bx + x)
			mask &= mask - 1
		}
	}
	for y, row := range rows {
		// The radar's Y increases downward, opposite to world Y.
		off := 4 * (smokeGridWidth - 1 - y)
		binary.LittleEndian.PutUint32(s.mask[off:off+4], row)
	}
}

type smokeProjectileState struct {
	smokeJournal
	blasts []smokeBlast
}

type smokeFootprints struct {
	projectiles map[common.UniqueID]*smokeProjectileState
	ids         map[[smokeMaskBytes]byte]uint32
}

func (s *smokeFootprints) projectileState(id common.UniqueID) *smokeProjectileState {
	if s.projectiles == nil {
		s.projectiles = make(map[common.UniqueID]*smokeProjectileState)
		s.ids = make(map[[smokeMaskBytes]byte]uint32)
	}
	state := s.projectiles[id]
	if state == nil {
		state = &smokeProjectileState{}
		s.projectiles[id] = state
	}
	return state
}

func (s *smokeFootprints) setFootprint(nade *message.Grenade, projectile *common.GrenadeProjectile, mapCS *MapCS, now time.Duration) {
	if mapCS.Scale <= 0 {
		return
	}
	value, _ := projectile.Entity.PropertyValue("m_VoxelFrameData")
	data, ok := value.Any.([]any)
	if !ok || len(data) == 0 {
		return
	}
	size, _ := projectile.Entity.PropertyValue("m_nVoxelFrameDataSize")
	data = limitSmokeJournal(data, size.Any)

	state := s.projectileState(projectile.UniqueID())
	state.appendRecords(data)
	if !state.ready {
		return
	}
	origin, _ := projectile.Entity.PropertyValue("m_vSmokeDetonationPos")
	if pos := origin.R3VecOrNil(); pos != nil {
		nade.X, nade.Y = translatePosition(*pos, mapCS)
		nade.Z = pos.Z
		nade.SmokeCutouts = state.cutouts(*pos, now)
	}
	nade.SmokeMaskId = s.ids[state.mask]
	if nade.SmokeMaskId == 0 {
		nade.SmokeMaskId = uint32(len(s.ids) + 1)
		s.ids[state.mask] = nade.SmokeMaskId
		nade.SmokeMask = append([]byte(nil), state.mask[:]...)
		nade.SmokeCellSize = float32(100 * smokeVoxelSize / (1024 * mapCS.Scale))
	}
}

func limitSmokeJournal(data []any, declared any) []any {
	var size uint64
	switch n := declared.(type) {
	case int32:
		if n > 0 {
			size = uint64(n)
		}
	case uint32:
		size = uint64(n)
	case uint64:
		size = n
	}
	if size > 0 && size < uint64(len(data)) {
		return data[:size]
	}
	return data
}
