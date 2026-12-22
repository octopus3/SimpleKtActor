package game.center.modules.goroommgr.model

import game.common.nacos.NodeId

/*
 功能：围棋对局房间的纯内存路由信息模型。
 */
data class GoRoomRouteInfo(
    val roomId: Long,
    val roomNodeId: NodeId,
    val playerIds: List<Long>,
)
