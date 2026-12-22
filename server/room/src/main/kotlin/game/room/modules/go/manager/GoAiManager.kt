package game.room.modules.go.manager

import game.common.actor.ActorManagerService
import game.common.coroutine.Dispatcher
import game.common.log.CallOrigin
import game.common.log.CallOriginContext
import game.common.service.IService
import game.common.service.SingletonFactory
import game.proto.ErrorCode
import game.proto.GoMoveReq
import game.proto.GoUndoRespondReq
import game.room.modules.go.actor.GoRoomActor
import game.room.modules.go.actor.GoRoomActorId
import game.room.modules.go.actor.GoRoomActorState
import game.room.modules.go.model.GoAiMoveQuery
import game.rpc.proto.GoRoomAiActAnswer
import game.rpc.proto.GoRoomAiActAsk
import game.rpc.proto.GoRoomDrawAgreeAsk
import game.rpc.proto.GoRoomDrawDisagreeAsk
import game.rpc.proto.GoRoomUndoRespondAsk
import io.github.oshai.kotlinlogging.KotlinLogging
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.random.Random

/*
 功能：围棋 KataGo 人机棋手调度管理器：轮到 AI 时在 Actor 外异步思考，结果回投房间 Actor 串行落子，引擎不可用时随机合法着兜底。
 */
object GoAiManager : IService {
    // AI 自动同意求和与申请数子的最少手数门槛
    const val AI_AUTO_ACCEPT_MIN_STEPS = 100

    // AI 每手最短思考展示时间区间（毫秒），避免秒下显得生硬
    private const val MIN_THINK_MILLIS = 600L
    private const val MAX_THINK_MILLIS = 1500L

    // AI 收到求和后延迟多久回应
    private const val RESPOND_DRAW_DELAY_MILLIS = 1000L

    private val actorManagerService: ActorManagerService
        get() = SingletonFactory.getInst(ActorManagerService::class.java)

    private val kataGoEngineManager: KataGoEngineManager
        get() = SingletonFactory.getInst(KataGoEngineManager::class.java)

    private val goRoomGameManager: GoRoomGameManager
        get() = SingletonFactory.getInst(GoRoomGameManager::class.java)

    private val logger = KotlinLogging.logger {}

    /*
     功能：若对局未结束且轮到 AI 行棋，拷贝当前局面并启动异步思考，完成后回投 GoRoomAiActAsk。
     */
    fun scheduleAiTurnIfNeeded(state: GoRoomActorState, komi: Double) {
        if (state.finished) {
            return
        }
        val aiPlayer = state.playerId2RoomPlayerStateMap.values.firstOrNull { it.isAi && it.color == state.currentTurn }
            ?: return

        val board = state.board
        val aiMoveQuery = GoAiMoveQuery(
            boardSize = board.boardSize,
            komi = komi,
            aiProfile = aiPlayer.aiProfile,
            gtpMoveList = kataGoEngineManager.buildGtpMoveList(board),
            opponentJustPassed = board.lastMove?.isPass == true,
        )
        val roomId = state.roomId
        val aiPlayerId = aiPlayer.playerId
        val expectedStep = board.totalSteps

        CoroutineScope(Dispatcher.Scheduler).launch(
            CallOriginContext(CallOrigin.formatComponent("GoAiManager.think")),
        ) {
            val thinkStartMillis = System.currentTimeMillis()
            val aiMoveResult = kataGoEngineManager.queryAiMove(aiMoveQuery)
            val remainThinkMillis = Random.nextLong(MIN_THINK_MILLIS, MAX_THINK_MILLIS) -
                (System.currentTimeMillis() - thinkStartMillis)
            if (remainThinkMillis > 0) {
                delay(remainThinkMillis)
            }
            val aiActAskBuilder = GoRoomAiActAsk.newBuilder()
                .setRoomId(roomId)
                .setAiPlayerId(aiPlayerId)
                .setExpectedStep(expectedStep)
                .setEngineOk(aiMoveResult != null)
            if (aiMoveResult != null) {
                aiActAskBuilder.setIsPass(aiMoveResult.isPass).setX(aiMoveResult.x).setY(aiMoveResult.y)
            }
            actorManagerService.postProto(GoRoomActorId(roomId), aiActAskBuilder.build())
        }
    }

    /*
     功能：AI 回应求和：达到手数门槛后自动同意，否则拒绝；稍作延迟后以 AI 身份回投，保证玩家先收到求和受理回包再收到结果。
     */
    fun scheduleAiRespondDraw(roomId: Long, aiPlayerId: Long, accept: Boolean) {
        CoroutineScope(Dispatcher.Scheduler).launch(
            CallOriginContext(CallOrigin.formatComponent("GoAiManager.respondDraw")),
        ) {
            delay(RESPOND_DRAW_DELAY_MILLIS)
            val drawRespondAsk = if (accept) {
                GoRoomDrawAgreeAsk.newBuilder()
                    .setRoomId(roomId)
                    .setPlayerId(aiPlayerId)
                    .build()
            } else {
                GoRoomDrawDisagreeAsk.newBuilder()
                    .setRoomId(roomId)
                    .setPlayerId(aiPlayerId)
                    .build()
            }
            actorManagerService.postProto(GoRoomActorId(roomId), drawRespondAsk)
        }
    }

    /*
     功能：AI 自动同意悔棋；稍作延迟后以 AI 身份回投同意请求，保证玩家先收到申请回包再收到同意结果与最新棋盘。
     */
    fun scheduleAiAcceptUndo(roomId: Long, aiPlayerId: Long) {
        CoroutineScope(Dispatcher.Scheduler).launch(
            CallOriginContext(CallOrigin.formatComponent("GoAiManager.acceptUndo")),
        ) {
            delay(RESPOND_DRAW_DELAY_MILLIS)
            actorManagerService.postProto(
                GoRoomActorId(roomId),
                GoRoomUndoRespondAsk.newBuilder()
                    .setRoomId(roomId)
                    .setPlayerId(aiPlayerId)
                    .setRequest(GoUndoRespondReq.newBuilder().setAccept(true))
                    .build(),
            )
        }
    }

    /*
     功能：在房间 Actor 内执行 AI 的一手：局面已变化则丢弃；引擎着手非法或引擎不可用时改用随机合法着，无处可下或对手已虚着则虚着。
     */
    fun handleGoRoomAiAct(actor: GoRoomActor, request: GoRoomAiActAsk): GoRoomAiActAnswer {
        if (!actor.hasState()) {
            return GoRoomAiActAnswer.newBuilder().setOk(false).build()
        }
        val state = actor.state
        val aiPlayer = state.playerId2RoomPlayerStateMap[request.aiPlayerId]
        if (state.finished || aiPlayer == null || !aiPlayer.isAi ||
            aiPlayer.color != state.currentTurn || state.board.totalSteps != request.expectedStep
        ) {
            return GoRoomAiActAnswer.newBuilder().setOk(false).build()
        }

        if (request.engineOk && request.isPass) {
            goRoomGameManager.handleGoPass(actor, aiPlayer.playerId)
            return GoRoomAiActAnswer.newBuilder().setOk(true).build()
        }
        if (request.engineOk) {
            val moveResp = goRoomGameManager.handleGoMove(
                actor,
                aiPlayer.playerId,
                GoMoveReq.newBuilder().setX(request.x).setY(request.y).build(),
            )
            if (moveResp.code == ErrorCode.ErrOk) {
                return GoRoomAiActAnswer.newBuilder().setOk(true).build()
            }
            logger.warn { "KataGo 着手在本房规则下非法，改用随机兜底: roomId=${state.roomId}, x=${request.x}, y=${request.y}, code=${moveResp.code}" }
        }

        val candidateIndexList = state.board.listReasonableMoveIndexList(aiPlayer.color)
        if (candidateIndexList.isEmpty() || state.board.lastMove?.isPass == true) {
            goRoomGameManager.handleGoPass(actor, aiPlayer.playerId)
            return GoRoomAiActAnswer.newBuilder().setOk(true).build()
        }
        val randomIndex = candidateIndexList.random()
        goRoomGameManager.handleGoMove(
            actor,
            aiPlayer.playerId,
            GoMoveReq.newBuilder()
                .setX(randomIndex % state.board.boardSize)
                .setY(randomIndex / state.board.boardSize)
                .build(),
        )
        return GoRoomAiActAnswer.newBuilder().setOk(true).build()
    }
}
