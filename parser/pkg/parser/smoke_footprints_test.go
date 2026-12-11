package parser

import (
	"encoding/binary"
	"testing"
)

func smokeTestRecord(seq uint16, payload []byte) []byte {
	header := binary.LittleEndian.AppendUint16(nil, seq)
	header = binary.LittleEndian.AppendUint16(header, uint16(len(payload)))
	return append(header, payload...)
}

func smokeTestArray(data []byte) []any {
	result := make([]any, len(data))
	for i, v := range data {
		result[i] = uint64(v)
	}
	return result
}

func TestSmokeJournalProjectsAndUpdatesFootprint(t *testing.T) {
	// Block 10 is at block X=2, Y=1, Z=0. Bit 5 is local X=1,
	// Y=0, Z=1; bit 0 is its block origin. Seed (10, 6, 20) is independent.
	initial := []byte{0, 3, 1, 10, 6, 20, 5, 0, 0, 0, 0, 1, 0, 10, 0}
	initial = binary.LittleEndian.AppendUint64(initial, 1<<5|1)
	keyframe := smokeTestRecord(0, initial)
	update := binary.LittleEndian.AppendUint64([]byte{0, 2, 1, 0, 10, 0}, 1<<5)
	data := append(append(keyframe, smokeTestRecord(1, update)...), smokeTestRecord(2, []byte{0, 0, 0})...)

	var journal smokeJournal
	journal.appendRecords(smokeTestArray(data[:len(keyframe)+5]))
	if !journal.ready || journal.offset != len(keyframe) {
		t.Fatalf("expected keyframe only, got ready=%t offset=%d", journal.ready, journal.offset)
	}
	row := func(y int) uint32 {
		return binary.LittleEndian.Uint32(journal.mask[(31-y)*4:])
	}
	if row(4) != 1<<8|1<<9 || row(6) != 1<<10 {
		t.Fatalf("incorrect projection: world row 4=%x row 6=%x", row(4), row(6))
	}
	journal.appendRecords(smokeTestArray(data))
	if journal.offset != len(data) || row(4) != 1<<9 || row(6) != 1<<10 {
		t.Fatalf("expected replacement mask and unchanged seed, got row 4=%x row 6=%x", row(4), row(6))
	}
	journal.appendRecords(smokeTestArray(keyframe))
	if journal.offset != len(keyframe) || row(4) != 1<<8|1<<9 {
		t.Fatal("shorter replacement journal did not reset and rebuild the geometry")
	}
}

func TestSmokeJournalWaitsForUnsetRecordBytes(t *testing.T) {
	var journal smokeJournal
	data := smokeTestArray(smokeTestRecord(0, []byte{0, smokeKeyframe, 1, 10, 6, 20, 5, 0, 0, 0, 0, 0, 0}))
	last := len(data) - 1
	data[last] = nil
	journal.appendRecords(data)
	if journal.ready || journal.offset != 0 {
		t.Fatal("consumed a record with an unset byte")
	}
	data[last] = uint64(0)
	journal.appendRecords(data)
	if !journal.ready || journal.offset != len(data) {
		t.Fatal("did not resume parsing when the byte was available")
	}
}

func TestSmokeJournalIgnoresMalformedKeyframe(t *testing.T) {
	var journal smokeJournal
	data := smokeTestRecord(0, []byte{0, 3, 255})
	journal.appendRecords(smokeTestArray(data))
	if journal.ready || journal.mask != [smokeMaskBytes]byte{} {
		t.Fatal("malformed record created a footprint")
	}
}
