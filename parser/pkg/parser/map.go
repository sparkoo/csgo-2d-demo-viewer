// Package metadata provides metadata and utility functions,
// like translations from ingame coordinates to radar image pixels (see also /assets/maps directory).
package parser

import (
	"github.com/golang/geo/r2"
)

// MapCS represents a CS:GO map. It contains information required to translate
// in-game world coordinates to coordinates relative to (0, 0) on the provided map-overviews (radar images).
type MapCS struct {
	Name           string
	PZero          r2.Point
	Scale          float64
	LowerFloorMaxZ *float32
}

// Translate translates in-game world-relative coordinates to (0, 0) relative coordinates.
func (m MapCS) Translate(x, y float64) (float64, float64) {
	return x - m.PZero.X, m.PZero.Y - y
}

// TranslateScale translates and scales in-game world-relative coordinates to (0, 0) relative coordinates.
// The outputs are pixel coordinates for the radar images found in the maps folder.
func (m MapCS) TranslateScale(x, y float64) (float64, float64) {
	x, y = m.Translate(x, y)
	return x / m.Scale, y / m.Scale
}

// MapNameToMap translates a map name to a Map.
var MapNameToMap = make(map[string]MapCS)

// makeMap creates a map stuct initialized with the given parameters.
func makeMap(name string, x, y, scale float64) MapCS {
	m := MapCS{Name: name, PZero: r2.Point{X: x, Y: y}, Scale: scale}

	MapNameToMap[name] = m

	return m
}

// Split altitudes come from verticalsections in the corresponding Valve overview.
func makeSplitMap(name string, x, y, scale float64, lowerFloorMaxZ float32) MapCS {
	m := makeMap(name, x, y, scale)
	m.LowerFloorMaxZ = &lowerFloorMaxZ
	MapNameToMap[name] = m
	return m
}

// Pre-defined map translations.
// see "steamapps/common/Counter-Strike Global Offensive/csgo/resource/overviews/*.txt"
var (
	MapDeAncient  = makeMap("de_ancient", -2953, 2164, 5)
	MapDeAnubis   = makeMap("de_anubis", -2796, 3328, 5.22)
	MapDeCache    = makeMap("de_cache", -2000, 3250, 5.5)
	MapDeCanals   = makeMap("de_canals", -2496, 1792, 4)
	MapDeCbble    = makeMap("de_cbble", -3840, 3072, 6)
	MapDeDust2    = makeMap("de_dust2", -2476, 3239, 4.4)
	MapDeInferno  = makeMap("de_inferno", -2087, 3870, 4.9)
	MapDeMirage   = makeMap("de_mirage", -3230, 1713, 5)
	MapDeNuke     = makeSplitMap("de_nuke", -3453, 2887, 7, -495)
	MapDeOverpass = makeMap("de_overpass", -4831, 1781, 5.2)
	MapDeTrain    = makeSplitMap("de_train", -2308, 2078, 4.082077, -50)
	MapDeVertigo  = makeSplitMap("de_vertigo", -3168, 1762, 4, 11700)
	MapCsAgency   = makeMap("cs_agency", -2947, 2492, 5)
	MapCsOffice   = makeMap("cs_office", -1838, 1858, 4.1)
)
