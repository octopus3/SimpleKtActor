package game.center.modules.actorHandler

import game.center.modules.goroommgr.GoRoomRouteService
import game.center.modules.goroommgr.actor.GoRoomMgrActorId
import game.center.modules.goroommgr.actor.GoRoomMgrActorState
import game.common.actor.ActorManagerService
import game.common.service.IActorHandler
import game.common.service.SingletonFactory
import game.rpc.proto.CenterGoRoomFinishedAnswer
import game.rpc.proto.CenterGoRoomFinishedAsk
import game.rpc.proto.GoRoomMgrQueryPlayerAnswer
import game.rpc.proto.GoRoomMgrQueryPlayerAsk
import game.rpc.proto.GoRoomMgrRegisterAnswer
import game.rpc.proto.GoRoomMgrRegisterAsk

/*
 功能：GoRoomMgrActor 的消息注册入口。
 */
class GoRoomMgrActorHandler : IActorHandler {
    private val goRoomRouteService: GoRoomRouteService
        get() = SingletonFactory.getInst(GoRoomRouteService::class.java)

    private val actorManagerService: ActorManagerService
        get() = SingletonFactory.getInst(ActorManagerService::class.java)

    override fun registerHandlers() {
        actorManagerService.serve<GoRoomMgrActorId, GoRoomMgrActorState> {

            /*******************非玩家请求*******************/

            //功能：（Center.GoMatchActor -> Center.GoRoomMgrActor）记录围棋房间所在节点及两名玩家的房间归属。
            protoRequestSpawn<GoRoomMgrRegisterAsk, GoRoomMgrRegisterAnswer> { actor ->
                goRoomRouteService.handleGoRoomRouteRegister(actor, this)
            }

            //功能：（Room.GoRoomActor -> Center.GoRoomMgrActor）删除已结束围棋房间的路由，并清理仍指向该房间的玩家索引。
            protoRequestSpawn<CenterGoRoomFinishedAsk, CenterGoRoomFinishedAnswer> { actor ->
                goRoomRouteService.handleGoRoomRouteRemove(actor, this)
            }

            //功能：（Game.PlayerActor -> Center.CenterRpcImpl.playerOnline -> Center.GoRoomMgrActor，或跨玩法匹配/进房互斥查询）查询玩家是否有未结束的围棋对局，返回房间 ID 和 Room 节点供重连或互斥检查。
            protoRequestSpawn<GoRoomMgrQueryPlayerAsk, GoRoomMgrQueryPlayerAnswer> { actor ->
                goRoomRouteService.handleGoRoomRouteQueryPlayer(actor, this)
            }
        }
    }
}
