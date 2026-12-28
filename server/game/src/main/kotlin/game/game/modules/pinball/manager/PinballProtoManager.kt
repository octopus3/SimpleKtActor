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
            .setHighestScore(pinballData.highestRoundScore)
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
                    .setTargetScore(PinballManager.targetScore(runData.round))
                    .setSlotCount(runData.slotCount)
                    .setMaxSlotCount(PinballManager.MAX_SLOT_COUNT)
                    .setBumperLevel(runData.bumperLevel)
                    .setBestRoundScore(runData.bestRoundScore)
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
                        // 旧存档的槽位部署没有坐标，不再下发
                        runData.placements.filter { PinballManager.isInPlaceArea(it) }.map {
                            PinballPlacement.newBuilder()
                                .setObstacleValue(it.obstacle)
                                .setX(it.x)
                                .setY(it.y)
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
