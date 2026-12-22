package game.game.modules.go.manager

import game.common.mongo.Db
import game.common.rpc.Cluster
import game.common.service.IService
import game.common.service.SingletonFactory
import game.game.modules.player.PlayerService
import game.game.modules.player.actor.PlayerActor
import game.game.modules.rank.RankService
import game.proto.GameType
import game.rpc.proto.CenterUpdateBriefAsk
import game.rpc.proto.GameGoSettleAnswer
import game.rpc.proto.GameGoSettleAsk
import io.github.oshai.kotlinlogging.KotlinLogging

/*
 功能：Game 侧围棋终局结算管理器（在线经 PlayerActor 串行入账，离线直接落库），只结算豆子与积分。
 */
object GoSettleManager : IService {
    private val logger = KotlinLogging.logger {}

    private val rankService: RankService
        get() = SingletonFactory.getInst(RankService::class.java)

    private val playerService: PlayerService
        get() = SingletonFactory.getInst(PlayerService::class.java)

    /*
     功能：清除在线玩家的围棋房间绑定，把豆子与积分变化计入主档并同步榜单和客户端。
     */
    suspend fun applyGoSettlement(actor: PlayerActor, req: GameGoSettleAsk): GameGoSettleAnswer {
        if (!actor.hasState()) {
            return GameGoSettleAnswer.newBuilder().setOk(false).build()
        }
        val player = actor.state.player
        if (player.roomId == req.roomId && player.activeGameType == GameType.GameGo) {
            player.roomId = null
            player.roomNodeId = null
            player.activeGameType = GameType.GameUnknown
        }

        val newBeans = (player.dbPlayer.beans + req.beansDelta).coerceAtLeast(0L)
        val newScore = (player.dbPlayer.score + req.scoreDelta).coerceAtLeast(0)
        player.dbPlayer = player.dbPlayer.withBeans(newBeans).copy(score = newScore)

        rankService.syncPlayerRank(player.dbPlayer)
        playerService.postCenterUpdatePlayerBrief(player.dbPlayer, online = true)
        playerService.postPlayerInfoSync(player)
        return GameGoSettleAnswer.newBuilder()
            .setOk(true)
            .setNewBeans(newBeans)
            .setNewScore(newScore)
            .build()
    }

    /*
     功能：围棋对局结束时玩家已离线，直接落库更新豆子与积分并同步榜单和 Center 档案。
     */
    suspend fun applyOfflineGoSettlement(req: GameGoSettleAsk): GameGoSettleAnswer {
        val storedPlayer = Db.dbPlayer.findOne(req.playerId)
        if (storedPlayer == null) {
            logger.warn { "离线围棋对局结算找不到玩家文档: playerId=${req.playerId}" }
            return GameGoSettleAnswer.newBuilder().setOk(false).build()
        }

        val newBeans = (storedPlayer.beans + req.beansDelta).coerceAtLeast(0L)
        val newScore = (storedPlayer.score + req.scoreDelta).coerceAtLeast(0)
        val settledPlayer = storedPlayer.withBeans(newBeans).copy(score = newScore)
        Db.dbPlayer.replace(settledPlayer)
        rankService.syncPlayerRank(settledPlayer)
        Cluster.postCenter { stub ->
            stub.updatePlayerBrief(
                CenterUpdateBriefAsk.newBuilder()
                    .setBrief(settledPlayer.toBrief(online = false))
                    .build(),
            )
        }
        return GameGoSettleAnswer.newBuilder()
            .setOk(true)
            .setNewBeans(newBeans)
            .setNewScore(newScore)
            .build()
    }
}
