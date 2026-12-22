package game.room.modules.go.model

import game.proto.GoPieceColor

/*
 功能：待双方确认的数子结果（死子判定 + 中国规则得分），全部确认后终局，任一方拒绝则恢复对局。
 */
data class GoCountingProposal(
    // 申请数子的玩家 ID（双方连续虚着触发时为 0）
    val requesterId: Long,
    // 判定为死子的棋子索引
    val deadIndexList: List<Int>,
    // 剔除死子后的中国规则得分
    val areaScore: GoAreaScore,
    // 尚未确认的真人玩家 ID
    val waitingPlayerIdSet: MutableSet<Long>,
    // 被拒绝后继续对局轮到的颜色
    val resumeTurn: GoPieceColor,
)
