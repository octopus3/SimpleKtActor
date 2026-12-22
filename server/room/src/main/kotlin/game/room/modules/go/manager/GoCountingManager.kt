package game.room.modules.go.manager

import game.common.actor.ActorManagerService
import game.common.coroutine.Dispatcher
import game.common.log.CallOrigin
import game.common.log.CallOriginContext
import game.common.service.IService
import game.common.service.SingletonFactory
import game.proto.ErrorCode
import game.proto.GoCountingOfferPush
import game.proto.GoCountingResp
import game.proto.GoCountingRespondResp
import game.proto.GoCountingResultPush
import game.proto.GoFinishReason
import game.proto.GoPieceColor
import game.room.modules.go.actor.GoRoomActor
import game.room.modules.go.actor.GoRoomActorId
import game.room.modules.go.actor.GoRoomActorState
import game.room.modules.go.model.GoCountingProposal
import game.rpc.proto.GoRoomCountingReadyAnswer
import game.rpc.proto.GoRoomCountingReadyAsk
import io.github.oshai.kotlinlogging.KotlinLogging
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/*
 功能：围棋数子管理器：申请数子或双方连续虚着后异步用 KataGo 判定死子，按中国规则数子生成结果，待真人确认后终局（AI 自动同意），任一方拒绝则恢复对局。
 */
object GoCountingManager : IService {
    // 棋子所在点归属对方的程度超过该阈值即判为死子
    private const val DEAD_STONE_OWNERSHIP_THRESHOLD = 0.6

    private val actorManagerService: ActorManagerService
        get() = SingletonFactory.getInst(ActorManagerService::class.java)

    private val kataGoEngineManager: KataGoEngineManager
        get() = SingletonFactory.getInst(KataGoEngineManager::class.java)

    private val goRoomGameManager: GoRoomGameManager
        get() = SingletonFactory.getInst(GoRoomGameManager::class.java)

    private val goAiManager: GoAiManager
        get() = SingletonFactory.getInst(GoAiManager::class.java)

    private val logger = KotlinLogging.logger {}

    /*
     功能：处理玩家申请数子：校验对局状态与最少手数后暂停落子并开始判定死子。
     */
    fun handleGoCounting(actor: GoRoomActor, playerId: Long): GoCountingResp {
        val state = actor.state
        if (state.finished) {
            return GoCountingResp.newBuilder().setCode(ErrorCode.GoGameAlreadyFinished).build()
        }
        if (!state.playerId2RoomPlayerStateMap.containsKey(playerId)) {
            return GoCountingResp.newBuilder().setCode(ErrorCode.GoRoomNotFound).build()
        }
        if (state.isCountingInProgress()) {
            return GoCountingResp.newBuilder().setCode(ErrorCode.GoCountingPending).build()
        }
        val minCountingSteps = state.board.boardSize * state.board.boardSize / 4
        if (state.board.totalSteps < minCountingSteps) {
            return GoCountingResp.newBuilder().setCode(ErrorCode.GoCountingTooEarly).build()
        }
        startCounting(state, requesterId = playerId, resumeTurn = state.currentTurn)
        return GoCountingResp.newBuilder().setCode(ErrorCode.ErrOk).build()
    }

    /*
     功能：进入数子判定阶段（暂停落子、清除求和），在 Actor 外异步查询 KataGo 归属判定死子，完成后回投 GoRoomCountingReadyAsk。
     */
    fun startCounting(state: GoRoomActorState, requesterId: Long, resumeTurn: GoPieceColor) {
        state.countingComputing = true
        state.countingRequesterId = requesterId
        state.countingResumeTurn = resumeTurn
        state.currentTurn = GoPieceColor.GoEmpty
        state.pendingDrawOfferBy = null
        state.pendingUndoOfferBy = null

        val roomId = state.roomId
        val board = state.board
        val boardSize = board.boardSize
        val expectedStep = board.totalSteps
        val cellSnapshot = board.cells.copyOf()
        val gtpMoveList = kataGoEngineManager.buildGtpMoveList(board)

        CoroutineScope(Dispatcher.Scheduler).launch(
            CallOriginContext(CallOrigin.formatComponent("GoCountingManager.judgeDeadStones")),
        ) {
            val ownershipList = kataGoEngineManager.queryOwnership(
                boardSize,
                GoRoomGameManager.KOMI_TENTHS / 10.0,
                gtpMoveList,
            )
            val deadIndexList = if (ownershipList == null) {
                emptyList()
            } else {
                collectDeadStones(cellSnapshot, ownershipList)
            }
            actorManagerService.postProto(
                GoRoomActorId(roomId),
                GoRoomCountingReadyAsk.newBuilder()
                    .setRoomId(roomId)
                    .setExpectedStep(expectedStep)
                    .addAllDeadStones(deadIndexList)
                    .build(),
            )
        }
    }

    /*
     功能：死子判定完成后按中国规则数子生成待确认结果；无真人需要确认（对手为 AI）时直接终局，否则推送给双方等待确认。
     */
    fun handleGoRoomCountingReady(actor: GoRoomActor, request: GoRoomCountingReadyAsk): GoRoomCountingReadyAnswer {
        if (!actor.hasState()) {
            return GoRoomCountingReadyAnswer.newBuilder().setOk(false).build()
        }
        val state = actor.state
        if (state.finished || !state.countingComputing || state.board.totalSteps != request.expectedStep) {
            return GoRoomCountingReadyAnswer.newBuilder().setOk(false).build()
        }
        state.countingComputing = false

        val deadIndexList = request.deadStonesList.toList()
        val areaScore = state.board.countAreaScore(GoRoomGameManager.KOMI_TENTHS, deadIndexList.toSet())
        val waitingPlayerIdSet = state.playerId2RoomPlayerStateMap.values
            .filter { !it.isAi && it.playerId != state.countingRequesterId }
            .map { it.playerId }
            .toMutableSet()
        val countingProposal = GoCountingProposal(
            requesterId = state.countingRequesterId,
            deadIndexList = deadIndexList,
            areaScore = areaScore,
            waitingPlayerIdSet = waitingPlayerIdSet,
            resumeTurn = state.countingResumeTurn,
        )
        state.pendingCounting = countingProposal
        logger.info {
            "围棋数子结果待确认: roomId=${state.roomId}, requester=${countingProposal.requesterId}, " +
                "dead=${deadIndexList.size}, score=$areaScore, waiting=$waitingPlayerIdSet"
        }

        // 玩家主动申请数子且对手为 AI 时，未达到手数门槛则由 AI 拒绝，达到则自动同意
        val aiOpponent = state.playerId2RoomPlayerStateMap.values.firstOrNull {
            it.isAi && it.playerId != countingProposal.requesterId
        }
        if (countingProposal.requesterId != 0L &&
            aiOpponent != null &&
            state.board.totalSteps < GoAiManager.AI_AUTO_ACCEPT_MIN_STEPS
        ) {
            rejectCounting(state, countingProposal, responderId = aiOpponent.playerId)
            return GoRoomCountingReadyAnswer.newBuilder().setOk(true).build()
        }

        if (waitingPlayerIdSet.isEmpty()) {
            acceptCounting(actor, countingProposal, responderId = countingProposal.requesterId)
        } else {
            goRoomGameManager.broadcastToOnlinePlayers(state, buildCountingOfferPush(state, countingProposal))
        }
        return GoRoomCountingReadyAnswer.newBuilder().setOk(true).build()
    }

    /*
     功能：处理玩家回应数子结果：同意则移出待确认名单，全部同意后终局；拒绝则作废本次数子并恢复对局。
     */
    fun handleGoCountingRespond(actor: GoRoomActor, playerId: Long, accept: Boolean): GoCountingRespondResp {
        val state = actor.state
        if (state.finished) {
            return GoCountingRespondResp.newBuilder().setCode(ErrorCode.GoGameAlreadyFinished).build()
        }
        val countingProposal = state.pendingCounting
        if (countingProposal == null || playerId !in countingProposal.waitingPlayerIdSet) {
            return GoCountingRespondResp.newBuilder().setCode(ErrorCode.GoCountingNoPending).build()
        }

        if (!accept) {
            rejectCounting(state, countingProposal, playerId)
            return GoCountingRespondResp.newBuilder().setCode(ErrorCode.ErrOk).build()
        }
        countingProposal.waitingPlayerIdSet.remove(playerId)
        if (countingProposal.waitingPlayerIdSet.isEmpty()) {
            acceptCounting(actor, countingProposal, playerId)
        } else {
            goRoomGameManager.broadcastToOnlinePlayers(state, buildCountingOfferPush(state, countingProposal))
        }
        return GoCountingRespondResp.newBuilder().setCode(ErrorCode.ErrOk).build()
    }

    /*
     功能：组装待确认的数子结果推送（进房快照与重连时复用）。
     */
    fun buildCountingOfferPush(state: GoRoomActorState, countingProposal: GoCountingProposal): GoCountingOfferPush {
        return GoCountingOfferPush.newBuilder()
            .setRoomId(state.roomId)
            .setRequesterId(countingProposal.requesterId)
            .addAllDeadStones(countingProposal.deadIndexList)
            .setBlackScore(countingProposal.areaScore.blackScore)
            .setWhiteScore(countingProposal.areaScore.whiteScore)
            .addAllWaitingPlayerIds(countingProposal.waitingPlayerIdSet)
            .build()
    }

    private fun acceptCounting(actor: GoRoomActor, countingProposal: GoCountingProposal, responderId: Long) {
        val state = actor.state
        state.pendingCounting = null
        goRoomGameManager.broadcastToOnlinePlayers(
            state,
            GoCountingResultPush.newBuilder()
                .setRoomId(state.roomId)
                .setAccepted(true)
                .setResponderId(responderId)
                .setNextTurn(GoPieceColor.GoEmpty)
                .build(),
        )
        val areaScore = countingProposal.areaScore
        val winnerColor = if (areaScore.blackScore > areaScore.whiteScore) {
            GoPieceColor.GoBlack
        } else {
            GoPieceColor.GoWhite
        }
        val winner = state.playerId2RoomPlayerStateMap.values.firstOrNull { it.color == winnerColor }
        goRoomGameManager.finishGame(actor, winner, GoFinishReason.GoFinishCount, areaScore, countingProposal.deadIndexList)
    }

    private fun rejectCounting(state: GoRoomActorState, countingProposal: GoCountingProposal, responderId: Long) {
        state.pendingCounting = null
        state.currentTurn = countingProposal.resumeTurn
        state.board.resetConsecutivePasses()
        goRoomGameManager.broadcastToOnlinePlayers(
            state,
            GoCountingResultPush.newBuilder()
                .setRoomId(state.roomId)
                .setAccepted(false)
                .setResponderId(responderId)
                .setNextTurn(state.currentTurn)
                .build(),
        )
        logger.info { "围棋数子结果被拒绝，继续对局: roomId=${state.roomId}, responder=$responderId, nextTurn=${state.currentTurn}" }
        goAiManager.scheduleAiTurnIfNeeded(state, GoRoomGameManager.KOMI_TENTHS / 10.0)
    }

    /*
     功能：棋子所在点被 KataGo 判定明显归属对方即为死子（ownership 为黑方视角，依赖 analysis.cfg 的 reportAnalysisWinratesAs = BLACK）。
     */
    private fun collectDeadStones(cellSnapshot: IntArray, ownershipList: List<Double>): List<Int> {
        val deadIndexList = mutableListOf<Int>()
        for (index in cellSnapshot.indices) {
            val isDeadBlack = cellSnapshot[index] == GoPieceColor.GoBlack.number &&
                ownershipList[index] < -DEAD_STONE_OWNERSHIP_THRESHOLD
            val isDeadWhite = cellSnapshot[index] == GoPieceColor.GoWhite.number &&
                ownershipList[index] > DEAD_STONE_OWNERSHIP_THRESHOLD
            if (isDeadBlack || isDeadWhite) {
                deadIndexList.add(index)
            }
        }
        return deadIndexList
    }
}
