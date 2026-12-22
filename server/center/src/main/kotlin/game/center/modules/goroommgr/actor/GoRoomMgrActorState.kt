package game.center.modules.goroommgr.actor

import game.center.modules.goroommgr.model.GoRoomRouteInfo
import game.common.actor.ActorStateBase

/*
 功能：GoRoomMgrActor 运行时纯内存路由状态。
 */
data class GoRoomMgrActorState(
    // 围棋房间 ID -> 房间路由信息
    val roomId2RoomRouteInfoMap: MutableMap<Long, GoRoomRouteInfo> = LinkedHashMap(),
    // 玩家 ID -> 当前活跃围棋房间 ID
    val playerId2RoomIdMap: MutableMap<Long, Long> = HashMap(),
) : ActorStateBase<GoRoomMgrActorId>
