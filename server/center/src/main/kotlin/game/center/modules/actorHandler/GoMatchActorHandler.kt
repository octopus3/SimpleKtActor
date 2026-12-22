package game.center.modules.actorHandler

import game.center.modules.gomatch.GoMatchService
import game.center.modules.gomatch.actor.GoMatchActorId
import game.center.modules.gomatch.actor.GoMatchActorState
import game.common.actor.ActorManagerService
import game.common.service.IActorHandler
import game.common.service.SingletonFactory
import game.rpc.proto.CenterCancelGoMatchAnswer
import game.rpc.proto.CenterCancelGoMatchAsk
import game.rpc.proto.CenterJoinGoMatchAnswer
import game.rpc.proto.CenterJoinGoMatchAsk
import game.rpc.proto.GoMatchAiFillAnswer
import game.rpc.proto.GoMatchAiFillAsk

/*
 功能：GoMatchActor 的消息注册入口。
 */
class GoMatchActorHandler : IActorHandler {
    private val goMatchService: GoMatchService
        get() = SingletonFactory.getInst(GoMatchService::class.java)

    private val actorManagerService: ActorManagerService
        get() = SingletonFactory.getInst(ActorManagerService::class.java)

    override fun registerHandlers() {
        actorManagerService.serve<GoMatchActorId, GoMatchActorState> {

            /*******************玩家请求*******************/

            //功能：（Game.PlayerActor -> Center.GoMatchActor）将玩家加入围棋匹配队列，有合适对手时发起建房。
            protoRequestSpawn<CenterJoinGoMatchAsk, CenterJoinGoMatchAnswer> { actor ->
                goMatchService.handleGoMatchJoinQueue(actor, this)
            }

            //功能：（主动取消由 Game.PlayerActor -> Center.GoMatchActor；离线由 Game.PlayerActor -> Center.CenterRpcImpl.playerOffline -> Center.GoMatchActor）玩家主动取消匹配或 Center 收到下线通知时移除围棋排队记录，返回是否移除成功。
            protoRequestSpawn<CenterCancelGoMatchAsk, CenterCancelGoMatchAnswer> { actor ->
                goMatchService.handleGoMatchCancelQueue(actor, this)
            }

            /*******************非玩家请求*******************/

            //功能：（Center.GoMatchActorManager 等待倒计时 -> Center.GoMatchActor）匹配超时仍在排队时补 KataGo 人机棋手开局。
            protoRequestSpawn<GoMatchAiFillAsk, GoMatchAiFillAnswer> { actor ->
                goMatchService.handleGoMatchAiFill(actor, this)
            }
        }
    }
}
