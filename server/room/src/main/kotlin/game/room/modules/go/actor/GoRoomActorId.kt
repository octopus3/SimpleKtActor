package game.room.modules.go.actor

import game.common.actor.ActorIdBase

/*
 功能：GoRoomActor 唯一标识数据模型。
 */
data class GoRoomActorId(
    val roomId: Long,
) : ActorIdBase
