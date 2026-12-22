package game.center.modules.gomatch.model

import game.common.nacos.NodeId
import game.proto.PlayerBrief

/*
 功能：围棋匹配队列中的单玩家入队记录。
 */
data class GoMatchEntry(
    val brief: PlayerBrief,
    val gameNodeId: NodeId,
    val joinAt: Long,
)
