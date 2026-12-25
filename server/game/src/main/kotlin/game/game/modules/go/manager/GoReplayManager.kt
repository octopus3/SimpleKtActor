package game.game.modules.go.manager

import game.common.modules.go.GoReplayArchiveService
import game.common.service.IService
import game.common.service.SingletonFactory
import game.game.modules.player.PlayerService
import game.game.modules.player.model.Player
import game.proto.ErrorCode
import game.proto.GoReplayListResp
import game.proto.GoReplayPlayReq
import game.proto.GoReplayPlayResp
import io.github.oshai.kotlinlogging.KotlinLogging
import kotlinx.coroutines.CancellationException

/*
 功能：Game 侧围棋 72 小时棋谱列表与播放查询管理器。
 */
object GoReplayManager : IService {
    private val logger = KotlinLogging.logger {}

    private val goReplayArchiveService: GoReplayArchiveService
        get() = SingletonFactory.getInst(GoReplayArchiveService::class.java)

    private val goReplayProtoManager: GoReplayProtoManager
        get() = SingletonFactory.getInst(GoReplayProtoManager::class.java)

    private val playerService: PlayerService
        get() = SingletonFactory.getInst(PlayerService::class.java)

    /*
     功能：根据当前玩家 ID 查询未过期围棋对局，向客户端发送按结束时间倒序的摘要。
     */
    suspend fun handleGoReplayList(player: Player) {
        val replayListResponse = try {
            goReplayProtoManager.toListResponse(goReplayArchiveService.listForPlayer(player.playerId))
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            logger.error(failure) { "读取围棋对局历史失败: playerId=${player.playerId}" }
            GoReplayListResp.newBuilder().setCode(ErrorCode.ErrServerBusy).build()
        }
        playerService.postToClient(player, replayListResponse)
    }

    /*
     功能：按围棋棋谱 ID 校验参赛身份和有效期，向当前玩家发送完整着手序列。
     */
    suspend fun handleGoReplayPlay(player: Player, replayPlayRequest: GoReplayPlayReq) {
        val replayId = replayPlayRequest.replayId
        val replayPlayResponse = try {
            val dbReplay = goReplayArchiveService.findForPlayer(player.playerId, replayId)
            if (dbReplay == null) {
                GoReplayPlayResp.newBuilder().setReplayId(replayId).setCode(ErrorCode.GoReplayUnavailable).build()
            } else {
                goReplayProtoManager.toPlayResponse(dbReplay)
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            logger.error(failure) { "读取围棋棋谱失败: replayId=$replayId" }
            GoReplayPlayResp.newBuilder().setReplayId(replayId).setCode(ErrorCode.ErrServerBusy).build()
        }
        playerService.postToClient(player, replayPlayResponse)
    }
}
