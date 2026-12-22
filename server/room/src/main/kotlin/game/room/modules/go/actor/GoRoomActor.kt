package game.room.modules.go.actor

import game.common.actor.Actor

/*
 功能：单局围棋纯内存房间 Actor 类型别名，串行执行落子、虚着、求和、认输与终局结算。
 */
typealias GoRoomActor = Actor<GoRoomActorId, GoRoomActorState>
