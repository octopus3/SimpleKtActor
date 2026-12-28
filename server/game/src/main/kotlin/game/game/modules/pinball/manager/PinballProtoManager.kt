package game.game.modules.pinball.manager

import game.common.db.model.PinballPlayerData
import game.common.service.IService
import game.proto.PinballBall
import game.proto.PinballObstacleType
import game.proto.PinballPlacement
import game.proto.PinballRewardType
import game.proto.PinballProfile
import game.proto.PinballRecord
import game.proto.PinballRun

/*
 功能：组装下发给客户端的弹球资料、对局存档与历史记录。
 */
object PinballProtoManager : IService {
    /*
     功能：将玩家弹球持久化数据转换为客户端协议，并附带当前回合目标与奖励规则。
     */
    fun toProfile(pinballData: PinballPlayerData): PinballProfile {
        val profileBuilder = PinballProfile.newBuilder()
            .setHighestScore(pinballData.highestScore)
            .setTotalGames(pinballData.totalGames)
            .setWinGames(pinballData.winGames)
            .setBeansPerRound(PinballManager.BEANS_PER_ROUND)
            .setWinBonusBeans(PinballManager.WIN_BONUS_BEANS)
            .setDailyBeanLimit(PinballManager.DAILY_BEAN_LIMIT)
        val runData = pinballData.run
        if (runData != null) {
            profileBuilder.setRun(
                PinballRun.newBuilder()
                    .setRunId(runData.runId)
                    .setVersion(runData.version)
                    .setPhaseValue(runData.phase)
                    .setRound(runData.round)
                    .setTotalRounds(PinballManager.ROUND_TARGET_LIST.size)
                    .setTargetScore(PinballManager.ROUND_TARGET_LIST[runData.round - 1])
                    .setSlotCount(runData.slotCount)
                    .setMaxSlotCount(PinballManager.MAX_SLOT_COUNT)
                    .setTotalScore(runData.totalScore)
                    .addAllBalls(
                        runData.balls.map {
                            PinballBall.newBuilder()
                                .setSplit(it.split)
                                .setGiant(it.giant)
                                .setRainbow(it.rainbow)
                                .build()
                        },
                    )
                    .addAllRewardChoices(runData.rewardChoices.mapNotNull { PinballRewardType.forNumber(it) })
                    .addAllObstacles(runData.obstacles.mapNotNull { PinballObstacleType.forNumber(it) })
                    .addAllPlacements(
                        runData.placements.map {
                            PinballPlacement.newBuilder()
                                .setSlot(it.slot)
                                .setObstacleValue(it.obstacle)
                                .build()
                        },
                    )
                    .setSeed(runData.seed)
                    .build(),
            )
        }
        for (recordData in pinballData.records) {
            profileBuilder.addRecords(
                PinballRecord.newBuilder()
                    .setRunId(recordData.runId)
                    .setReasonValue(recordData.reason)
                    .setRound(recordData.round)
                    .setScore(recordData.score)
                    .setRewardBeans(recordData.rewardBeans)
                    .build(),
            )
        }
        return profileBuilder.build()
    }
}
