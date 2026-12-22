package game.center.modules.goroommgr

import game.center.modules.goroommgr.actor.GoRoomMgrActor
import game.center.modules.goroommgr.manager.GoRoomMgrActorManager
import game.common.service.IService
import game.common.service.SingletonFactory
import game.rpc.proto.CenterGoRoomFinishedAnswer
import game.rpc.proto.CenterGoRoomFinishedAsk
import game.rpc.proto.GoRoomMgrQueryPlayerAnswer
import game.rpc.proto.GoRoomMgrQueryPlayerAsk
import game.rpc.proto.GoRoomMgrRegisterAnswer
import game.rpc.proto.GoRoomMgrRegisterAsk

/*
 功能：Center 围棋纯内存房间路由领域的唯一对外服务入口（全 Protobuf 通信）。
 */
object GoRoomRouteService : IService {
    private val goRoomMgrActorManager: GoRoomMgrActorManager
        get() = SingletonFactory.getInst(GoRoomMgrActorManager::class.java)

    /*
     功能：登记新建围棋对局房间的路由索引。
     */
    suspend fun callGoRoomMgrActorRegisterRoom(request: GoRoomMgrRegisterAsk): GoRoomMgrRegisterAnswer {
        return goRoomMgrActorManager.callGoRoomMgrActorRegisterRoom(request)
    }

    /*
     功能：终局清理围棋房间路由索引。
     */
    suspend fun callGoRoomMgrActorFinishRoom(request: CenterGoRoomFinishedAsk): CenterGoRoomFinishedAnswer {
        return goRoomMgrActorManager.callGoRoomMgrActorFinishRoom(request)
    }

    /*
     功能：查询玩家是否处于未结束围棋房间及其所在 Room 节点。
     */
    suspend fun callGoRoomMgrActorQueryPlayerRoom(request: GoRoomMgrQueryPlayerAsk): GoRoomMgrQueryPlayerAnswer {
        return goRoomMgrActorManager.callGoRoomMgrActorQueryPlayerRoom(request)
    }

    /*
     功能：登记围棋房间与参赛玩家的路由，用于断线重连。
     */
    fun handleGoRoomRouteRegister(
        actor: GoRoomMgrActor,
        request: GoRoomMgrRegisterAsk,
    ): GoRoomMgrRegisterAnswer {
        return goRoomMgrActorManager.handleGoRoomRouteRegister(actor, request)
    }

    /*
     功能：按玩家 ID 查询未结束围棋对局的房间及 Room 节点。
     */
    fun handleGoRoomRouteQueryPlayer(
        actor: GoRoomMgrActor,
        request: GoRoomMgrQueryPlayerAsk,
    ): GoRoomMgrQueryPlayerAnswer {
        return goRoomMgrActorManager.handleGoRoomRouteQueryPlayer(actor, request)
    }

    /*
     功能：清除已结束围棋房间的玩家路由。
     */
    fun handleGoRoomRouteRemove(
        actor: GoRoomMgrActor,
        request: CenterGoRoomFinishedAsk,
    ): CenterGoRoomFinishedAnswer {
        return goRoomMgrActorManager.handleGoRoomRouteRemove(actor, request)
    }
}
