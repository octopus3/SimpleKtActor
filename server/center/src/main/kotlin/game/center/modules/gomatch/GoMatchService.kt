package game.center.modules.gomatch

import game.center.modules.gomatch.actor.GoMatchActor
import game.center.modules.gomatch.manager.GoMatchActorManager
import game.common.service.IService
import game.common.service.SingletonFactory
import game.rpc.proto.CenterCancelGoMatchAnswer
import game.rpc.proto.CenterCancelGoMatchAsk
import game.rpc.proto.CenterJoinGoMatchAnswer
import game.rpc.proto.CenterJoinGoMatchAsk
import game.rpc.proto.GoMatchAiFillAnswer
import game.rpc.proto.GoMatchAiFillAsk

/*
 功能：Center 围棋匹配领域的唯一对外服务入口（全 Protobuf 通信）。
 */
object GoMatchService : IService {
    private val goMatchActorManager: GoMatchActorManager
        get() = SingletonFactory.getInst(GoMatchActorManager::class.java)

    /*
     功能：受理玩家加入围棋匹配队列。
     */
    suspend fun callGoMatchActorJoinMatch(request: CenterJoinGoMatchAsk): CenterJoinGoMatchAnswer {
        return goMatchActorManager.callGoMatchActorJoinMatch(request)
    }

    /*
     功能：受理玩家取消围棋匹配或离线自动移出队列。
     */
    suspend fun callGoMatchActorCancelMatch(request: CenterCancelGoMatchAsk): CenterCancelGoMatchAnswer {
        return goMatchActorManager.callGoMatchActorCancelMatch(request)
    }

    /*
     功能：将玩家移出围棋匹配队列，返回实际移除结果供 Game 判定退款。
     */
    fun handleGoMatchCancelQueue(
        actor: GoMatchActor,
        request: CenterCancelGoMatchAsk,
    ): CenterCancelGoMatchAnswer {
        return goMatchActorManager.handleGoMatchCancelQueue(actor, request)
    }

    /*
     功能：将玩家加入围棋全局匹配队列并尝试配对。
     */
    suspend fun handleGoMatchJoinQueue(
        actor: GoMatchActor,
        request: CenterJoinGoMatchAsk,
    ): CenterJoinGoMatchAnswer {
        return goMatchActorManager.handleGoMatchJoinQueue(actor, request)
    }

    /*
     功能：匹配等待超时到点，为仍在排队的玩家补 KataGo 人机棋手开局。
     */
    suspend fun handleGoMatchAiFill(actor: GoMatchActor, request: GoMatchAiFillAsk): GoMatchAiFillAnswer {
        return goMatchActorManager.handleGoMatchAiFill(actor, request)
    }
}
