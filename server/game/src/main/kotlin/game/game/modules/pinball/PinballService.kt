package game.game.modules.pinball

import com.google.protobuf.Message
import game.common.service.IService
import game.common.service.SingletonFactory
import game.game.modules.pinball.manager.PinballManager
import game.game.modules.pinball.manager.PinballProtoManager
import game.game.modules.player.PlayerService
import game.game.modules.player.model.Player
import game.game.modules.rank.RankService
import game.proto.ErrorCode
import game.proto.PinballAbandonReq
import game.proto.PinballAbandonResp
import game.proto.PinballAddSlotReq
import game.proto.PinballAddSlotResp
import game.proto.PinballDeployReq
import game.proto.PinballDeployResp
import game.proto.PinballInfoResp
import game.proto.PinballRewardReq
import game.proto.PinballRewardResp
import game.proto.PinballRoundSettleReq
import game.proto.PinballRoundSettleResp
import game.proto.PinballStartResp
import io.github.oshai.kotlinlogging.KotlinLogging
import kotlinx.coroutines.CancellationException

/*
 功能：Game 节点弹球 Roguelike 领域唯一对外入口，负责对局存档、回合结算与奖励同步。
 */
object PinballService : IService {
    private val pinballManager: PinballManager
        get() = SingletonFactory.getInst(PinballManager::class.java)

    private val pinballProtoManager: PinballProtoManager
        get() = SingletonFactory.getInst(PinballProtoManager::class.java)

    private val playerService: PlayerService
        get() = SingletonFactory.getInst(PlayerService::class.java)

    private val rankService: RankService
        get() = SingletonFactory.getInst(RankService::class.java)

    private val logger = KotlinLogging.logger {}

    /*
     功能：处理查询弹球资料请求，返回长期统计与未完成对局。
     */
    fun handlePinballInfo(player: Player) {
        playerService.postToClient(
            player,
            PinballInfoResp.newBuilder()
                .setCode(ErrorCode.ErrOk)
                .setProfile(pinballProtoManager.toProfile(player.dbPlayer.pinballData))
                .build(),
        )
    }

    /*
     功能：处理开始弹球对局请求，创建或恢复当前玩家的对局。
     */
    suspend fun handlePinballStart(player: Player) {
        saveAndReply(player, pinballManager.handlePinballStart(player)) { code ->
            PinballStartResp.newBuilder()
                .setCode(code)
                .setProfile(pinballProtoManager.toProfile(player.dbPlayer.pinballData))
                .build()
        }
    }

    /*
     功能：处理弹球机关部署请求。
     */
    suspend fun handlePinballDeploy(player: Player, request: PinballDeployReq) {
        saveAndReply(player, pinballManager.handlePinballDeploy(player, request)) { code ->
            PinballDeployResp.newBuilder()
                .setCode(code)
                .setProfile(pinballProtoManager.toProfile(player.dbPlayer.pinballData))
                .build()
        }
    }

    /*
     功能：处理弹球新增可部署机关请求。
     */
    suspend fun handlePinballAddSlot(player: Player, request: PinballAddSlotReq) {
        saveAndReply(player, pinballManager.handlePinballAddSlot(player, request)) { code ->
            PinballAddSlotResp.newBuilder()
                .setCode(code)
                .setProfile(pinballProtoManager.toProfile(player.dbPlayer.pinballData))
                .build()
        }
    }

    /*
     功能：处理弹球回合结算请求。
     */
    suspend fun handlePinballRoundSettle(player: Player, request: PinballRoundSettleReq) {
        val settleCode = pinballManager.handlePinballRoundSettle(player, request)
        saveAndReply(player, settleCode) { code ->
            PinballRoundSettleResp.newBuilder()
                .setCode(code)
                .setProfile(pinballProtoManager.toProfile(player.dbPlayer.pinballData))
                .build()
        }
        if (settleCode == ErrorCode.ErrOk) {
            syncRank(player)
        }
    }

    /*
     功能：处理弹球选择回合奖励请求。
     */
    suspend fun handlePinballReward(player: Player, request: PinballRewardReq) {
        saveAndReply(player, pinballManager.handlePinballReward(player, request)) { code ->
            PinballRewardResp.newBuilder()
                .setCode(code)
                .setProfile(pinballProtoManager.toProfile(player.dbPlayer.pinballData))
                .build()
        }
    }

    /*
     功能：处理放弃弹球对局请求。
     */
    suspend fun handlePinballAbandon(player: Player, request: PinballAbandonReq) {
        val abandonCode = pinballManager.handlePinballAbandon(player, request)
        saveAndReply(player, abandonCode) { code ->
            PinballAbandonResp.newBuilder()
                .setCode(code)
                .setProfile(pinballProtoManager.toProfile(player.dbPlayer.pinballData))
                .build()
        }
        if (abandonCode == ErrorCode.ErrOk) {
            syncRank(player)
        }
    }

    // 同步弹球榜与豆子榜；榜单写入失败不影响结算结果，下次结算或登录时会重新同步
    private suspend fun syncRank(player: Player) {
        try {
            rankService.syncPlayerRank(player.dbPlayer)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            logger.error(failure) { "弹球排行榜同步失败: playerId=${player.playerId}" }
        }
    }

    private suspend fun saveAndReply(player: Player, code: ErrorCode, buildResponse: (ErrorCode) -> Message) {
        try {
            playerService.saveChangedProfile(player)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            // 内存中的变更保留，由定时存盘或下线存盘重试
            logger.error(failure) { "弹球存档写入失败: playerId=${player.playerId}" }
        }
        val latestRecord = player.dbPlayer.pinballData.records.firstOrNull()
        if (code == ErrorCode.ErrOk && player.dbPlayer.pinballData.run == null && latestRecord != null && latestRecord.rewardBeans > 0) {
            playerService.postPlayerInfoSync(player)
            playerService.postCenterUpdatePlayerBrief(player.dbPlayer, online = true)
        }
        playerService.postToClient(player, buildResponse(code))
    }
}
