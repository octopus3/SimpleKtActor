package game.room.modules.go.manager

import com.google.protobuf.Message
import game.common.db.DbGoReplay
import game.common.db.model.GoRecordedMove
import game.common.db.model.GoReplayParticipant
import game.common.modules.chat.config.ChatConfigModule
import game.common.modules.go.GoReplayArchiveService
import game.common.modules.gomoku.config.GomokuConfigModule
import game.common.modules.id.IdService
import game.common.nacos.NodeId
import game.common.proto.ClientMsgProtocol
import game.common.rpc.Cluster
import game.common.service.IService
import game.common.service.SingletonFactory
import game.common.time.GameClock
import game.proto.ChatChannel
import game.proto.ChatHistoryResp
import game.proto.ChatMessage
import game.proto.ChatMessagePush
import game.proto.ChatSendReq
import game.proto.ChatSendResp
import game.proto.ErrorCode
import game.proto.GoDrawAgreeResp
import game.proto.GoDrawDisagreeResp
import game.proto.GoDrawOfferPush
import game.proto.GoDrawResp
import game.proto.GoDrawResultPush
import game.proto.GoFinishPush
import game.proto.GoFinishReason
import game.proto.GoMovePush
import game.proto.GoMoveReq
import game.proto.GoMoveResp
import game.proto.GoPassResp
import game.proto.GoPieceColor
import game.proto.GoPlayerSettle
import game.proto.GoPlayerStatusPush
import game.proto.GoResignResp
import game.proto.GoRoomSnapshotPush
import game.proto.GoUndoOfferPush
import game.proto.GoUndoResp
import game.proto.GoUndoRespondResp
import game.proto.GoUndoResultPush
import game.room.modules.go.actor.GoRoomActor
import game.room.modules.go.actor.GoRoomActorState
import game.room.modules.go.model.GoAreaScore
import game.room.modules.go.model.GoBoard
import game.room.modules.go.model.GoRoomPlayerState
import game.rpc.proto.CenterGoRoomFinishedAsk
import game.rpc.proto.GameGoSettleAsk
import game.rpc.proto.GamePushPlayerAsk
import game.rpc.proto.GoRoomCreateAnswer
import game.rpc.proto.GoRoomCreateAsk
import game.rpc.proto.GoRoomPlayerOfflineAnswer
import game.rpc.proto.GoRoomPlayerOfflineAsk
import game.rpc.proto.GoRoomPlayerReconnectAnswer
import game.rpc.proto.GoRoomPlayerReconnectAsk
import io.github.oshai.kotlinlogging.KotlinLogging
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlin.time.Instant

/*
 功能：围棋对局规则、断线重连快照恢复、房间聊天与终局结算管理器（豆子与积分沿用五子棋的全局配置）。
 */
object GoRoomGameManager : IService {
    // 黑贴目，计入白方得分（10 倍定点数，75 = 7.5 目，半目保证数子不会平局）
    const val KOMI_TENTHS = 75

    // 支持的棋盘尺寸
    private val supportedBoardSizeSet = setOf(9, 13, 19)

    // 未指定或不支持的棋盘尺寸时使用的默认值
    private const val DEFAULT_BOARD_SIZE = 19

    private val idService: IdService
        get() = SingletonFactory.getInst(IdService::class.java)

    private val goAiManager: GoAiManager
        get() = SingletonFactory.getInst(GoAiManager::class.java)

    private val goCountingManager: GoCountingManager
        get() = SingletonFactory.getInst(GoCountingManager::class.java)

    private val goReplayArchiveService: GoReplayArchiveService
        get() = SingletonFactory.getInst(GoReplayArchiveService::class.java)

    // 模块日志
    private val logger = KotlinLogging.logger {}

    /*
     功能：初始化新建围棋对局房间并向双方下发首帧全量棋盘快照。
     */
    fun handleCreate(actor: GoRoomActor, req: GoRoomCreateAsk): GoRoomCreateAnswer {
        if (req.playersList.size != 2) {
            actor.close()
            return GoRoomCreateAnswer.newBuilder().setOk(false).setMessage("房间必须恰好包含 2 名玩家").build()
        }
        val boardSize = if (req.boardSize in supportedBoardSizeSet) {
            req.boardSize
        } else {
            DEFAULT_BOARD_SIZE
        }

        val state = GoRoomActorState(roomId = actor.actorId.roomId, board = GoBoard(boardSize))
        for (initPlayer in req.playersList) {
            val roomPlayerState = GoRoomPlayerState(
                brief = initPlayer.brief,
                gameNodeId = if (initPlayer.isAi) null else NodeId(initPlayer.gameNodeId),
                color = initPlayer.color,
                online = true,
                isAi = initPlayer.isAi,
                aiProfile = initPlayer.aiProfile,
            )
            state.playerId2RoomPlayerStateMap[roomPlayerState.playerId] = roomPlayerState
        }
        actor.state = state

        val roomSnapshot = buildSnapshot(state)
        for (roomPlayer in state.playerId2RoomPlayerStateMap.values) {
            postGamePushToPlayer(roomPlayer, roomSnapshot)
        }
        goAiManager.scheduleAiTurnIfNeeded(state, KOMI_TENTHS / 10.0)
        logger.info { "GoRoomActor 创建完成: roomId=${state.roomId}, boardSize=$boardSize, players=${state.playerId2RoomPlayerStateMap.keys}" }
        return GoRoomCreateAnswer.newBuilder().setOk(true).build()
    }

    /*
     功能：处理围棋房间内玩家重连，刷新新 Game 节点并推送全量快照，通知对手其已上线。
     */
    fun handleReconnect(actor: GoRoomActor, req: GoRoomPlayerReconnectAsk): GoRoomPlayerReconnectAnswer {
        if (!actor.hasState() || actor.state.finished) {
            return GoRoomPlayerReconnectAnswer.newBuilder().setOk(false).setCode(ErrorCode.GoRoomNotFound).build()
        }
        val state = actor.state
        val roomPlayer = state.playerId2RoomPlayerStateMap[req.playerId]
            ?: return GoRoomPlayerReconnectAnswer.newBuilder().setOk(false).setCode(ErrorCode.GoRoomNotFound).build()

        roomPlayer.gameNodeId = NodeId(req.newGameNodeId)
        roomPlayer.brief = req.latestBrief
        roomPlayer.online = true
        postStatusToOpponent(state, req.playerId, online = true)
        postGamePushToPlayer(roomPlayer, buildSnapshot(state))
        logger.info { "玩家重连恢复围棋房间成功: roomId=${state.roomId}, playerId=${req.playerId}, newGame=${req.newGameNodeId}" }
        return GoRoomPlayerReconnectAnswer.newBuilder().setOk(true).setCode(ErrorCode.ErrOk).build()
    }

    /*
     功能：处理围棋房间内玩家离线（不判负、保留纯内存房间并通知对手）。
     */
    fun handleOffline(actor: GoRoomActor, req: GoRoomPlayerOfflineAsk): GoRoomPlayerOfflineAnswer {
        if (!actor.hasState() || actor.state.finished) {
            return GoRoomPlayerOfflineAnswer.newBuilder().setOk(false).setCode(ErrorCode.GoRoomNotFound).build()
        }
        val state = actor.state
        val roomPlayer = state.playerId2RoomPlayerStateMap[req.playerId]
            ?: return GoRoomPlayerOfflineAnswer.newBuilder().setOk(false).setCode(ErrorCode.GoRoomNotFound).build()

        roomPlayer.online = false
        postStatusToOpponent(state, req.playerId, online = false)
        logger.info { "围棋房间内玩家离线（不判负、保留纯内存房间）: roomId=${state.roomId}, playerId=${req.playerId}" }
        return GoRoomPlayerOfflineAnswer.newBuilder().setOk(true).setCode(ErrorCode.ErrOk).build()
    }

    /*
     功能：校验轮次与落子合法性（越界、占位、打劫、自杀），执行提子并广播落子结果。
     */
    fun handleGoMove(actor: GoRoomActor, playerId: Long, request: GoMoveReq): GoMoveResp {
        val state = actor.state
        if (state.finished) {
            return GoMoveResp.newBuilder().setCode(ErrorCode.GoGameAlreadyFinished).build()
        }
        if (state.isCountingInProgress()) {
            return GoMoveResp.newBuilder().setCode(ErrorCode.GoCountingPending).build()
        }
        val roomPlayer = state.playerId2RoomPlayerStateMap[playerId]
            ?: return GoMoveResp.newBuilder().setCode(ErrorCode.GoRoomNotFound).build()
        if (roomPlayer.color != state.currentTurn) {
            return GoMoveResp.newBuilder().setCode(ErrorCode.GoNotYourTurn).build()
        }
        val violation = state.board.checkPlace(request.x, request.y, roomPlayer.color)
        if (violation != null) {
            return GoMoveResp.newBuilder().setCode(violation.errorCode).build()
        }

        val capturedIndexList = state.board.place(request.x, request.y, roomPlayer.color, playerId)
        state.pendingDrawOfferBy = null
        state.pendingUndoOfferBy = null
        state.currentTurn = opponentColor(roomPlayer.color)
        broadcastMove(state, capturedIndexList)
        goAiManager.scheduleAiTurnIfNeeded(state, KOMI_TENTHS / 10.0)
        return GoMoveResp.newBuilder().setCode(ErrorCode.ErrOk).build()
    }

    /*
     功能：处理虚着，双方连续各虚着一次时进入数子流程（判定死子后按中国规则数子，待双方确认）。
     */
    fun handleGoPass(actor: GoRoomActor, playerId: Long): GoPassResp {
        val state = actor.state
        if (state.finished) {
            return GoPassResp.newBuilder().setCode(ErrorCode.GoGameAlreadyFinished).build()
        }
        if (state.isCountingInProgress()) {
            return GoPassResp.newBuilder().setCode(ErrorCode.GoCountingPending).build()
        }
        val roomPlayer = state.playerId2RoomPlayerStateMap[playerId]
            ?: return GoPassResp.newBuilder().setCode(ErrorCode.GoRoomNotFound).build()
        if (roomPlayer.color != state.currentTurn) {
            return GoPassResp.newBuilder().setCode(ErrorCode.GoNotYourTurn).build()
        }

        state.board.pass(roomPlayer.color, playerId)
        state.pendingDrawOfferBy = null
        state.pendingUndoOfferBy = null
        val countingTriggered = state.board.consecutivePasses >= 2
        state.currentTurn = if (countingTriggered) {
            GoPieceColor.GoEmpty
        } else {
            opponentColor(roomPlayer.color)
        }
        broadcastMove(state, emptyList())

        if (countingTriggered) {
            goCountingManager.startCounting(state, requesterId = 0L, resumeTurn = opponentColor(roomPlayer.color))
        } else {
            goAiManager.scheduleAiTurnIfNeeded(state, KOMI_TENTHS / 10.0)
        }
        return GoPassResp.newBuilder().setCode(ErrorCode.ErrOk).build()
    }

    /*
     功能：处理认输并按对手获胜结算对局。
     */
    fun handleGoResign(actor: GoRoomActor, playerId: Long): GoResignResp {
        val state = actor.state
        if (state.finished) {
            return GoResignResp.newBuilder().setCode(ErrorCode.GoGameAlreadyFinished).build()
        }
        if (!state.playerId2RoomPlayerStateMap.containsKey(playerId)) {
            return GoResignResp.newBuilder().setCode(ErrorCode.GoRoomNotFound).build()
        }
        finishGame(actor, state.opponentOf(playerId), GoFinishReason.GoFinishResign, null)
        return GoResignResp.newBuilder().setCode(ErrorCode.ErrOk).build()
    }

    /*
     功能：记录求和方并通知对手处理求和。
     */
    fun handleGoDrawOffer(state: GoRoomActorState, playerId: Long): GoDrawResp {
        if (state.finished) {
            return GoDrawResp.newBuilder().setCode(ErrorCode.GoGameAlreadyFinished).build()
        }
        val roomPlayer = state.playerId2RoomPlayerStateMap[playerId]
            ?: return GoDrawResp.newBuilder().setCode(ErrorCode.GoRoomNotFound).build()
        if (state.isCountingInProgress()) {
            return GoDrawResp.newBuilder().setCode(ErrorCode.GoCountingPending).build()
        }
        if (state.pendingDrawOfferBy != null) {
            return GoDrawResp.newBuilder().setCode(ErrorCode.GoDrawAlreadyPending).build()
        }

        state.pendingDrawOfferBy = playerId
        val opponent = state.opponentOf(playerId)
        if (opponent != null && opponent.isAi) {
            val shouldAccept = state.board.totalSteps >= GoAiManager.AI_AUTO_ACCEPT_MIN_STEPS
            goAiManager.scheduleAiRespondDraw(state.roomId, opponent.playerId, shouldAccept)
            return GoDrawResp.newBuilder().setCode(ErrorCode.ErrOk).build()
        }
        if (opponent != null && opponent.online) {
            postGamePushToPlayer(
                opponent,
                GoDrawOfferPush.newBuilder()
                    .setRoomId(state.roomId)
                    .setFromPlayerId(playerId)
                    .setFromNickname(roomPlayer.brief.nickname)
                    .build(),
            )
        }
        return GoDrawResp.newBuilder().setCode(ErrorCode.ErrOk).build()
    }

    /*
     功能：对手同意求和，广播求和结果并按和棋结算。
     */
    fun handleGoDrawAgree(actor: GoRoomActor, playerId: Long): GoDrawAgreeResp {
        val code = respondDrawOffer(actor.state, playerId, accepted = true)
        if (code == ErrorCode.ErrOk) {
            finishGame(actor, null, GoFinishReason.GoFinishDraw, null)
        }
        return GoDrawAgreeResp.newBuilder().setCode(code).build()
    }

    /*
     功能：对手拒绝求和，清除待处理求和并广播结果。
     */
    fun handleGoDrawDisagree(state: GoRoomActorState, playerId: Long): GoDrawDisagreeResp {
        val code = respondDrawOffer(state, playerId, accepted = false)
        return GoDrawDisagreeResp.newBuilder().setCode(code).build()
    }

    /*
     功能：处理玩家申请悔棋：校验可悔步数后，对手为 AI 则自动同意，对手为人类则推送弹窗待确认。
     */
    fun handleGoUndoOffer(state: GoRoomActorState, playerId: Long): GoUndoResp {
        if (state.finished) {
            return GoUndoResp.newBuilder().setCode(ErrorCode.GoGameAlreadyFinished).build()
        }
        val roomPlayer = state.playerId2RoomPlayerStateMap[playerId]
            ?: return GoUndoResp.newBuilder().setCode(ErrorCode.GoRoomNotFound).build()
        if (state.isCountingInProgress()) {
            return GoUndoResp.newBuilder().setCode(ErrorCode.GoCountingPending).build()
        }
        if (state.pendingUndoOfferBy != null) {
            return GoUndoResp.newBuilder().setCode(ErrorCode.GoUndoAlreadyPending).build()
        }
        val undoStepCount = calculateUndoStepCount(state, roomPlayer.color)
        if (undoStepCount <= 0) {
            return GoUndoResp.newBuilder().setCode(ErrorCode.GoUndoUnavailable).build()
        }

        val opponent = state.opponentOf(playerId)
        if (opponent != null && opponent.isAi) {
            // 对手为 AI 时立即自动同意并回退，避免 AI 正在思考落子引发竞态
            executeUndo(state, responderId = opponent.playerId, undoStepCount = undoStepCount)
            return GoUndoResp.newBuilder().setCode(ErrorCode.ErrOk).build()
        }
        state.pendingUndoOfferBy = playerId
        if (opponent != null && opponent.online) {
            postGamePushToPlayer(
                opponent,
                GoUndoOfferPush.newBuilder()
                    .setRoomId(state.roomId)
                    .setFromPlayerId(playerId)
                    .setFromNickname(roomPlayer.brief.nickname)
                    .build(),
            )
        }
        return GoUndoResp.newBuilder().setCode(ErrorCode.ErrOk).build()
    }

    /*
     功能：处理对手回应悔棋申请：同意则回退至申请方上一手之前并广播最新棋盘快照，拒绝则广播拒绝结果。
     */
    fun handleGoUndoRespond(state: GoRoomActorState, playerId: Long, accept: Boolean): GoUndoRespondResp {
        if (state.finished) {
            return GoUndoRespondResp.newBuilder().setCode(ErrorCode.GoGameAlreadyFinished).build()
        }
        if (!state.playerId2RoomPlayerStateMap.containsKey(playerId)) {
            return GoUndoRespondResp.newBuilder().setCode(ErrorCode.GoRoomNotFound).build()
        }
        val requesterId = state.pendingUndoOfferBy
        if (requesterId == null || requesterId == playerId) {
            return GoUndoRespondResp.newBuilder().setCode(ErrorCode.GoUndoNoPending).build()
        }
        val requester = state.playerId2RoomPlayerStateMap[requesterId]
            ?: return GoUndoRespondResp.newBuilder().setCode(ErrorCode.GoRoomNotFound).build()

        state.pendingUndoOfferBy = null
        if (!accept) {
            broadcastToOnlinePlayers(
                state,
                GoUndoResultPush.newBuilder()
                    .setRoomId(state.roomId)
                    .setAccepted(false)
                    .setResponderId(playerId)
                    .build(),
            )
            return GoUndoRespondResp.newBuilder().setCode(ErrorCode.ErrOk).build()
        }

        val undoStepCount = calculateUndoStepCount(state, requester.color)
        if (undoStepCount <= 0) {
            return GoUndoRespondResp.newBuilder().setCode(ErrorCode.GoUndoUnavailable).build()
        }
        executeUndo(state, responderId = playerId, undoStepCount = undoStepCount)
        return GoUndoRespondResp.newBuilder().setCode(ErrorCode.ErrOk).build()
    }

    private fun executeUndo(state: GoRoomActorState, responderId: Long, undoStepCount: Int) {
        if (!state.board.undoSteps(undoStepCount)) {
            return
        }
        state.pendingDrawOfferBy = null
        state.pendingUndoOfferBy = null
        state.currentTurn = if (state.board.totalSteps % 2 == 0) {
            GoPieceColor.GoBlack
        } else {
            GoPieceColor.GoWhite
        }
        broadcastToOnlinePlayers(
            state,
            GoUndoResultPush.newBuilder()
                .setRoomId(state.roomId)
                .setAccepted(true)
                .setResponderId(responderId)
                .build(),
        )
        broadcastToOnlinePlayers(state, buildSnapshot(state))
        goAiManager.scheduleAiTurnIfNeeded(state, KOMI_TENTHS / 10.0)
    }

    private fun calculateUndoStepCount(state: GoRoomActorState, requesterColor: GoPieceColor): Int {
        if (state.board.totalSteps <= 0) {
            return 0
        }
        // 轮到申请方且至少下过 2 手时退 2 手回到自己上一手；其余情况随时允许退 1 手
        return if (state.currentTurn == requesterColor && state.board.totalSteps >= 2) {
            2
        } else {
            1
        }
    }

    /*
     功能：校验房间成员和消息内容，保存围棋房间聊天并推送双方。
     */
    fun handleGoRoomChatSend(state: GoRoomActorState, playerId: Long, request: ChatSendReq): ChatSendResp {
        val roomPlayer = state.playerId2RoomPlayerStateMap[playerId]
            ?: return ChatSendResp.newBuilder().setCode(ErrorCode.ChatNotInRoom).build()

        val content = request.content.trim()
        if (content.isEmpty()) {
            return ChatSendResp.newBuilder().setCode(ErrorCode.ChatEmptyContent).build()
        }
        if (content.length > ChatConfigModule.chatMaxContentLen) {
            return ChatSendResp.newBuilder().setCode(ErrorCode.ChatTooLong).build()
        }

        val chatMessage = ChatMessage.newBuilder()
            .setMsgUid(idService.newChatId())
            .setChannel(ChatChannel.ChatRoom)
            .setSenderId(playerId)
            .setSenderName(roomPlayer.brief.nickname)
            .setTargetId(state.roomId)
            .setContent(content)
            .setTimestamp(GameClock.nowMillis())
            .build()
        state.recentChats.addLast(chatMessage)
        while (state.recentChats.size > ChatConfigModule.chatHistoryLimit) {
            state.recentChats.removeFirst()
        }

        broadcastToOnlinePlayers(state, ChatMessagePush.newBuilder().setMessage(chatMessage).build())
        return ChatSendResp.newBuilder().setCode(ErrorCode.ErrOk).build()
    }

    /*
     功能：返回当前围棋房间最近的聊天记录。
     */
    fun handleGoRoomChatHistory(state: GoRoomActorState): ChatHistoryResp {
        return ChatHistoryResp.newBuilder()
            .setCode(ErrorCode.ErrOk)
            .setChannel(ChatChannel.ChatRoom)
            .setTargetId(state.roomId)
            .addAllMessages(state.recentChats)
            .build()
    }

    /*
     功能：校验并消费待回应的求和，向双方广播求和结果，返回错误码。
     */
    private fun respondDrawOffer(state: GoRoomActorState, playerId: Long, accepted: Boolean): ErrorCode {
        if (state.finished) {
            return ErrorCode.GoGameAlreadyFinished
        }
        if (!state.playerId2RoomPlayerStateMap.containsKey(playerId)) {
            return ErrorCode.GoRoomNotFound
        }
        val pendingDrawOfferPlayerId = state.pendingDrawOfferBy
        if (pendingDrawOfferPlayerId == null || pendingDrawOfferPlayerId == playerId) {
            return ErrorCode.GoDrawNoPending
        }

        state.pendingDrawOfferBy = null
        broadcastToOnlinePlayers(
            state,
            GoDrawResultPush.newBuilder()
                .setRoomId(state.roomId)
                .setAccepted(accepted)
                .setResponderId(playerId)
                .build(),
        )
        return ErrorCode.ErrOk
    }

    /*
     功能：结束围棋对局，关闭房间 Actor 后再回调 Game 结算，避免两个 Actor 相互等待（数子终局时附带死子列表）。
     */
    fun finishGame(
        actor: GoRoomActor,
        winner: GoRoomPlayerState?,
        reason: GoFinishReason,
        areaScore: GoAreaScore?,
        deadIndexList: List<Int> = emptyList(),
    ) {
        val state = actor.state
        if (state.finished) {
            return
        }
        state.finished = true
        state.pendingDrawOfferBy = null
        state.pendingUndoOfferBy = null
        state.countingComputing = false
        state.pendingCounting = null
        state.currentTurn = GoPieceColor.GoEmpty
        val endedAt = GameClock.now()
        val recordedMoveList = state.board.moveRecords.map { moveRecord ->
            GoRecordedMove(moveRecord.colorValue, moveRecord.x, moveRecord.y, moveRecord.isPass)
        }
        actor.onClose {
            try {
                archiveFinishedReplay(state, winner, reason, areaScore, deadIndexList, endedAt, recordedMoveList)
            } finally {
                settleFinishedRoom(state, winner, reason, areaScore, deadIndexList)
            }
        }
        actor.close()
    }

    /*
     功能：分配棋谱 ID 并写入围棋终局棋谱，失败时有限重试，最终失败只记录日志不影响结算。
     */
    private suspend fun archiveFinishedReplay(
        state: GoRoomActorState,
        winner: GoRoomPlayerState?,
        reason: GoFinishReason,
        areaScore: GoAreaScore?,
        deadIndexList: List<Int>,
        endedAt: Instant,
        recordedMoveList: List<GoRecordedMove>,
    ) {
        val finishedReplay = try {
            DbGoReplay(
                _id = idService.newGoReplayId(),
                endedAt = endedAt,
                players = state.playerId2RoomPlayerStateMap.values.sortedBy { it.color.number }.map { roomPlayer ->
                    GoReplayParticipant(roomPlayer.playerId, roomPlayer.brief.nickname, roomPlayer.color.number)
                },
                boardSize = state.board.boardSize,
                moveCount = recordedMoveList.size,
                winnerColor = winner?.color?.number ?: GoPieceColor.GoEmpty.number,
                endReason = reason.number,
                blackScore = areaScore?.blackScore ?: 0,
                whiteScore = areaScore?.whiteScore ?: 0,
                moves = recordedMoveList,
                deadStones = deadIndexList,
            )
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            logger.error(failure) { "围棋棋谱 ID 分配失败，本局不保存棋谱: roomId=${state.roomId}" }
            return
        }
        for (attempt in 1..3) {
            try {
                goReplayArchiveService.archiveFinishedGame(finishedReplay)
                return
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: Exception) {
                logger.error(failure) { "围棋终局棋谱写入失败: replayId=${finishedReplay._id}, attempt=$attempt" }
                if (attempt < 3) {
                    delay(250L * attempt)
                }
            }
        }
    }

    /*
     功能：通知 Center 清理房间路由，逐个回调 Game 结算豆子与积分，最后向双方推送终局结果。
     */
    private suspend fun settleFinishedRoom(
        state: GoRoomActorState,
        winner: GoRoomPlayerState?,
        reason: GoFinishReason,
        areaScore: GoAreaScore?,
        deadIndexList: List<Int>,
    ) {
        Cluster.postCenter { stub ->
            stub.goRoomFinished(
                CenterGoRoomFinishedAsk.newBuilder()
                    .setRoomId(state.roomId)
                    .addAllPlayerIds(state.playerId2RoomPlayerStateMap.values.filter { !it.isAi }.map { it.playerId })
                    .build(),
            )
        }

        val winnerColor = winner?.color ?: GoPieceColor.GoEmpty
        val winnerPlayerId = winner?.playerId ?: 0L
        val settleList = mutableListOf<GoPlayerSettle>()
        for (roomPlayer in state.playerId2RoomPlayerStateMap.values) {
            if (roomPlayer.isAi) {
                continue
            }
            val outcome: Int
            val beansDelta: Long
            val scoreDelta: Int
            if (winner == null) {
                outcome = 3
                beansDelta = GomokuConfigModule.drawRefundBeans
                scoreDelta = GomokuConfigModule.scoreDrawDelta
            } else if (roomPlayer.playerId == winner.playerId) {
                outcome = 1
                beansDelta = GomokuConfigModule.winRewardBeans
                scoreDelta = GomokuConfigModule.scoreWinDelta
            } else {
                outcome = 2
                beansDelta = 0L
                scoreDelta = GomokuConfigModule.scoreLoseDelta
            }

            var newBeans = (roomPlayer.brief.beans + beansDelta).coerceAtLeast(0L)
            var newScore = (roomPlayer.brief.score + scoreDelta).coerceAtLeast(0).toLong()
            val targetGameNodeId = roomPlayer.gameNodeId ?: continue
            val settleAnswer = Cluster.callGame(targetGameNodeId) { stub ->
                stub.notifyGoGameSettle(
                    GameGoSettleAsk.newBuilder()
                        .setPlayerId(roomPlayer.playerId)
                        .setRoomId(state.roomId)
                        .setOutcome(outcome)
                        .setBeansDelta(beansDelta)
                        .setScoreDelta(scoreDelta)
                        .setWinnerColor(winnerColor)
                        .setWinnerPlayerId(winnerPlayerId)
                        .setReason(reason)
                        .build(),
                )
            }
            if (settleAnswer != null && settleAnswer.ok) {
                newBeans = settleAnswer.newBeans
                newScore = settleAnswer.newScore.toLong()
            }
            settleList.add(
                GoPlayerSettle.newBuilder()
                    .setPlayerId(roomPlayer.playerId)
                    .setScoreDelta(scoreDelta)
                    .setNewScore(newScore)
                    .setNewBeans(newBeans)
                    .build(),
            )
        }

        val finishPushBuilder = GoFinishPush.newBuilder()
            .setRoomId(state.roomId)
            .setReason(reason)
            .setWinnerPlayerId(winnerPlayerId)
            .setWinnerColor(winnerColor)
            .addAllSettles(settleList)
            .addAllDeadStones(deadIndexList)
        if (areaScore != null) {
            finishPushBuilder.setBlackScore(areaScore.blackScore).setWhiteScore(areaScore.whiteScore)
        }
        broadcastToOnlinePlayers(state, finishPushBuilder.build())
        logger.info { "围棋对局终局结算完成: roomId=${state.roomId}, winner=$winnerPlayerId, reason=$reason, score=$areaScore" }
    }

    /*
     功能：向双方广播最新一手落子/虚着、提子列表与下一手颜色。
     */
    private fun broadcastMove(state: GoRoomActorState, capturedIndexList: List<Int>) {
        val board = state.board
        val movePush = GoMovePush.newBuilder()
            .setRoomId(state.roomId)
            .setMove(board.lastMove)
            .addAllCaptured(capturedIndexList)
            .setBlackCaptured(board.blackCaptured)
            .setWhiteCaptured(board.whiteCaptured)
            .setConsecutivePasses(board.consecutivePasses)
            .setNextTurn(state.currentTurn)
            .build()
        broadcastToOnlinePlayers(state, movePush)
    }

    /*
     功能：通知对手指定玩家的在线状态变化。
     */
    private fun postStatusToOpponent(state: GoRoomActorState, playerId: Long, online: Boolean) {
        val opponent = state.opponentOf(playerId)
        if (opponent != null && opponent.online) {
            postGamePushToPlayer(
                opponent,
                GoPlayerStatusPush.newBuilder()
                    .setRoomId(state.roomId)
                    .setPlayerId(playerId)
                    .setOnline(online)
                    .build(),
            )
        }
    }

    /*
     功能：组装包含棋盘、最后一手、提子数、双方状态和最近聊天的围棋重连快照。
     */
    private fun buildSnapshot(state: GoRoomActorState): GoRoomSnapshotPush {
        val board = state.board
        val snapshotBuilder = GoRoomSnapshotPush.newBuilder()
            .setRoomId(state.roomId)
            .setBoardSize(board.boardSize)
            .addAllPlayers(state.playerId2RoomPlayerStateMap.values.map { it.toProto() })
            .addAllBoard(board.toBoardList())
            .setCurrentTurn(state.currentTurn)
            .setTotalSteps(board.totalSteps)
            .setConsecutivePasses(board.consecutivePasses)
            .setBlackCaptured(board.blackCaptured)
            .setWhiteCaptured(board.whiteCaptured)
            .setFinished(state.finished)
            .setPendingDrawOfferBy(state.pendingDrawOfferBy ?: 0L)
            .setPendingUndoOfferBy(state.pendingUndoOfferBy ?: 0L)
            .addAllRecentChats(state.recentChats)
            .setCountingComputing(state.countingComputing)
        val lastMoveRecord = board.lastMove
        if (lastMoveRecord != null) {
            snapshotBuilder.setLastMove(lastMoveRecord)
        }
        val countingProposal = state.pendingCounting
        if (countingProposal != null) {
            snapshotBuilder.setPendingCounting(goCountingManager.buildCountingOfferPush(state, countingProposal))
        }
        return snapshotBuilder.build()
    }

    private fun opponentColor(color: GoPieceColor): GoPieceColor {
        return if (color == GoPieceColor.GoBlack) {
            GoPieceColor.GoWhite
        } else {
            GoPieceColor.GoBlack
        }
    }

    /*
     功能：向房间内所有在线真人玩家推送消息。
     */
    fun broadcastToOnlinePlayers(state: GoRoomActorState, message: Message) {
        for (roomPlayer in state.playerId2RoomPlayerStateMap.values) {
            if (roomPlayer.online) {
                postGamePushToPlayer(roomPlayer, message)
            }
        }
    }

    private fun postGamePushToPlayer(roomPlayer: GoRoomPlayerState, message: Message) {
        if (roomPlayer.isAi) {
            return
        }
        val targetGameNodeId = roomPlayer.gameNodeId ?: return
        Cluster.postGame(targetGameNodeId) { stub ->
            stub.pushToPlayer(
                GamePushPlayerAsk.newBuilder()
                    .setPlayerId(roomPlayer.playerId)
                    .setMsgId(ClientMsgProtocol.resolveOutboundMsgId(message))
                    .setBody(message.toByteString())
                    .build(),
            )
        }
    }
}
