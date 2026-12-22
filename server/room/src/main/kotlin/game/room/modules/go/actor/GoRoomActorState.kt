package game.room.modules.go.actor

import game.common.actor.ActorStateBase
import game.proto.ChatMessage
import game.proto.GoPieceColor
import game.room.modules.go.model.GoBoard
import game.room.modules.go.model.GoCountingProposal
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
    var pendingUndoOfferBy: Long? = null,
    val recentChats: ArrayDeque<ChatMessage> = ArrayDeque(),
    // 正在异步判定死子（判定期间暂停落子）
    var countingComputing: Boolean = false,
    // 判定中的数子申请方（双方连续虚着触发时为 0）
    var countingRequesterId: Long = 0L,
    // 判定中的数子被拒绝后继续对局轮到的颜色
    var countingResumeTurn: GoPieceColor = GoPieceColor.GoEmpty,
    // 待确认的数子结果
    var pendingCounting: GoCountingProposal? = null,
) : ActorStateBase<GoRoomActorId> {

    /*
     功能：查询指定玩家的对局对手状态。
     */
    fun opponentOf(playerId: Long): GoRoomPlayerState? {
        return playerId2RoomPlayerStateMap.values.firstOrNull { it.playerId != playerId }
    }

    /*
     功能：是否处于数子判定或等待确认阶段。
     */
    fun isCountingInProgress(): Boolean {
        return countingComputing || pendingCounting != null
    }
}
