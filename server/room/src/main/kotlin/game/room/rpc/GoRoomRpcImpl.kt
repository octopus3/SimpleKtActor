package game.room.rpc

import game.common.service.IService
import game.common.service.SingletonFactory
import game.room.modules.go.GoRoomService
import game.rpc.proto.GoRoomChatHistoryAnswer
import game.rpc.proto.GoRoomChatHistoryAsk
import game.rpc.proto.GoRoomChatSendAnswer
import game.rpc.proto.GoRoomChatSendAsk
import game.rpc.proto.GoRoomCountingAnswer
import game.rpc.proto.GoRoomCountingAsk
import game.rpc.proto.GoRoomCountingRespondAnswer
import game.rpc.proto.GoRoomCountingRespondAsk
import game.rpc.proto.GoRoomUndoAnswer
import game.rpc.proto.GoRoomUndoAsk
import game.rpc.proto.GoRoomUndoRespondAnswer
import game.rpc.proto.GoRoomUndoRespondAsk
import game.rpc.proto.GoRoomCreateAnswer
import game.rpc.proto.GoRoomCreateAsk
import game.rpc.proto.GoRoomDrawAgreeAnswer
import game.rpc.proto.GoRoomDrawAgreeAsk
import game.rpc.proto.GoRoomDrawDisagreeAnswer
import game.rpc.proto.GoRoomDrawDisagreeAsk
import game.rpc.proto.GoRoomDrawOfferAnswer
import game.rpc.proto.GoRoomDrawOfferAsk
import game.rpc.proto.GoRoomMoveAnswer
import game.rpc.proto.GoRoomMoveAsk
import game.rpc.proto.GoRoomPassAnswer
import game.rpc.proto.GoRoomPassAsk
import game.rpc.proto.GoRoomPlayerOfflineAnswer
import game.rpc.proto.GoRoomPlayerOfflineAsk
import game.rpc.proto.GoRoomPlayerReconnectAnswer
import game.rpc.proto.GoRoomPlayerReconnectAsk
import game.rpc.proto.GoRoomResignAnswer
import game.rpc.proto.GoRoomResignAsk
import game.rpc.proto.GoRoomRpcServiceGrpcKt
import game.rpc.proto.GoRoomSituationAnswer
import game.rpc.proto.GoRoomSituationAsk

/*
 功能：Room 节点围棋玩法 gRPC 服务端实现，零 Bean 转换直接透传 Protobuf 至 GoRoomService。
 */
class GoRoomRpcImpl : GoRoomRpcServiceGrpcKt.GoRoomRpcServiceCoroutineImplBase(), IService {
    private val goRoomService: GoRoomService
        get() = SingletonFactory.getInst(GoRoomService::class.java)

    /*
     功能：受理 Center 建房请求，创建纯内存双人围棋房间 Actor。
     */
    override suspend fun createGoRoom(request: GoRoomCreateAsk): GoRoomCreateAnswer {
        return goRoomService.callGoRoomActorCreate(request)
    }

    /*
     功能：受理围棋玩家断线重连请求，更新最新 Game 节点并下发全量房间快照。
     */
    override suspend fun playerReconnect(request: GoRoomPlayerReconnectAsk): GoRoomPlayerReconnectAnswer {
        return goRoomService.callGoRoomActorPlayerReconnect(request)
    }

    /*
     功能：受理围棋玩家断线通知，标记离线并通知对手。
     */
    override suspend fun playerOffline(request: GoRoomPlayerOfflineAsk): GoRoomPlayerOfflineAnswer {
        return goRoomService.callGoRoomActorPlayerOffline(request)
    }

    /*
     功能：受理围棋玩家落子请求。
     */
    override suspend fun goMove(request: GoRoomMoveAsk): GoRoomMoveAnswer {
        return goRoomService.callGoRoomActorMove(request)
    }

    /*
     功能：受理围棋玩家虚着请求。
     */
    override suspend fun goPass(request: GoRoomPassAsk): GoRoomPassAnswer {
        return goRoomService.callGoRoomActorPass(request)
    }

    /*
     功能：受理围棋玩家认输请求并触发终局结算。
     */
    override suspend fun goResign(request: GoRoomResignAsk): GoRoomResignAnswer {
        return goRoomService.callGoRoomActorResign(request)
    }

    /*
     功能：受理围棋玩家发起求和请求。
     */
    override suspend fun goDrawOffer(request: GoRoomDrawOfferAsk): GoRoomDrawOfferAnswer {
        return goRoomService.callGoRoomActorDrawOffer(request)
    }

    /*
     功能：受理围棋玩家同意求和请求。
     */
    override suspend fun goDrawAgree(request: GoRoomDrawAgreeAsk): GoRoomDrawAgreeAnswer {
        return goRoomService.callGoRoomActorDrawAgree(request)
    }

    /*
     功能：受理围棋玩家拒绝求和请求。
     */
    override suspend fun goDrawDisagree(request: GoRoomDrawDisagreeAsk): GoRoomDrawDisagreeAnswer {
        return goRoomService.callGoRoomActorDrawDisagree(request)
    }

    /*
     功能：受理围棋玩家申请数子请求。
     */
    override suspend fun goCounting(request: GoRoomCountingAsk): GoRoomCountingAnswer {
        return goRoomService.callGoRoomActorCounting(request)
    }

    /*
     功能：受理围棋玩家回应数子结果请求。
     */
    override suspend fun goCountingRespond(request: GoRoomCountingRespondAsk): GoRoomCountingRespondAnswer {
        return goRoomService.callGoRoomActorCountingRespond(request)
    }

    /*
     功能：受理围棋玩家申请悔棋请求。
     */
    override suspend fun goUndo(request: GoRoomUndoAsk): GoRoomUndoAnswer {
        return goRoomService.callGoRoomActorUndo(request)
    }

    /*
     功能：受理围棋玩家回应悔棋申请请求。
     */
    override suspend fun goUndoRespond(request: GoRoomUndoRespondAsk): GoRoomUndoRespondAnswer {
        return goRoomService.callGoRoomActorUndoRespond(request)
    }

    /*
     功能：受理围棋玩家形势判断请求（读取棋盘快照后在 Actor 外查询 KataGo）。
     */
    override suspend fun goSituation(request: GoRoomSituationAsk): GoRoomSituationAnswer {
        return goRoomService.callGoRoomSituation(request)
    }

    /*
     功能：受理读取围棋房间近期聊天历史请求。
     */
    override suspend fun goRoomChatHistory(request: GoRoomChatHistoryAsk): GoRoomChatHistoryAnswer {
        return goRoomService.callGoRoomActorChatHistory(request)
    }

    /*
     功能：受理发送围棋房间聊天消息请求并广播双方。
     */
    override suspend fun goRoomChatSend(request: GoRoomChatSendAsk): GoRoomChatSendAnswer {
        return goRoomService.callGoRoomActorChatSend(request)
    }
}
