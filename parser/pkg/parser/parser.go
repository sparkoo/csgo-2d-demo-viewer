package parser

import (
	"csgo-2d-demo-player/pkg/log"
	"csgo-2d-demo-player/pkg/message"
	"fmt"
	"io"
	"maps"
	"slices"
	"sort"
	"time"

	"github.com/golang/geo/r3"
	dem "github.com/markus-wa/demoinfocs-golang/v6/pkg/demoinfocs"
	"github.com/markus-wa/demoinfocs-golang/v6/pkg/demoinfocs/common"
	"github.com/markus-wa/demoinfocs-golang/v6/pkg/demoinfocs/events"
	demsg "github.com/markus-wa/demoinfocs-golang/v6/pkg/demoinfocs/msg"
	"go.uber.org/zap"
)

var zeroVector = r3.Vector{
	X: 0,
	Y: 0,
	Z: 0,
}

type RoundTimer struct {
	lastRoundStart time.Duration
}

func Parse(demoFile io.Reader, handler func(msg *message.Message, state *dem.GameState)) error {
	parser := dem.NewParser(demoFile)
	defer func() {
		if err := parser.Close(); err != nil {
			log.L().Error("failed to close parser", zap.Error(err))
		}
	}()

	matchErr := parseMatch(parser, handler)
	if matchErr != nil {
		return matchErr
	}

	return nil
}

func parseMatch(parser *dem.Parser, handler func(msg *message.Message, state *dem.GameState)) error {
	parseTimer := time.Now()
	gameStarted := false
	var mapCS MapCS

	parser.RegisterNetMessageHandler(func(e *demsg.CSVCMsg_ServerInfo) {
		mapCS = MapNameToMap[e.GetMapName()]
	})

	// parse one frame to have something
	if more, err := parser.ParseNextFrame(); !more || err != nil {
		return err
	}

	readyForNewRound := false
	roundMessage := message.NewRound(parser.CurrentFrame())
	currentRoundTimer := RoundTimer{
		lastRoundStart: parser.CurrentTime(),
	}

	bombH := newBombHandler(parser)
	var tracers grenadeTracers
	hadTracers := false

	parser.RegisterEventHandler(func(ge events.GrenadeEventIf) {
		switch ge.(type) {
		case events.FlashExplode, events.HeExplode, events.SmokeStart, events.DecoyStart:
			e := ge.Base()
			tracers.land(e.Projectile, e.Position, parser.CurrentTime(), &mapCS)
		}
		msg := handleGrenadeEvent(ge, &mapCS, NewRoundMessage(parser))
		roundMessage.Add(msg)
	})

	parser.RegisterEventHandler(func(e events.GrenadeProjectileBounce) {
		tracers.impact(e.Projectile, e.Projectile.Position(), &mapCS)
	})

	parser.RegisterEventHandler(func(e events.GrenadeProjectileDestroy) {
		// Molotovs and incendiaries lose their projectile when they ignite.
		tracers.land(e.Projectile, e.Projectile.Position(), parser.CurrentTime(), &mapCS)
	})

	parser.RegisterEventHandler(func(e events.WeaponFire) {
		msg := handleWeaponFireEvent(e, &mapCS, NewRoundMessage(parser))
		roundMessage.Add(msg)
	})

	parser.RegisterEventHandler(func(e events.Kill) {
		frag := &message.Frag{
			Weapon:        convertWeapon(e.Weapon.Type),
			IsHeadshot:    e.IsHeadshot,
			IsWallbang:    e.IsWallBang(),
			AssistedFlash: e.AssistedFlash,
			AttackerBlind: e.AttackerBlind,
			NoScope:       e.NoScope,
			ThroughSmoke:  e.ThroughSmoke,
		}
		if e.Victim != nil {
			frag.VictimName = e.Victim.Name
			frag.VictimTeam = team(e.Victim.Team)
		}
		if e.Killer != nil {
			frag.KillerName = e.Killer.Name
			frag.KillerTeam = team(e.Killer.Team)
		}
		if e.Assister != nil {
			frag.AssisterName = e.Assister.Name
			frag.AssisterTeam = team(e.Assister.Team)
		}

		roundMessage.Add(&message.Message{
			MsgType: message.Message_FragType,
			Tick:    int32(parser.CurrentFrame()),
			Frag:    frag,
		})
	})

	parser.RegisterEventHandler(func(e events.RoundEndOfficial) {
		roundMessage.RoundTookSeconds = int32((parser.CurrentTime() - currentRoundTimer.lastRoundStart).Seconds())
		roundMessage.RoundNo = int32(parser.GameState().TotalRoundsPlayed())
		roundMessage.EndTick = int32(parser.CurrentFrame())
		msg := &message.Message{
			MsgType: message.Message_RoundType,
			Tick:    int32(parser.CurrentFrame()),
			Round:   roundMessage,
		}
		handler(msg, parser.GameState())
	})

	parser.RegisterEventHandler(func(e events.GamePhaseChanged) {
		// because last round does not end with RoundEndOfficial event, we're catching it like this.
		// after that, RoundEnd should be called, which will send the last round message
		// this is because RoundEndOfficial happens after a little time players can still run around, collect stuff etc.
		// this does not happen in the last round as everybody just freezes in the last frame.
		// That's why we don't get proper RoundEndOfficial event
		if e.NewGamePhase == common.GamePhaseGameEnded {
			roundMessage.RoundTookSeconds = int32((parser.CurrentTime() - currentRoundTimer.lastRoundStart).Seconds())
			roundMessage.RoundNo = int32(parser.GameState().TotalRoundsPlayed() + 1)
			roundMessage.EndTick = int32(parser.CurrentFrame())
		}
	})

	parser.RegisterEventHandler(func(e events.RoundEnd) {
		roundMessage.Winner = team(e.Winner)
		roundMessage.EndReason = convertRoundEndReason(e.Reason)
		log.L().Debug("endround", zap.Int("reason", int(e.Reason)))

		// send round message if this is the last round (EndTick set by GamePhaseChanged handler)
		if roundMessage.EndTick > 0 && parser.CurrentFrame() == int(roundMessage.EndTick) {
			msg := &message.Message{
				MsgType: message.Message_RoundType,
				Tick:    int32(parser.CurrentFrame()),
				Round:   roundMessage,
			}
			handler(msg, parser.GameState())
		}
	})

	parser.RegisterEventHandler(func(e events.RoundStart) {
		readyForNewRound = true
	})

	bombH.registerEvents()

	parser.RegisterEventHandler(func(e events.RoundFreezetimeEnd) {
		if readyForNewRound {
			readyForNewRound = false
			roundMessage = message.NewRound(parser.CurrentFrame())
			tracers = grenadeTracers{}
			hadTracers = false
			currentRoundTimer.lastRoundStart = parser.CurrentTime()
			roundMessage.TeamState = message.CreateTeamUpdateMessage(parser.GameState())
			roundMessage.FreezetimeEndTick = int32(parser.CurrentFrame())
		}

		if !gameStarted {
			handler(&message.Message{
				MsgType: message.Message_InitType,
				Tick:    int32(parser.CurrentFrame()),
				Init: &message.Init{
					MapName: mapCS.Name,
					CTName:  parser.GameState().TeamCounterTerrorists().ClanName(),
					TName:   parser.GameState().TeamTerrorists().ClanName(),
				},
			}, parser.GameState())
			gameStarted = true
		}
	})

	for {
		more, err := parser.ParseNextFrame()
		if err != nil {
			return err
		}
		if !more {
			log.L().Info("demo parsed", zap.Duration("took", time.Since(parseTimer)))
			handler(&message.Message{
				MsgType: message.Message_DemoEndType,
				Tick:    int32(parser.CurrentFrame()),
				Init: &message.Init{
					MapName: mapCS.Name,
					CTName:  parser.GameState().TeamCounterTerrorists().ClanName(),
					TName:   parser.GameState().TeamTerrorists().ClanName(),
				}}, parser.GameState())
			return nil
		}
		if !gameStarted {
			continue
		}

		// if parser.CurrentFrame()%1024 == 0 {
		// 	progressWholePercent := int32(math.Round(float64(parser.Progress()) * 100))
		// 	handler(&message.Message{
		// 		MsgType: message.Message_ProgressType,
		// 		Tick:    int32(parser.CurrentFrame()),
		// 		Progress: &message.Progress{
		// 			Progress: progressWholePercent,
		// 			Message:  "Loading match ...",
		// 		},
		// 	}, parser.GameState())
		// }

		if parser.CurrentFrame()%16 == 0 {
			roundTime := parser.CurrentTime() - currentRoundTimer.lastRoundStart
			minutes := int(roundTime.Minutes())
			roundMessage.Add(&message.Message{
				MsgType: message.Message_TimeUpdateType,
				Tick:    int32(parser.CurrentFrame()),
				RoundTime: &message.RoundTime{
					RoundTime: fmt.Sprintf("%d:%02d", minutes, int(roundTime.Seconds())-(60*minutes)),
				},
			})
		}

		bombH.tick()

		frame := parser.CurrentFrame()
		tick := parser.GameState()
		fullSample := frame%4 == 0
		msg := &message.Message{MsgType: message.Message_EmptyType, Tick: int32(frame)}
		if fullSample || hadTracers || len(tick.GrenadeProjectiles()) > 0 || len(tracers.recent) > 0 {
			grenades := sampleGrenades(tick, &mapCS, &tracers, parser.CurrentTime(), fullSample)
			hasTracers := len(grenades.Tracers) > 0
			if fullSample {
				addFullTickState(tick, &mapCS, bombH, grenades)
				msg.MsgType = message.Message_TickStateUpdate
				msg.TickState = grenades
			} else if hasTracers || hadTracers {
				// Also send the first frame without a trace so its overlay clears.
				msg.MsgType = message.Message_GrenadeStateUpdate
				msg.TickState = grenades
			}
			hadTracers = hasTracers
		}
		roundMessage.Add(msg)
	}
}

func handleGrenadeEvent(ge events.GrenadeEventIf, mapCS *MapCS, msg *message.Message) *message.Message {
	x, y := translatePosition(ge.Base().Position, mapCS)
	switch ge.(type) {
	case events.FlashExplode, events.HeExplode:
		msg.MsgType = message.Message_GrenadeEventType
		msg.GrenadeEvent = &message.Grenade{
			Id:     int32(ge.Base().GrenadeEntityID),
			Kind:   WeaponsEqType[ge.Base().Grenade.Type],
			X:      x,
			Y:      y,
			Z:      ge.Base().Position.Z,
			Action: "explode",
		}
		return msg
	}
	return nil
}

func handleWeaponFireEvent(e events.WeaponFire, mapCS *MapCS, msg *message.Message) *message.Message {
	if c := e.Weapon.Class(); c == common.EqClassPistols || c == common.EqClassSMG || c == common.EqClassHeavy || c == common.EqClassRifle {
		x, y := translatePosition(e.Shooter.Position(), mapCS)
		msg.MsgType = message.Message_ShotType
		msg.Shot = &message.Shot{
			PlayerId: int32(e.Shooter.UserID),
			X:        x,
			Y:        y,
			Rotation: -(e.Shooter.ViewDirectionX() - 90.0),
		}
		return msg
	}
	return nil
}

func NewRoundMessage(parser *dem.Parser) *message.Message {
	return &message.Message{
		Tick: int32(parser.CurrentFrame()),
	}
}

func sampleGrenades(tick *dem.GameState, mapCS *MapCS, tracerState *grenadeTracers, now time.Duration, retainSample bool) *message.TickState {
	var nades []*message.Grenade
	var tracers []*message.GrenadeTracer
	projectiles := tick.GrenadeProjectiles()
	for _, id := range slices.Sorted(maps.Keys(projectiles)) {
		g := projectiles[id]
		pos := g.Position()
		var action string
		if g.WeaponInstance.Type == common.EqHE {
			// HE projectiles can outlive their explosion.
			if exploded, ok := g.Entity.PropertyValue("m_nExplodeEffectIndex"); ok && exploded.UInt64() > 0 {
				tracerState.land(g, pos, now, mapCS)
				continue
			}
		}
		if g.WeaponInstance.Type == common.EqSmoke {
			if exploded, ok := g.Entity.PropertyValue("m_bDidSmokeEffect"); ok && exploded.BoolVal() {
				action = "explode"
				tracerState.land(g, pos, now, mapCS)
			}
		}
		side := projectileTeam(g)
		if tracer := tracerState.inFlight(g, pos, side, mapCS, retainSample); tracer != nil {
			tracers = append(tracers, tracer)
		}
		x, y := translatePosition(pos, mapCS)
		nades = append(nades, &message.Grenade{
			Id:     int32(g.Entity.ID()),
			Kind:   WeaponsEqType[g.WeaponInstance.Type],
			X:      x,
			Y:      y,
			Z:      pos.Z,
			Action: action,
			Team:   side,
		})
	}
	return &message.TickState{Nades: nades, Tracers: tracerState.appendRecent(tracers, now)}
}

func addFullTickState(tick *dem.GameState, mapCS *MapCS, bombH *bombHandler, snapshot *message.TickState) {
	for _, p := range tick.TeamTerrorists().Members() {
		snapshot.Players = append(snapshot.Players, transformPlayer(p, mapCS))
	}
	for _, p := range tick.TeamCounterTerrorists().Members() {
		snapshot.Players = append(snapshot.Players, transformPlayer(p, mapCS))
	}
	sort.Slice(snapshot.Players, func(i, j int) bool {
		return snapshot.Players[i].PlayerId < snapshot.Players[j].PlayerId
	})
	snapshot.Bomb = bombH.message(mapCS)

	for _, inferno := range tick.Infernos() {
		for _, fire := range inferno.Fires().Active().ConvexHull3D().Vertices {
			x, y := translatePosition(fire, mapCS)
			dist := int(fire.Distance(zeroVector) * 100_000)
			snapshot.Nades = append(snapshot.Nades, &message.Grenade{
				Id:     int32(inferno.Entity.ID() + dist),
				Kind:   "fire",
				X:      x,
				Y:      y,
				Z:      fire.Z,
				Action: "explode",
			})
		}
	}

	sort.Slice(snapshot.Nades, func(i, j int) bool {
		return snapshot.Nades[i].Id < snapshot.Nades[j].Id
	})
}

// adjustAmmoCount keeps non-magazine sentinel values out of the player state.
// demoinfocs v6 already reports the in-game magazine count.
func adjustAmmoCount(ammoInMagazine int) int32 {
	if ammoInMagazine > 0 {
		return int32(ammoInMagazine)
	}
	return 0
}

func transformPlayer(p *common.Player, mapCS *MapCS) *message.Player {
	x, y := translatePosition(p.Position(), mapCS)
	player := &message.Player{
		PlayerId: int32(p.UserID),
		Name:     p.Name,
		Team:     team(p.Team),
		X:        x,
		Y:        y,
		Z:        p.Position().Z,
		Rotation: -(p.ViewDirectionX() - 90.0),
		Alive:    p.IsAlive(),
		Flashed:  p.IsBlinded(),
		Hp:       int32(p.Health()),
		Armor:    int32(p.Armor()),
		Helmet:   p.HasHelmet(),
		Defuse:   p.HasDefuseKit(),
		Money:    int32(p.Money()),
		Kills:    int32(p.Kills()),
		Assists:  int32(p.Assists()),
		Deaths:   int32(p.Deaths()),
	}

	if w := p.ActiveWeapon(); w != nil {
		player.Weapon = convertWeapon(w.Type)
	}

	//TODO: Grenades should have priority left to right flash > he > smoke > molotov/inc > decoy
	for _, w := range p.Weapons() {
		if w.Class() == common.EqClassUnknown {
			// we don't know what this is, nothing to do here
			log.L().Debug("unknown eq", zap.Any("weapon", w))
			continue
		}
		weaponString := convertWeapon(w.Type)
		switch w.Class() {
		case common.EqClassSMG, common.EqClassHeavy, common.EqClassRifle:
			player.Primary = weaponString
			player.PrimaryAmmoMagazine = adjustAmmoCount(w.AmmoInMagazine())
			player.PrimaryAmmoReserve = int32(w.AmmoReserve())
		case common.EqClassPistols:
			player.Secondary = weaponString
			player.SecondaryAmmoMagazine = adjustAmmoCount(w.AmmoInMagazine())
			player.SecondaryAmmoReserve = int32(w.AmmoReserve())
		case common.EqClassGrenade:
			// Grenades are counted directly without adjustment
			for gi := 0; gi < w.AmmoInMagazine()+w.AmmoReserve(); gi++ {
				player.Grenades = append(player.Grenades, weaponString)
			}
		case common.EqClassEquipment:
			switch w.Type {
			case common.EqBomb:
				player.Bomb = true
			case common.EqKnife:
			case common.EqZeus:
			default:
				log.Printf("what is this ? '%+v'\n", w)
			}
		}
	}
	sort.Slice(player.Grenades, func(i, j int) bool {
		return player.Grenades[i] < player.Grenades[j]
	})

	return player
}

func translatePosition(position r3.Vector, mapCS *MapCS) (float64, float64) {
	x, y := mapCS.TranslateScale(position.X, position.Y)
	x = x / 1024 * 100
	y = y / 1024 * 100
	return x, y
}

func team(team common.Team) string {
	switch team {
	case common.TeamCounterTerrorists:
		return "CT"
	case common.TeamTerrorists:
		return "T"
	default:
		log.Printf("I don't know the team '%v'. Should not get here, but apparently it sometimes happen that spectators wins the round.", team)
	}
	return ""
}

func convertRoundEndReason(reason events.RoundEndReason) message.Round_RoundEndReason {
	switch reason {
	case events.RoundEndReasonTargetBombed:
		return message.Round_TargetBombed
	case events.RoundEndReasonBombDefused:
		return message.Round_BombDefused
	case events.RoundEndReasonCTWin:
		return message.Round_CTWin
	case events.RoundEndReasonTerroristsWin:
		return message.Round_TerroristsWin
	case events.RoundEndReasonTargetSaved:
		return message.Round_TargetSaved
	default:
		return message.Round_StillInProgress
	}
}
