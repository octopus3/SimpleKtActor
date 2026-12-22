package game.game.modules.go.manager

import game.common.context.NodeContext
import game.common.modules.gomoku.config.GomokuConfigModule
import game.common.nacos.NodeId
import game.common.rpc.Cluster
import game.common.service.IService
import game.common.service.SingletonFactory
import game.game.modules.player.PlayerService
import game.game.modules.player.actor.PlayerActor
import game.game.modules.player.model.Player
import game.game.modules.rank.RankService
import game.proto.ErrorCode
import game.proto.GameType
import game.proto.GoMatchCancelResp
import game.proto.GoMatchStartResp
import game.proto.GoMatchSuccessPush
import game.rpc.proto.CenterCancelGoMatchAsk
import game.rpc.proto.CenterJoinGoMatchAsk
import game.rpc.proto.GameGoMatchSuccessAsk

/*
 功能：Game 侧围棋匹配入队、取消退款与匹配成功房间绑定管理器（入场费沿用五子棋全局配置）。
 */
object GoMatchManager : IService {
    private val rankService: RankService
        get() = SingletonFactory.getInst(RankService::class.java)

    private val playerService: PlayerService
        get() = SingletonFactory.getInst(PlayerService::class.java)

    /*
     功能：校验玩家状态并预扣入场费，匹配入队失败时退还豆子。
     */
    suspend fun handleGoMatchStart(player: Player) {
        val entryFee = GomokuConfigModule.matchEntryFee
        if (player.roomId != null) {
            postMatchStartResp(player, ErrorCode.GoAlreadyInRoom)
            return
        }
        if (player.isInAnyMatchQueue) {
            postMatchStartResp(player, ErrorCode.MatchAlreadyInQueue)
            return
        }
        if (player.dbPlayer.beans < entryFee) {
            postMatchStartResp(player, ErrorCode.BeanNotEnough)
            return
        }

        player.dbPlayer = player.dbPlayer.withBeans(player.dbPlayer.beans - entryFee)
        val joinAnswer = Cluster.callCenter { stub ->
            stub.joinGoMatch(
                CenterJoinGoMatchAsk.newBuilder()
                    .setBrief(player.dbPlayer.toBrief(online = true))
                    .setGameNodeId(NodeContext.selfNodeIdValue)
                    .build(),
            )
        }
        if (joinAnswer == null || joinAnswer.code != ErrorCode.ErrOk) {
            player.dbPlayer = player.dbPlayer.withBeans(player.dbPlayer.beans + entryFee)
            postMatchStartResp(player, joinAnswer?.code ?: ErrorCode.ErrServerBusy)
            return
        }

        // 入队时可能已即时配对并先收到匹配成功通知，此时不再标记为匹配中
        if (player.roomId == null) {
            player.matchingGameType = GameType.GameGo
            player.matchingTierId = 0
        }
        rankService.syncPlayerRank(player.dbPlayer)
        playerService.postToClient(
            player,
            GoMatchStartResp.newBuilder()
                .setCode(ErrorCode.ErrOk)
                .setRemainBeans(player.dbPlayer.beans)
                .setQueueSize(joinAnswer.queueSize)
                .build(),
        )
        playerService.postPlayerInfoSync(player)
    }

    /*
     功能：请求取消围棋匹配，仅在确认移出队列后退还入场费。
     */
    suspend fun handleGoMatchCancel(player: Player) {
        val cancelAnswer = Cluster.callCenter { stub ->
            stub.cancelGoMatch(
                CenterCancelGoMatchAsk.newBuilder()
                    .setPlayerId(player.playerId)
                    .build(),
            )
        }
        if (cancelAnswer == null) {
            playerService.postToClient(
                player,
                GoMatchCancelResp.newBuilder()
                    .setCode(ErrorCode.ErrServerBusy)
                    .setRemainBeans(player.dbPlayer.beans)
                    .build(),
            )
            return
        }

        if (cancelAnswer.removed) {
            if (player.matchingGameType == GameType.GameGo) {
                player.matchingGameType = GameType.GameUnknown
                player.matchingTierId = 0
            }
            player.dbPlayer = player.dbPlayer.withBeans(player.dbPlayer.beans + GomokuConfigModule.matchEntryFee)
            rankService.syncPlayerRank(player.dbPlayer)
            playerService.postPlayerInfoSync(player)
        }
        playerService.postToClient(
            player,
            GoMatchCancelResp.newBuilder()
                .setCode(cancelAnswer.code)
                .setRemainBeans(player.dbPlayer.beans)
                .build(),
        )
    }

    /*
     功能：将围棋匹配成功的玩家绑定到房间并向客户端推送对局信息。
     */
    fun applyGoMatchAssignment(actor: PlayerActor, req: GameGoMatchSuccessAsk) {
        if (!actor.hasState()) {
            return
        }
        val player = actor.state.player
        player.matchingGameType = GameType.GameUnknown
        player.matchingTierId = 0
        player.activeGameType = GameType.GameGo
        player.roomId = req.roomId
        player.roomNodeId = NodeId(req.roomNodeId)

        playerService.postToClient(
            player,
            GoMatchSuccessPush.newBuilder()
                .setRoomId(req.roomId)
                .setOpponentId(req.opponentId)
                .setOpponentName(req.opponentName)
                .setMyColor(req.myColor)
                .build(),
        )
    }

    private fun postMatchStartResp(player: Player, code: ErrorCode) {
        playerService.postToClient(
            player,
            GoMatchStartResp.newBuilder()
                .setCode(code)
                .setRemainBeans(player.dbPlayer.beans)
                .build(),
        )
    }
}
