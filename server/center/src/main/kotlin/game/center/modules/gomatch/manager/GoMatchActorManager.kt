package game.center.modules.gomatch.manager

import game.center.modules.ballroommgr.BallRoomRouteService
import game.center.modules.ddzroommgr.DdzRoomRouteService
import game.center.modules.fishroommgr.FishRoomRouteService
import game.center.modules.gomatch.actor.GoMatchActor
import game.center.modules.gomatch.actor.GoMatchActorId
import game.center.modules.gomatch.actor.GoMatchActorState
import game.center.modules.gomatch.model.GoMatchEntry
import game.center.modules.gomokuroommgr.GomokuRoomRouteService
import game.center.modules.goroommgr.GoRoomRouteService
import game.center.modules.mjroommgr.MjRoomRouteService
import game.center.modules.mobaroommgr.MobaRoomRouteService
import game.common.actor.ActorManagerService
import game.common.coroutine.Dispatcher
import game.common.log.CallOrigin
import game.common.log.CallOriginContext
import game.common.modules.id.IdService
import game.common.nacos.NacosServiceDiscovery
import game.common.nacos.NodeId
import game.common.nacos.NodeKind
import game.common.rpc.Cluster
import game.common.service.IService
import game.common.service.SingletonFactory
import game.common.time.GameClock
import game.proto.ErrorCode
import game.proto.GoPieceColor
import game.proto.PlayerBrief
import game.rpc.proto.BallRoomMgrQueryPlayerAsk
import game.rpc.proto.CenterCancelGoMatchAnswer
import game.rpc.proto.CenterCancelGoMatchAsk
import game.rpc.proto.CenterJoinGoMatchAnswer
import game.rpc.proto.CenterJoinGoMatchAsk
import game.rpc.proto.DdzRoomMgrQueryPlayerAsk
import game.rpc.proto.FishRoomMgrQueryPlayerAsk
import game.rpc.proto.GameGoMatchSuccessAsk
import game.rpc.proto.GoMatchAiFillAnswer
import game.rpc.proto.GoMatchAiFillAsk
import game.rpc.proto.GoRoomCreateAsk
import game.rpc.proto.GoRoomMgrQueryPlayerAsk
import game.rpc.proto.GoRoomMgrRegisterAsk
import game.rpc.proto.GoRoomPlayerInit
import game.rpc.proto.GomokuRoomMgrQueryPlayerAsk
import game.rpc.proto.MjRoomMgrQueryPlayerAsk
import game.rpc.proto.MobaRoomMgrQueryPlayerAsk
import io.github.oshai.kotlinlogging.KotlinLogging
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/*
 功能：GoMatchActor 生命周期与 100% Protobuf 围棋全局 FIFO 匹配管理器。
 */
object GoMatchActorManager : IService {
    private const val DEFAULT_BOARD_SIZE = 19

    // 等待多久没匹配到真人就补 KataGo 人机棋手
    private const val AI_FILL_WAIT_MILLIS = 10_000L

    // AI 棋手的固定玩家 ID（负数，不与真人冲突，也不登记房间路由）
    private const val AI_PLAYER_ID = -1L

    // KataGo humanSLProfile 列表（内部随机实力，不对外展示段位）
    private val AI_PROFILE_LIST = listOf(
        "rank_20k",
        "rank_15k",
        "rank_10k",
        "rank_5k",
        "rank_1k",
        "rank_1d",
        "rank_3d",
        "rank_5d",
        "rank_9d",
    )

    // 拟人化昵称池，避免暴露 AI 身份与段位
    private val AI_NICKNAME_LIST = listOf(
        "莫妮卡",
        "林深见鹿",
        "青衫客",
        "苏晚晴",
        "顾言",
        "阿泽",
        "南风知我意",
        "沈墨",
        "小橘子",
        "程景行",
        "白露",
        "陆川",
        "温酒",
        "季风",
        "许清欢",
        "陈默",
    )

    private val actorManagerService: ActorManagerService
        get() = SingletonFactory.getInst(ActorManagerService::class.java)

    private val idService: IdService
        get() = SingletonFactory.getInst(IdService::class.java)

    private val logger = KotlinLogging.logger {}

    private val goRoomRouteService: GoRoomRouteService
        get() = SingletonFactory.getInst(GoRoomRouteService::class.java)

    private val gomokuRoomRouteService: GomokuRoomRouteService
        get() = SingletonFactory.getInst(GomokuRoomRouteService::class.java)

    private val ddzRoomRouteService: DdzRoomRouteService
        get() = SingletonFactory.getInst(DdzRoomRouteService::class.java)

    private val mjRoomRouteService: MjRoomRouteService
        get() = SingletonFactory.getInst(MjRoomRouteService::class.java)

    private val fishRoomRouteService: FishRoomRouteService
        get() = SingletonFactory.getInst(FishRoomRouteService::class.java)

    private val mobaRoomRouteService: MobaRoomRouteService
        get() = SingletonFactory.getInst(MobaRoomRouteService::class.java)

    private val ballRoomRouteService: BallRoomRouteService
        get() = SingletonFactory.getInst(BallRoomRouteService::class.java)

    private fun ensureState(actor: GoMatchActor): GoMatchActorState {
        if (!actor.hasState()) {
            actor.state = GoMatchActorState()
        }
        return actor.state
    }

    /*
     功能：将玩家加入围棋全局匹配队列并尝试配对。
     */
    suspend fun handleGoMatchJoinQueue(
        actor: GoMatchActor,
        request: CenterJoinGoMatchAsk,
    ): CenterJoinGoMatchAnswer {
        return handleJoin(ensureState(actor), request)
    }

    /*
     功能：将玩家移出围棋匹配队列，返回实际移除结果供 Game 判定退款。
     */
    fun handleGoMatchCancelQueue(
        actor: GoMatchActor,
        request: CenterCancelGoMatchAsk,
    ): CenterCancelGoMatchAnswer {
        val state = ensureState(actor)
        val removedFromQueue = state.playerId2MatchEntryMap.remove(request.playerId) != null
        return CenterCancelGoMatchAnswer.newBuilder()
            .setCode(if (removedFromQueue) ErrorCode.ErrOk else ErrorCode.GoNotMatching)
            .setRemoved(removedFromQueue)
            .build()
    }

    /*
     功能：使用 Protobuf 投递玩家加入围棋匹配队列请求。
     */
    suspend fun callGoMatchActorJoinMatch(request: CenterJoinGoMatchAsk): CenterJoinGoMatchAnswer {
        return actorManagerService.callProto(GoMatchActorId, request)
            ?: CenterJoinGoMatchAnswer.newBuilder().setCode(ErrorCode.ErrServerBusy).build()
    }

    /*
     功能：使用 Protobuf 投递玩家取消围棋匹配请求。
     */
    suspend fun callGoMatchActorCancelMatch(request: CenterCancelGoMatchAsk): CenterCancelGoMatchAnswer {
        return actorManagerService.callProto(GoMatchActorId, request)
            ?: CenterCancelGoMatchAnswer.newBuilder().setCode(ErrorCode.ErrServerBusy).setRemoved(false).build()
    }

    /*
     功能：检查是否在任一玩法房间或队列中，再将玩家加入先进先出队列。
     */
    private suspend fun handleJoin(state: GoMatchActorState, req: CenterJoinGoMatchAsk): CenterJoinGoMatchAnswer {
        val playerId = req.brief.playerId

        val goRoomQuery = goRoomRouteService.callGoRoomMgrActorQueryPlayerRoom(
            GoRoomMgrQueryPlayerAsk.newBuilder().setPlayerId(playerId).build(),
        )
        if (goRoomQuery.inRoom) {
            return CenterJoinGoMatchAnswer.newBuilder()
                .setCode(ErrorCode.GoAlreadyInRoom)
                .setQueueSize(state.playerId2MatchEntryMap.size)
                .build()
        }
        val gomokuRoomQuery = gomokuRoomRouteService.callGomokuRoomMgrActorQueryPlayerRoom(
            GomokuRoomMgrQueryPlayerAsk.newBuilder().setPlayerId(playerId).build(),
        )
        if (gomokuRoomQuery.inRoom) {
            return CenterJoinGoMatchAnswer.newBuilder()
                .setCode(ErrorCode.MatchAlreadyInRoom)
                .setQueueSize(state.playerId2MatchEntryMap.size)
                .build()
        }
        val ddzRoomQuery = ddzRoomRouteService.callDdzRoomMgrActorQueryPlayerRoom(
            DdzRoomMgrQueryPlayerAsk.newBuilder().setPlayerId(playerId).build(),
        )
        if (ddzRoomQuery.inRoom) {
            return CenterJoinGoMatchAnswer.newBuilder()
                .setCode(ErrorCode.MatchAlreadyInRoom)
                .setQueueSize(state.playerId2MatchEntryMap.size)
                .build()
        }
        val mjRoomQuery = mjRoomRouteService.callMjRoomMgrActorQueryPlayerRoom(
            MjRoomMgrQueryPlayerAsk.newBuilder().setPlayerId(playerId).build(),
        )
        if (mjRoomQuery.inRoom) {
            return CenterJoinGoMatchAnswer.newBuilder()
                .setCode(ErrorCode.MatchAlreadyInRoom)
                .setQueueSize(state.playerId2MatchEntryMap.size)
                .build()
        }
        val fishRoomQuery = fishRoomRouteService.callFishRoomMgrActorQueryPlayerRoom(
            FishRoomMgrQueryPlayerAsk.newBuilder().setPlayerId(playerId).build(),
        )
        if (fishRoomQuery.inRoom) {
            return CenterJoinGoMatchAnswer.newBuilder()
                .setCode(ErrorCode.MatchAlreadyInRoom)
                .setQueueSize(state.playerId2MatchEntryMap.size)
                .build()
        }
        val mobaRoomQuery = mobaRoomRouteService.callMobaRoomMgrActorQueryPlayerRoom(
            MobaRoomMgrQueryPlayerAsk.newBuilder().setPlayerId(playerId).build(),
        )
        if (mobaRoomQuery.inRoom || mobaRoomQuery.inCustomLobby) {
            return CenterJoinGoMatchAnswer.newBuilder()
                .setCode(ErrorCode.MatchAlreadyInRoom)
                .setQueueSize(state.playerId2MatchEntryMap.size)
                .build()
        }
        val ballRoomQuery = ballRoomRouteService.callBallRoomMgrActorQueryPlayerRoom(
            BallRoomMgrQueryPlayerAsk.newBuilder().setPlayerId(playerId).build(),
        )
        if (ballRoomQuery.inRoom) {
            return CenterJoinGoMatchAnswer.newBuilder()
                .setCode(ErrorCode.MatchAlreadyInRoom)
                .setQueueSize(state.playerId2MatchEntryMap.size)
                .build()
        }
        if (state.playerId2MatchEntryMap.containsKey(playerId)) {
            return CenterJoinGoMatchAnswer.newBuilder()
                .setCode(ErrorCode.GoAlreadyMatching)
                .setQueueSize(state.playerId2MatchEntryMap.size)
                .build()
        }

        state.playerId2MatchEntryMap[playerId] = GoMatchEntry(
            brief = req.brief,
            gameNodeId = NodeId(req.gameNodeId),
            joinAt = GameClock.nowMillis(),
        )
        logger.info { "玩家进入围棋匹配队列: playerId=$playerId, queueSize=${state.playerId2MatchEntryMap.size}" }

        if (state.playerId2MatchEntryMap.size >= 2) {
            tryPairTopTwo(state)
        }
        val pendingMatchEntry = state.playerId2MatchEntryMap[playerId]
        if (pendingMatchEntry != null) {
            scheduleAiFill(playerId, pendingMatchEntry.joinAt)
        }
        return CenterJoinGoMatchAnswer.newBuilder()
            .setCode(ErrorCode.ErrOk)
            .setQueueSize(state.playerId2MatchEntryMap.size)
            .build()
    }

    /*
     功能：匹配等待超时后，若玩家仍是同一次排队，则为其补一名随机段位的 KataGo 人机棋手开局。
     */
    suspend fun handleGoMatchAiFill(actor: GoMatchActor, request: GoMatchAiFillAsk): GoMatchAiFillAnswer {
        val state = ensureState(actor)
        val matchEntry = state.playerId2MatchEntryMap[request.playerId]
        if (matchEntry == null || matchEntry.joinAt != request.joinAt) {
            return GoMatchAiFillAnswer.newBuilder().setOk(false).build()
        }
        state.playerId2MatchEntryMap.remove(request.playerId)

        val aiProfile = AI_PROFILE_LIST.random()
        val aiNickname = AI_NICKNAME_LIST.random()
        val aiPlayerInit = GoRoomPlayerInit.newBuilder()
            .setBrief(
                PlayerBrief.newBuilder()
                    .setPlayerId(AI_PLAYER_ID)
                    .setNickname(aiNickname)
                    .setOnline(true)
                    .build(),
            )
            .setIsAi(true)
            .setAiProfile(aiProfile)
            .build()
        val created = createGoRoom(listOf(matchEntry.toPlayerInit(), aiPlayerInit))
        if (!created) {
            state.playerId2MatchEntryMap[request.playerId] = matchEntry
            scheduleAiFill(request.playerId, matchEntry.joinAt)
            return GoMatchAiFillAnswer.newBuilder().setOk(false).build()
        }
        return GoMatchAiFillAnswer.newBuilder().setOk(true).build()
    }

    /*
     功能：使用 Protobuf 投递匹配等待超时补 AI 请求。
     */
    fun postGoMatchActorAiFill(request: GoMatchAiFillAsk) {
        actorManagerService.postProto(GoMatchActorId, request)
    }

    /*
     功能：启动等待倒计时，到点后回投 GoMatchActor 判断是否补 AI。
     */
    private fun scheduleAiFill(playerId: Long, joinAt: Long) {
        CoroutineScope(Dispatcher.Scheduler).launch(
            CallOriginContext(CallOrigin.formatComponent("GoMatchActorManager.aiFillCountdown")),
        ) {
            delay(AI_FILL_WAIT_MILLIS)
            postGoMatchActorAiFill(
                GoMatchAiFillAsk.newBuilder()
                    .setPlayerId(playerId)
                    .setJoinAt(joinAt)
                    .build(),
            )
        }
    }

    /*
     功能：取队首两名真人，在可用 Room 节点创建围棋对局，失败时放回队列。
     */
    private suspend fun tryPairTopTwo(state: GoMatchActorState) {
        val iterator = state.playerId2MatchEntryMap.entries.iterator()
        val firstMatchEntry = iterator.next().value
        iterator.remove()
        val secondMatchEntry = iterator.next().value
        iterator.remove()

        val created = createGoRoom(listOf(firstMatchEntry.toPlayerInit(), secondMatchEntry.toPlayerInit()))
        if (!created) {
            state.playerId2MatchEntryMap[firstMatchEntry.brief.playerId] = firstMatchEntry
            state.playerId2MatchEntryMap[secondMatchEntry.brief.playerId] = secondMatchEntry
        }
    }

    /*
     功能：随机分配黑白方并在 Room 建房，登记真人路由并通知真人所在 Game 节点，返回是否建房成功。
     */
    private suspend fun createGoRoom(playerInitList: List<GoRoomPlayerInit>): Boolean {
        val roomNode = NacosServiceDiscovery.chooseRoundRobin(NodeKind.room)
        if (roomNode == null) {
            logger.warn { "当前无可用 Room 节点，暂缓围棋建房" }
            return false
        }
        val shuffledPlayerInitList = playerInitList.shuffled()
        val blackPlayerInit = shuffledPlayerInitList[0].toBuilder().setColor(GoPieceColor.GoBlack).build()
        val whitePlayerInit = shuffledPlayerInitList[1].toBuilder().setColor(GoPieceColor.GoWhite).build()
        val roomId = idService.newGomokuRoomId()

        val createAnswer = Cluster.callGoRoom(roomNode.nodeId) { stub ->
            stub.createGoRoom(
                GoRoomCreateAsk.newBuilder()
                    .setRoomId(roomId)
                    .setBoardSize(DEFAULT_BOARD_SIZE)
                    .addPlayers(blackPlayerInit)
                    .addPlayers(whitePlayerInit)
                    .build(),
            )
        }
        if (createAnswer == null || !createAnswer.ok) {
            logger.error { "Room.CreateGoRoom 失败: roomId=$roomId, msg=${createAnswer?.message}" }
            return false
        }

        val humanPlayerInitList = listOf(blackPlayerInit, whitePlayerInit).filter { !it.isAi }
        goRoomRouteService.callGoRoomMgrActorRegisterRoom(
            GoRoomMgrRegisterAsk.newBuilder()
                .setRoomId(roomId)
                .setRoomNodeId(roomNode.nodeId.id)
                .addAllPlayerIds(humanPlayerInitList.map { it.brief.playerId })
                .build(),
        )
        postGameGoMatchSuccess(blackPlayerInit, whitePlayerInit, roomId, roomNode.nodeId.id)
        postGameGoMatchSuccess(whitePlayerInit, blackPlayerInit, roomId, roomNode.nodeId.id)
        logger.info {
            "围棋匹配成功并建房: roomId=$roomId, roomNode=${roomNode.processName}, " +
                "black=${blackPlayerInit.brief.nickname}, white=${whitePlayerInit.brief.nickname}"
        }
        return true
    }

    /*
     功能：将围棋匹配成功的房间信息发送给真人玩家所在的 Game 节点（AI 跳过）。
     */
    private fun postGameGoMatchSuccess(
        selfPlayerInit: GoRoomPlayerInit,
        opponentPlayerInit: GoRoomPlayerInit,
        roomId: Long,
        roomNodeId: Int,
    ) {
        if (selfPlayerInit.isAi) {
            return
        }
        Cluster.postGame(NodeId(selfPlayerInit.gameNodeId)) { stub ->
            stub.notifyGoMatchSuccess(
                GameGoMatchSuccessAsk.newBuilder()
                    .setPlayerId(selfPlayerInit.brief.playerId)
                    .setRoomId(roomId)
                    .setRoomNodeId(roomNodeId)
                    .setOpponentId(opponentPlayerInit.brief.playerId)
                    .setOpponentName(opponentPlayerInit.brief.nickname)
                    .setMyColor(selfPlayerInit.color.number)
                    .build(),
            )
        }
    }

    private fun GoMatchEntry.toPlayerInit(): GoRoomPlayerInit {
        return GoRoomPlayerInit.newBuilder()
            .setBrief(brief)
            .setGameNodeId(gameNodeId.id)
            .build()
    }
}
