package game.room.modules.go.actor

import game.common.actor.ActorStateBase
import game.proto.ChatMessage
import game.proto.GoPieceColor
import game.room.modules.go.model.GoBoard
import game.room.modules.go.model.GoRoomPlayerState

/*
 功能：GoRoomActor 纯内存围棋对局状态数据模型（不入 MongoDB，双方离线亦持续保留直至终局）。
 */
data class GoRoomActorState(
    val roomId: Long,
    val board: GoBoard,
    val playerId2RoomPlayerStateMap: MutableMap<Long, GoRoomPlayerState> = linkedMapOf(),
    var currentTurn: GoPieceColor = GoPieceColor.GoBlack,
    var finished: Boolean = false,
    var pendingDrawOfferBy: Long? = null,
    val recentChats: ArrayDeque<ChatMessage> = ArrayDeque(),
) : ActorStateBase<GoRoomActorId> {

    /*
     功能：查询指定玩家的对局对手状态。
     */
    fun opponentOf(playerId: Long): GoRoomPlayerState? {
        return playerId2RoomPlayerStateMap.values.firstOrNull { it.playerId != playerId }
    }
}
