package game.room.modules.go.manager

import game.common.actor.ActorManagerService
import game.common.service.IService
import game.common.service.SingletonFactory
import game.proto.ChatChannel
import game.proto.ChatHistoryResp
import game.proto.ChatSendResp
import game.proto.ErrorCode
import game.proto.GoCountingResp
import game.proto.GoCountingRespondResp
import game.proto.GoDrawAgreeResp
import game.proto.GoDrawDisagreeResp
import game.proto.GoDrawResp
import game.proto.GoMoveResp
import game.proto.GoPassResp
import game.proto.GoUndoResp
import game.proto.GoUndoRespondResp
import game.proto.GoResignResp
import game.room.modules.go.actor.GoRoomActorId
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
import game.rpc.proto.GoRoomShutdownAsk

/*
 功能：GoRoomActor 生命周期与 Protobuf 邮箱投递管理器，房间不存在时返回对应的业务错误回包。
 */
object GoRoomActorManager : IService {
    private val actorManagerService: ActorManagerService
        get() = SingletonFactory.getInst(ActorManagerService::class.java)

    /*
     功能：透传 GoRoomCreateAsk 创建新围棋对局房间。
     */
    suspend fun callGoRoomActorCreate(request: GoRoomCreateAsk): GoRoomCreateAnswer {
        return actorManagerService.callProto(GoRoomActorId(request.roomId), request)
            ?: GoRoomCreateAnswer.newBuilder().setOk(false).setMessage("创建围棋房间失败").build()
    }

    /*
     功能：透传 GoRoomPlayerReconnectAsk 恢复围棋房间连接。
     */
    suspend fun callGoRoomActorPlayerReconnect(request: GoRoomPlayerReconnectAsk): GoRoomPlayerReconnectAnswer {
        return actorManagerService.callProto(GoRoomActorId(request.roomId), request)
            ?: GoRoomPlayerReconnectAnswer.newBuilder().setOk(false).setCode(ErrorCode.GoRoomNotFound).build()
    }

    /*
     功能：透传 GoRoomPlayerOfflineAsk 标记围棋房间内玩家离线。
     */
    suspend fun callGoRoomActorPlayerOffline(request: GoRoomPlayerOfflineAsk): GoRoomPlayerOfflineAnswer {
        return actorManagerService.callProto(GoRoomActorId(request.roomId), request)
            ?: GoRoomPlayerOfflineAnswer.newBuilder().setOk(false).setCode(ErrorCode.GoRoomNotFound).build()
    }

    /*
     功能：将落子交给 GoRoomActor 串行处理。
     */
    suspend fun callGoRoomActorMove(request: GoRoomMoveAsk): GoRoomMoveAnswer {
        return actorManagerService.callProto(GoRoomActorId(request.roomId), request)
            ?: GoRoomMoveAnswer.newBuilder()
                .setResponse(GoMoveResp.newBuilder().setCode(ErrorCode.GoRoomNotFound))
                .build()
    }

    /*
     功能：将虚着交给 GoRoomActor 串行处理。
     */
    suspend fun callGoRoomActorPass(request: GoRoomPassAsk): GoRoomPassAnswer {
        return actorManagerService.callProto(GoRoomActorId(request.roomId), request)
            ?: GoRoomPassAnswer.newBuilder()
                .setResponse(GoPassResp.newBuilder().setCode(ErrorCode.GoRoomNotFound))
                .build()
    }

    /*
     功能：将认输交给 GoRoomActor 串行处理。
     */
    suspend fun callGoRoomActorResign(request: GoRoomResignAsk): GoRoomResignAnswer {
        return actorManagerService.callProto(GoRoomActorId(request.roomId), request)
            ?: GoRoomResignAnswer.newBuilder()
                .setResponse(GoResignResp.newBuilder().setCode(ErrorCode.GoRoomNotFound))
                .build()
    }

    /*
     功能：将发起求和交给 GoRoomActor 串行处理。
     */
    suspend fun callGoRoomActorDrawOffer(request: GoRoomDrawOfferAsk): GoRoomDrawOfferAnswer {
        return actorManagerService.callProto(GoRoomActorId(request.roomId), request)
            ?: GoRoomDrawOfferAnswer.newBuilder()
                .setResponse(GoDrawResp.newBuilder().setCode(ErrorCode.GoRoomNotFound))
                .build()
    }

    /*
     功能：将同意求和交给 GoRoomActor 串行处理。
     */
    suspend fun callGoRoomActorDrawAgree(request: GoRoomDrawAgreeAsk): GoRoomDrawAgreeAnswer {
        return actorManagerService.callProto(GoRoomActorId(request.roomId), request)
            ?: GoRoomDrawAgreeAnswer.newBuilder()
                .setResponse(GoDrawAgreeResp.newBuilder().setCode(ErrorCode.GoRoomNotFound))
                .build()
    }

    /*
     功能：将拒绝求和交给 GoRoomActor 串行处理。
     */
    suspend fun callGoRoomActorDrawDisagree(request: GoRoomDrawDisagreeAsk): GoRoomDrawDisagreeAnswer {
        return actorManagerService.callProto(GoRoomActorId(request.roomId), request)
            ?: GoRoomDrawDisagreeAnswer.newBuilder()
                .setResponse(GoDrawDisagreeResp.newBuilder().setCode(ErrorCode.GoRoomNotFound))
                .build()
    }

    /*
     功能：将申请数子交给 GoRoomActor 串行处理。
     */
    suspend fun callGoRoomActorCounting(request: GoRoomCountingAsk): GoRoomCountingAnswer {
        return actorManagerService.callProto(GoRoomActorId(request.roomId), request)
            ?: GoRoomCountingAnswer.newBuilder()
                .setResponse(GoCountingResp.newBuilder().setCode(ErrorCode.GoRoomNotFound))
                .build()
    }

    /*
     功能：将回应数子结果交给 GoRoomActor 串行处理。
     */
    suspend fun callGoRoomActorCountingRespond(request: GoRoomCountingRespondAsk): GoRoomCountingRespondAnswer {
        return actorManagerService.callProto(GoRoomActorId(request.roomId), request)
            ?: GoRoomCountingRespondAnswer.newBuilder()
                .setResponse(GoCountingRespondResp.newBuilder().setCode(ErrorCode.GoRoomNotFound))
                .build()
    }

    /*
     功能：将申请悔棋交给 GoRoomActor 串行处理。
     */
    suspend fun callGoRoomActorUndo(request: GoRoomUndoAsk): GoRoomUndoAnswer {
        return actorManagerService.callProto(GoRoomActorId(request.roomId), request)
            ?: GoRoomUndoAnswer.newBuilder()
                .setResponse(GoUndoResp.newBuilder().setCode(ErrorCode.GoRoomNotFound))
                .build()
    }

    /*
     功能：将回应悔棋申请交给 GoRoomActor 串行处理。
     */
    suspend fun callGoRoomActorUndoRespond(request: GoRoomUndoRespondAsk): GoRoomUndoRespondAnswer {
        return actorManagerService.callProto(GoRoomActorId(request.roomId), request)
            ?: GoRoomUndoRespondAnswer.newBuilder()
                .setResponse(GoUndoRespondResp.newBuilder().setCode(ErrorCode.GoRoomNotFound))
                .build()
    }

    /*
     功能：将读取围棋房间聊天历史交给 GoRoomActor 串行处理。
     */
    suspend fun callGoRoomActorChatHistory(request: GoRoomChatHistoryAsk): GoRoomChatHistoryAnswer {
        return actorManagerService.callProto(GoRoomActorId(request.roomId), request)
            ?: GoRoomChatHistoryAnswer.newBuilder()
                .setResponse(ChatHistoryResp.newBuilder().setCode(ErrorCode.ChatNotInRoom).setChannel(ChatChannel.ChatRoom))
                .build()
    }

    /*
     功能：将发送围棋房间聊天消息交给 GoRoomActor 串行处理。
     */
    suspend fun callGoRoomActorChatSend(request: GoRoomChatSendAsk): GoRoomChatSendAnswer {
        return actorManagerService.callProto(GoRoomActorId(request.roomId), request)
            ?: GoRoomChatSendAnswer.newBuilder()
                .setResponse(ChatSendResp.newBuilder().setCode(ErrorCode.ChatNotInRoom))
                .build()
    }

    /*
     功能：停服时广播关闭本节点全部 GoRoomActor。
     */
    suspend fun callAllGoRoomActorShutdown() {
        actorManagerService.finalizeProto(
            GoRoomActorId::class,
            GoRoomShutdownAsk.newBuilder().setReason("房间服停服维护").build(),
        )
    }
}
