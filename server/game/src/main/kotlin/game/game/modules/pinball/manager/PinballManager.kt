package game.game.modules.pinball.manager

import game.common.db.model.PinballBallData
import game.common.db.model.PinballPlacementData
import game.common.db.model.PinballPlayerData
import game.common.db.model.PinballRecordData
import game.common.db.model.PinballRunData
import game.common.modules.item.config.ItemConfigModule
import game.common.service.IService
import game.common.service.SingletonFactory
import game.common.time.GameClock
import game.game.modules.item.ItemService
import game.game.modules.player.model.Player
import game.proto.ErrorCode
import game.proto.GameType
import game.proto.PinballAbandonReq
import game.proto.PinballAddSlotReq
import game.proto.PinballDeployReq
import game.proto.PinballEndReason
import game.proto.PinballObstacleType
import game.proto.PinballPhase
import game.proto.PinballRewardReq
import game.proto.PinballRewardType
import game.proto.PinballRoundSettleReq
import kotlin.random.Random

/*
 功能：弹球单人对局管理器，在 PlayerActor 邮箱内维护回合、奖励、机关部署与最终结算。
 */
object PinballManager : IService {
    // 第 3、6、8、10 关为打砖块，砖块数量有限、得分上限较低，目标单独设定，因此整体不是逐关递增
    val ROUND_TARGET_LIST = listOf(20000, 32000, 25000, 55000, 75000, 50000, 100000, 60000, 130000, 75000)

    // 无尽模式每关递增比例，需与客户端 PinballView.vue 的 endlessRatioText 保持一致
    const val ENDLESS_TARGET_RATIO = 1.1
    private const val ENDLESS_PINBALL_BASE_TARGET = 130000
    private const val ENDLESS_BRICK_BASE_TARGET = 75000

    // 无尽模式每隔几关出现一次打砖块，需与客户端 pinballConfig.ts 的 pinballStageKind 保持一致
    private const val ENDLESS_BRICK_INTERVAL = 3
    const val BEANS_PER_ROUND = 10
    const val WIN_BONUS_BEANS = 20
    const val DAILY_BEAN_LIMIT = 200
    const val MAX_SLOT_COUNT = 14
    private const val MAX_BUMPER_LEVEL = 5

    // 以下摆放限制需与客户端 pinballConfig.ts 的 PINBALL_PLACE_RULE 保持一致
    private const val PLACE_MIN_X = 50
    private const val PLACE_MAX_X = 430
    private const val PLACE_MIN_Y = 50
    private const val PLACE_MAX_Y = 450
    private const val PLACE_MIN_DISTANCE = 72
    private const val INITIAL_BUMPER_COUNT = 8
    private const val MAX_ROUND_SCORE = 1_000_000_000
    private const val MAX_RECORD_COUNT = 5
    private const val REWARD_CHOICE_COUNT = 3

    private val itemService: ItemService
        get() = SingletonFactory.getInst(ItemService::class.java)

    /*
     功能：创建新的弹球对局；已有未完成对局时保留原存档供玩家继续。
     */
    fun handlePinballStart(player: Player): ErrorCode {
        val pinballData = player.dbPlayer.pinballData
        if (pinballData.run != null) {
            return ErrorCode.ErrOk
        }
        if (player.isInAnyMatchQueue || player.activeGameType != GameType.GameUnknown) {
            return ErrorCode.PinballUnavailable
        }
        val runId = pinballData.lastRunId + 1
        val bumper = PinballObstacleType.PinballObstacleBumper.number
        val runData = PinballRunData(
            runId = runId,
            phase = PinballPhase.PinballPhaseReady.number,
            balls = listOf(
                PinballBallData(),
                PinballBallData(),
                PinballBallData(),
                PinballBallData(split = true),
                PinballBallData(giant = true),
                PinballBallData(rainbow = true),
            ),
            obstacles = List(INITIAL_BUMPER_COUNT) { bumper },
            slotCount = INITIAL_BUMPER_COUNT,
            seed = Random.nextInt(1, Int.MAX_VALUE),
            startedAt = GameClock.now(),
        )
        updateData(player, pinballData.copy(lastRunId = runId, run = runData))
        return ErrorCode.ErrOk
    }

    /*
     功能：校验摆放区域、机关间距与本局拥有的机关数量，保存准备阶段的机关部署。
     */
    fun handlePinballDeploy(player: Player, request: PinballDeployReq): ErrorCode {
        val pinballData = player.dbPlayer.pinballData
        val runData = findRun(pinballData, request.runId, request.version) ?: return ErrorCode.PinballStateConflict
        if (runData.phase != PinballPhase.PinballPhaseReady.number) {
            return ErrorCode.PinballStateConflict
        }
        val placementList = request.placementsList.map {
            PinballPlacementData(obstacle = it.obstacleValue, x = it.x, y = it.y)
        }
        if (placementList.size > runData.slotCount ||
            placementList.any { !isInPlaceArea(it) } ||
            hasCrowdedPlacement(placementList)
        ) {
            return ErrorCode.ErrInvalidParam
        }
        val remainingObstacleList = runData.obstacles.toMutableList()
        for (placement in placementList) {
            if (!remainingObstacleList.remove(placement.obstacle)) {
                return ErrorCode.ErrInvalidParam
            }
        }
        updateData(
            player,
            pinballData.copy(run = runData.copy(version = runData.version + 1, placements = placementList)),
        )
        return ErrorCode.ErrOk
    }

    /*
     功能：准备阶段增加一个可部署数量并发放玩家选择的机关，由玩家自行摆放；后续可在此处接入广告奖励校验。
     */
    fun handlePinballAddSlot(player: Player, request: PinballAddSlotReq): ErrorCode {
        val pinballData = player.dbPlayer.pinballData
        val runData = findRun(pinballData, request.runId, request.version) ?: return ErrorCode.PinballStateConflict
        if (runData.phase != PinballPhase.PinballPhaseReady.number) {
            return ErrorCode.PinballStateConflict
        }
        val allowedObstacleSet = setOf(
            PinballObstacleType.PinballObstacleBumper.number,
            PinballObstacleType.PinballObstacleMultiplier.number,
            PinballObstacleType.PinballObstacleSplitter.number,
        )
        if (request.obstacleValue !in allowedObstacleSet || runData.slotCount >= MAX_SLOT_COUNT) {
            return ErrorCode.ErrInvalidParam
        }
        updateData(
            player,
            pinballData.copy(
                run = runData.copy(
                    version = runData.version + 1,
                    slotCount = runData.slotCount + 1,
                    obstacles = runData.obstacles + request.obstacleValue,
                ),
            ),
        )
        return ErrorCode.ErrOk
    }

    /*
     功能：校验并结算一个回合；达标后生成奖励并进入下一关或无尽模式，未达标则结束对局。
     */
    fun handlePinballRoundSettle(player: Player, request: PinballRoundSettleReq): ErrorCode {
        val pinballData = player.dbPlayer.pinballData
        val runData = findRun(pinballData, request.runId, request.version) ?: return ErrorCode.PinballStateConflict
        if (runData.phase != PinballPhase.PinballPhaseReady.number || runData.round != request.round) {
            return ErrorCode.PinballStateConflict
        }
        if (request.score < 0 || request.score > MAX_ROUND_SCORE) {
            return ErrorCode.ErrInvalidParam
        }
        val scoredRun = runData.copy(
            version = runData.version + 1,
            bestRoundScore = maxOf(runData.bestRoundScore, request.score.toLong()),
        )
        if (request.score < targetScore(runData.round)) {
            // 已通关 10 关后无尽关卡失败，仍按通关结算
            val reason = if (runData.clearedRounds >= ROUND_TARGET_LIST.size) {
                PinballEndReason.PinballEndWin
            } else {
                PinballEndReason.PinballEndLose
            }
            finishRun(player, scoredRun, reason)
            return ErrorCode.ErrOk
        }
        val clearedRun = scoredRun.copy(clearedRounds = scoredRun.clearedRounds + 1)
        val rewardPoolList = mutableListOf(
            PinballRewardType.PinballRewardExtraBalls,
            PinballRewardType.PinballRewardSplit,
            PinballRewardType.PinballRewardGiant,
            PinballRewardType.PinballRewardRainbow,
        )
        // 碰撞体满级后不再提供升级选项
        if (runData.bumperLevel < MAX_BUMPER_LEVEL) {
            rewardPoolList.add(PinballRewardType.PinballRewardUpgradeBumper)
        }
        val rewardChoiceList = rewardPoolList.shuffled().take(REWARD_CHOICE_COUNT).map { it.number }
        updateData(
            player,
            pinballData.copy(
                run = clearedRun.copy(
                    phase = PinballPhase.PinballPhaseReward.number,
                    rewardChoices = rewardChoiceList,
                ),
            ),
        )
        return ErrorCode.ErrOk
    }

    /*
     功能：校验玩家选择的回合奖励，增加本局弹球或升级碰撞体并进入下一回合。
     */
    fun handlePinballReward(player: Player, request: PinballRewardReq): ErrorCode {
        val pinballData = player.dbPlayer.pinballData
        val runData = findRun(pinballData, request.runId, request.version) ?: return ErrorCode.PinballStateConflict
        if (runData.phase != PinballPhase.PinballPhaseReward.number) {
            return ErrorCode.PinballStateConflict
        }
        if (request.rewardValue !in runData.rewardChoices) {
            return ErrorCode.ErrInvalidParam
        }
        var nextRun = runData.copy(
            version = runData.version + 1,
            phase = PinballPhase.PinballPhaseReady.number,
            round = runData.round + 1,
            rewardChoices = emptyList(),
        )
        nextRun = when (request.reward) {
            PinballRewardType.PinballRewardExtraBalls -> {
                nextRun.copy(balls = nextRun.balls + listOf(PinballBallData(), PinballBallData()))
            }
            PinballRewardType.PinballRewardSplit -> {
                nextRun.copy(balls = nextRun.balls + PinballBallData(split = true))
            }
            PinballRewardType.PinballRewardGiant -> {
                nextRun.copy(balls = nextRun.balls + PinballBallData(giant = true))
            }
            PinballRewardType.PinballRewardRainbow -> {
                nextRun.copy(balls = nextRun.balls + PinballBallData(rainbow = true))
            }
            PinballRewardType.PinballRewardUpgradeBumper -> {
                nextRun.copy(bumperLevel = (nextRun.bumperLevel + 1).coerceAtMost(MAX_BUMPER_LEVEL))
            }
            // 倍率、分裂机关暂不发放，保留处理以兼容更新前已生成的奖励选项
            PinballRewardType.PinballRewardMultiplier -> {
                addObstacle(nextRun, PinballObstacleType.PinballObstacleMultiplier.number)
            }
            PinballRewardType.PinballRewardSplitter -> {
                addObstacle(nextRun, PinballObstacleType.PinballObstacleSplitter.number)
            }
            PinballRewardType.PinballRewardNone,
            PinballRewardType.UNRECOGNIZED -> {
                return ErrorCode.ErrInvalidParam
            }
        }
        updateData(player, pinballData.copy(run = nextRun))
        return ErrorCode.ErrOk
    }

    /*
     功能：放弃或主动结束当前弹球对局；已通关 10 关时按通关结算。
     */
    fun handlePinballAbandon(player: Player, request: PinballAbandonReq): ErrorCode {
        val runData = findRun(player.dbPlayer.pinballData, request.runId, request.version)
            ?: return ErrorCode.PinballStateConflict
        // 通关 10 关后主动结束，按通关结算
        val reason = if (runData.clearedRounds >= ROUND_TARGET_LIST.size) {
            PinballEndReason.PinballEndWin
        } else {
            PinballEndReason.PinballEndAbandon
        }
        finishRun(player, runData, reason)
        return ErrorCode.ErrOk
    }

    /*
     功能：按关卡返回目标分数；超过 10 关后进入无尽模式，弹球关与打砖块关各自以基础目标按固定比例递增。
     */
    fun targetScore(round: Int): Int {
        if (round <= 0) {
            return ROUND_TARGET_LIST.first()
        }
        if (round <= ROUND_TARGET_LIST.size) {
            return ROUND_TARGET_LIST[round - 1]
        }
        val endlessRound = round - ROUND_TARGET_LIST.size
        val baseTarget = if (endlessRound % ENDLESS_BRICK_INTERVAL == 0) {
            ENDLESS_BRICK_BASE_TARGET
        } else {
            ENDLESS_PINBALL_BASE_TARGET
        }
        var score = baseTarget.toDouble()
        repeat(endlessRound) {
            score *= ENDLESS_TARGET_RATIO
        }
        return score.toInt().coerceAtMost(MAX_ROUND_SCORE)
    }

    /*
     功能：判断机关中心是否位于允许摆放的区域内，底部挡板与坑洞附近不允许摆放。
     */
    fun isInPlaceArea(placement: PinballPlacementData): Boolean {
        return placement.x in PLACE_MIN_X..PLACE_MAX_X && placement.y in PLACE_MIN_Y..PLACE_MAX_Y
    }

    private fun hasCrowdedPlacement(placementList: List<PinballPlacementData>): Boolean {
        for (firstIndex in placementList.indices) {
            for (secondIndex in firstIndex + 1 until placementList.size) {
                val deltaX = placementList[firstIndex].x - placementList[secondIndex].x
                val deltaY = placementList[firstIndex].y - placementList[secondIndex].y
                if (deltaX * deltaX + deltaY * deltaY < PLACE_MIN_DISTANCE * PLACE_MIN_DISTANCE) {
                    return true
                }
            }
        }
        return false
    }

    private fun findRun(pinballData: PinballPlayerData, runId: Long, version: Int): PinballRunData? {
        val runData = pinballData.run ?: return null
        if (runData.runId != runId || runData.version != version) {
            return null
        }
        return runData
    }

    // 奖励机关进入库存并同步增加可部署数量，达到上限后只能与场上机关替换
    private fun addObstacle(runData: PinballRunData, obstacle: Int): PinballRunData {
        return runData.copy(
            obstacles = runData.obstacles + obstacle,
            slotCount = (runData.slotCount + 1).coerceAtMost(MAX_SLOT_COUNT),
        )
    }

    // 清除当前存档、更新长期统计并一次性发放欢乐豆，后续重复结算会因存档不存在而被拒绝
    private fun finishRun(player: Player, runData: PinballRunData, reason: PinballEndReason) {
        val pinballData = player.dbPlayer.pinballData
        val today = GameClock.today()
        val rewardDay = pinballData.rewardDay
        val isNewDay = rewardDay == null || today > rewardDay
        val usedBeans = if (isNewDay) {
            0
        } else {
            pinballData.dailyRewardBeans
        }
        val isWin = reason == PinballEndReason.PinballEndWin
        val bonusBeans = if (isWin) {
            WIN_BONUS_BEANS
        } else {
            0
        }
        val earnedBeans = runData.clearedRounds * BEANS_PER_ROUND + bonusBeans
        val winIncrement = if (isWin) {
            1
        } else {
            0
        }
        val rewardBeans = minOf(earnedBeans, (DAILY_BEAN_LIMIT - usedBeans).coerceAtLeast(0))
        val recordData = PinballRecordData(
            runId = runData.runId,
            reason = reason.number,
            round = runData.round,
            score = runData.bestRoundScore,
            rewardBeans = rewardBeans,
            startedAt = runData.startedAt,
            finishedAt = GameClock.now(),
        )
        updateData(
            player,
            pinballData.copy(
                highestRoundScore = maxOf(pinballData.highestRoundScore, runData.bestRoundScore),
                totalGames = pinballData.totalGames + 1,
                winGames = pinballData.winGames + winIncrement,
                run = null,
                records = (listOf(recordData) + pinballData.records).take(MAX_RECORD_COUNT),
                rewardDay = if (isNewDay) {
                    today
                } else {
                    rewardDay
                },
                dailyRewardBeans = usedBeans + rewardBeans,
            ),
        )
        if (rewardBeans > 0) {
            itemService.addItems(player, mapOf(ItemConfigModule.ITEM_BEANS to rewardBeans.toLong()))
        }
    }

    private fun updateData(player: Player, pinballData: PinballPlayerData) {
        player.dbPlayer = player.dbPlayer.copy(pinballData = pinballData)
    }
}
