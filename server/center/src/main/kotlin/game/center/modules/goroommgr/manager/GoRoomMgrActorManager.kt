package game.center.modules.goroommgr.manager

import game.center.modules.goroommgr.actor.GoRoomMgrActor
import game.center.modules.goroommgr.actor.GoRoomMgrActorId
import game.center.modules.goroommgr.actor.GoRoomMgrActorState
import game.center.modules.goroommgr.model.GoRoomRouteInfo
import game.common.actor.ActorManagerService
import game.common.nacos.NodeId
import game.common.service.IService
import game.common.service.SingletonFactory
import game.rpc.proto.CenterGoRoomFinishedAnswer
import game.rpc.proto.CenterGoRoomFinishedAsk
import game.rpc.proto.GoRoomMgrQueryPlayerAnswer
import game.rpc.proto.GoRoomMgrQueryPlayerAsk
import game.rpc.proto.GoRoomMgrRegisterAnswer
import game.rpc.proto.GoRoomMgrRegisterAsk
import io.github.oshai.kotlinlogging.KotlinLogging

/*
 功能：GoRoomMgrActor 生命周期与 100% Protobuf 围棋房间路由索引管理器。
 */
object GoRoomMgrActorManager : IService {
    private val actorManagerService: ActorManagerService
        get() = SingletonFactory.getInst(ActorManagerService::class.java)

    private val logger = KotlinLogging.logger {}

    private fun ensureState(actor: GoRoomMgrActor): GoRoomMgrActorState {
        if (!actor.hasState()) {
            actor.state = GoRoomMgrActorState()
        }
        return actor.state
    }

    /*
     功能：登记围棋房间与参赛玩家的路由，用于断线重连。
     */
    fun handleGoRoomRouteRegister(
        actor: GoRoomMgrActor,
        request: GoRoomMgrRegisterAsk,
    ): GoRoomMgrRegisterAnswer {
        val state = ensureState(actor)
        val roomRoute = GoRoomRouteInfo(request.roomId, NodeId(request.roomNodeId), request.playerIdsList)
        state.roomId2RoomRouteInfoMap[request.roomId] = roomRoute
        for (playerId in request.playerIdsList) {
            state.playerId2RoomIdMap[playerId] = request.roomId
        }
        logger.info { "登记围棋房间路由: roomId=${request.roomId}, roomNode=${request.roomNodeId}, players=${request.playerIdsList}" }
        return GoRoomMgrRegisterAnswer.newBuilder().setOk(true).build()
    }

    /*
     功能：清除已结束围棋房间的玩家路由。
     */
    fun handleGoRoomRouteRemove(
        actor: GoRoomMgrActor,
        request: CenterGoRoomFinishedAsk,
    ): CenterGoRoomFinishedAnswer {
        val state = ensureState(actor)
        val removedRoomRoute = state.roomId2RoomRouteInfoMap.remove(request.roomId)
        val playerIdsToRemove = removedRoomRoute?.playerIds ?: request.playerIdsList
        for (playerId in playerIdsToRemove) {
            if (state.playerId2RoomIdMap[playerId] == request.roomId) {
                state.playerId2RoomIdMap.remove(playerId)
            }
        }
        logger.info { "清理终局围棋房间路由: roomId=${request.roomId}, players=$playerIdsToRemove" }
        return CenterGoRoomFinishedAnswer.newBuilder().setOk(true).build()
    }

    /*
     功能：按玩家 ID 查询未结束围棋对局的房间及 Room 节点。
     */
    fun handleGoRoomRouteQueryPlayer(
        actor: GoRoomMgrActor,
        request: GoRoomMgrQueryPlayerAsk,
    ): GoRoomMgrQueryPlayerAnswer {
        val state = ensureState(actor)
        val roomId = state.playerId2RoomIdMap[request.playerId]
        val roomRoute = if (roomId != null) {
            state.roomId2RoomRouteInfoMap[roomId]
        } else {
            null
        }
        return if (roomRoute == null) {
            GoRoomMgrQueryPlayerAnswer.newBuilder().setInRoom(false).build()
        } else {
            GoRoomMgrQueryPlayerAnswer.newBuilder()
                .setInRoom(true)
                .setRoomId(roomRoute.roomId)
                .setRoomNodeId(roomRoute.roomNodeId.id)
                .build()
        }
    }

    /*
     功能：使用 Protobuf 登记新建围棋对局房间路由。
     */
    suspend fun callGoRoomMgrActorRegisterRoom(request: GoRoomMgrRegisterAsk): GoRoomMgrRegisterAnswer {
        return actorManagerService.callProto(GoRoomMgrActorId, request)
            ?: GoRoomMgrRegisterAnswer.newBuilder().setOk(false).build()
    }

    /*
     功能：使用 Protobuf 清理终局围棋房间路由。
     */
    suspend fun callGoRoomMgrActorFinishRoom(request: CenterGoRoomFinishedAsk): CenterGoRoomFinishedAnswer {
        return actorManagerService.callProto(GoRoomMgrActorId, request)
            ?: CenterGoRoomFinishedAnswer.newBuilder().setOk(false).build()
    }

    /*
     功能：使用 Protobuf 查询玩家当前活跃围棋房间路由。
     */
    suspend fun callGoRoomMgrActorQueryPlayerRoom(request: GoRoomMgrQueryPlayerAsk): GoRoomMgrQueryPlayerAnswer {
        return actorManagerService.callProto(GoRoomMgrActorId, request)
            ?: GoRoomMgrQueryPlayerAnswer.newBuilder().setInRoom(false).build()
    }
}
