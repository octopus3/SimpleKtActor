package game.game.modules.go.manager

import game.common.rpc.Cluster
import game.common.service.IService
import game.common.service.SingletonFactory
import game.game.modules.player.PlayerService
import game.game.modules.player.model.Player
import game.proto.ChatChannel
import game.proto.ChatHistoryResp
import game.proto.ChatSendReq
import game.proto.ChatSendResp
import game.proto.ErrorCode
import game.proto.GameType
import game.proto.GoCountingResp
import game.proto.GoCountingRespondReq
import game.proto.GoCountingRespondResp
import game.proto.GoDrawAgreeResp
import game.proto.GoDrawDisagreeResp
import game.proto.GoDrawResp
import game.proto.GoMoveReq
import game.proto.GoMoveResp
import game.proto.GoPassResp
import game.proto.GoResignResp
import game.proto.GoSituationResp
import game.proto.GoUndoResp
import game.proto.GoUndoRespondReq
import game.proto.GoUndoRespondResp
import game.rpc.proto.GoRoomChatHistoryAsk
import game.rpc.proto.GoRoomChatSendAsk
import game.rpc.proto.GoRoomCountingAsk
import game.rpc.proto.GoRoomCountingRespondAsk
import game.rpc.proto.GoRoomDrawAgreeAsk
import game.rpc.proto.GoRoomDrawDisagreeAsk
import game.rpc.proto.GoRoomDrawOfferAsk
import game.rpc.proto.GoRoomMoveAsk
import game.rpc.proto.GoRoomPassAsk
import game.rpc.proto.GoRoomUndoAsk
import game.rpc.proto.GoRoomUndoRespondAsk
import game.rpc.proto.GoRoomResignAsk
import game.rpc.proto.GoRoomRpcServiceGrpcKt.GoRoomRpcServiceCoroutineStub
import game.rpc.proto.GoRoomSituationAsk

/*
 功能：Game 侧围棋对局操作与房间聊天转发管理器，把 Room 返回的 Resp 直接回给客户端。
 */
object GoRoomProxyManager : IService {
    private val playerService: PlayerService
        get() = SingletonFactory.getInst(PlayerService::class.java)

    /*
     功能：转发落子请求至当前围棋房间。
     */
    suspend fun handleGoMove(player: Player, request: GoMoveReq) {
        val response = callCurrentGoRoom(player) { roomId ->
            goMove(
                GoRoomMoveAsk.newBuilder()
                    .setPlayerId(player.playerId)
                    .setRoomId(roomId)
                    .setRequest(request)
                    .build(),
            )
        }?.response ?: GoMoveResp.newBuilder().setCode(ErrorCode.GoRoomNotFound).build()
        playerService.postToClient(player, response)
    }

    /*
     功能：转发虚着请求至当前围棋房间。
     */
    suspend fun handleGoPass(player: Player) {
        val response = callCurrentGoRoom(player) { roomId ->
            goPass(
                GoRoomPassAsk.newBuilder()
                    .setPlayerId(player.playerId)
                    .setRoomId(roomId)
                    .build(),
            )
        }?.response ?: GoPassResp.newBuilder().setCode(ErrorCode.GoRoomNotFound).build()
        playerService.postToClient(player, response)
    }

    /*
     功能：转发认输请求至当前围棋房间。
     */
    suspend fun handleGoResign(player: Player) {
        val response = callCurrentGoRoom(player) { roomId ->
            goResign(
                GoRoomResignAsk.newBuilder()
                    .setPlayerId(player.playerId)
                    .setRoomId(roomId)
                    .build(),
            )
        }?.response ?: GoResignResp.newBuilder().setCode(ErrorCode.GoRoomNotFound).build()
        playerService.postToClient(player, response)
    }

    /*
     功能：转发发起求和请求至当前围棋房间。
     */
    suspend fun handleGoDraw(player: Player) {
        val response = callCurrentGoRoom(player) { roomId ->
            goDrawOffer(
                GoRoomDrawOfferAsk.newBuilder()
                    .setPlayerId(player.playerId)
                    .setRoomId(roomId)
                    .build(),
            )
        }?.response ?: GoDrawResp.newBuilder().setCode(ErrorCode.GoRoomNotFound).build()
        playerService.postToClient(player, response)
    }

    /*
     功能：转发同意求和请求至当前围棋房间。
     */
    suspend fun handleGoDrawAgree(player: Player) {
        val response = callCurrentGoRoom(player) { roomId ->
            goDrawAgree(
                GoRoomDrawAgreeAsk.newBuilder()
                    .setPlayerId(player.playerId)
                    .setRoomId(roomId)
                    .build(),
            )
        }?.response ?: GoDrawAgreeResp.newBuilder().setCode(ErrorCode.GoRoomNotFound).build()
        playerService.postToClient(player, response)
    }

    /*
     功能：转发拒绝求和请求至当前围棋房间。
     */
    suspend fun handleGoDrawDisagree(player: Player) {
        val response = callCurrentGoRoom(player) { roomId ->
            goDrawDisagree(
                GoRoomDrawDisagreeAsk.newBuilder()
                    .setPlayerId(player.playerId)
                    .setRoomId(roomId)
                    .build(),
            )
        }?.response ?: GoDrawDisagreeResp.newBuilder().setCode(ErrorCode.GoRoomNotFound).build()
        playerService.postToClient(player, response)
    }

    /*
     功能：转发申请数子请求至当前围棋房间。
     */
    suspend fun handleGoCounting(player: Player) {
        val response = callCurrentGoRoom(player) { roomId ->
            goCounting(
                GoRoomCountingAsk.newBuilder()
                    .setPlayerId(player.playerId)
                    .setRoomId(roomId)
                    .build(),
            )
        }?.response ?: GoCountingResp.newBuilder().setCode(ErrorCode.GoRoomNotFound).build()
        playerService.postToClient(player, response)
    }

    /*
     功能：转发同意或拒绝数子结果请求至当前围棋房间。
     */
    suspend fun handleGoCountingRespond(player: Player, request: GoCountingRespondReq) {
        val response = callCurrentGoRoom(player) { roomId ->
            goCountingRespond(
                GoRoomCountingRespondAsk.newBuilder()
                    .setPlayerId(player.playerId)
                    .setRoomId(roomId)
                    .setRequest(request)
                    .build(),
            )
        }?.response ?: GoCountingRespondResp.newBuilder().setCode(ErrorCode.GoRoomNotFound).build()
        playerService.postToClient(player, response)
    }

    /*
     功能：转发申请悔棋请求至当前围棋房间。
     */
    suspend fun handleGoUndo(player: Player) {
        val response = callCurrentGoRoom(player) { roomId ->
            goUndo(
                GoRoomUndoAsk.newBuilder()
                    .setPlayerId(player.playerId)
                    .setRoomId(roomId)
                    .build(),
            )
        }?.response ?: GoUndoResp.newBuilder().setCode(ErrorCode.GoRoomNotFound).build()
        playerService.postToClient(player, response)
    }

    /*
     功能：转发同意或拒绝悔棋请求至当前围棋房间。
     */
    suspend fun handleGoUndoRespond(player: Player, request: GoUndoRespondReq) {
        val response = callCurrentGoRoom(player) { roomId ->
            goUndoRespond(
                GoRoomUndoRespondAsk.newBuilder()
                    .setPlayerId(player.playerId)
                    .setRoomId(roomId)
                    .setRequest(request)
                    .build(),
            )
        }?.response ?: GoUndoRespondResp.newBuilder().setCode(ErrorCode.GoRoomNotFound).build()
        playerService.postToClient(player, response)
    }

    /*
     功能：转发形势判断请求至当前围棋房间，Room 超时或不可达时返回引擎不可用，由客户端退回本地估算。
     */
    suspend fun handleGoSituation(player: Player) {
        if (player.activeGameType != GameType.GameGo || player.roomId == null) {
            playerService.postToClient(player, GoSituationResp.newBuilder().setCode(ErrorCode.GoRoomNotFound).build())
            return
        }
        val response = callCurrentGoRoom(player) { roomId ->
            goSituation(
                GoRoomSituationAsk.newBuilder()
                    .setPlayerId(player.playerId)
                    .setRoomId(roomId)
                    .build(),
            )
        }?.response ?: GoSituationResp.newBuilder().setCode(ErrorCode.GoSituationUnavailable).build()
        playerService.postToClient(player, response)
    }

    /*
     功能：读取当前围棋房间的聊天历史。
     */
    suspend fun handleGoRoomChatHistory(player: Player) {
        val response = callCurrentGoRoom(player) { roomId ->
            goRoomChatHistory(
                GoRoomChatHistoryAsk.newBuilder()
                    .setPlayerId(player.playerId)
                    .setRoomId(roomId)
                    .build(),
            )
        }?.response ?: ChatHistoryResp.newBuilder().setCode(ErrorCode.ChatNotInRoom).setChannel(ChatChannel.ChatRoom).build()
        playerService.postToClient(player, response)
    }

    /*
     功能：向当前围棋房间发送聊天消息。
     */
    suspend fun handleGoRoomChatSend(player: Player, request: ChatSendReq) {
        val response = callCurrentGoRoom(player) { roomId ->
            goRoomChatSend(
                GoRoomChatSendAsk.newBuilder()
                    .setPlayerId(player.playerId)
                    .setRoomId(roomId)
                    .setRequest(request)
                    .build(),
            )
        }?.response ?: ChatSendResp.newBuilder().setCode(ErrorCode.ChatNotInRoom).build()
        playerService.postToClient(player, response)
    }

    private suspend fun <R> callCurrentGoRoom(
        player: Player,
        call: suspend GoRoomRpcServiceCoroutineStub.(Long) -> R,
    ): R? {
        if (player.activeGameType != GameType.GameGo) {
            return null
        }
        val roomId = player.roomId ?: return null
        val roomNodeId = player.roomNodeId ?: return null
        return Cluster.callGoRoom(roomNodeId) { stub -> stub.call(roomId) }
    }
}
