package game.game.modules.go.manager

import game.common.db.DbGoReplay
import game.common.modules.go.GoReplayArchiveService
import game.common.service.IService
import game.common.service.SingletonFactory
import game.proto.GoMoveRecord
import game.proto.GoReplayListResp
import game.proto.GoReplayPlayResp
import game.proto.GoReplaySeat
import game.proto.GoReplaySummary

/*
 功能：组装围棋对局摘要和完整棋谱对应的客户端协议。
 */
object GoReplayProtoManager : IService {
    private val goReplayArchiveService: GoReplayArchiveService
        get() = SingletonFactory.getInst(GoReplayArchiveService::class.java)

    /*
     功能：将当前玩家可查看的围棋棋谱摘要组装成历史列表响应。
     */
    fun toListResponse(playerReplays: List<DbGoReplay>): GoReplayListResp =
        GoReplayListResp.newBuilder().addAllGames(playerReplays.map(::toSummary)).build()

    /*
     功能：按对局原始顺序组装围棋完整棋谱响应（步数从 1 开始，附带数子终局死子）。
     */
    fun toPlayResponse(dbReplay: DbGoReplay): GoReplayPlayResp {
        val playerIdByColor = dbReplay.players.associate { participant -> participant.color to participant.playerId }
        return GoReplayPlayResp.newBuilder()
            .setReplayId(dbReplay._id)
            .setBoardSize(dbReplay.boardSize)
            .addAllMoves(dbReplay.moves.mapIndexed { moveIndex, recordedMove ->
                GoMoveRecord.newBuilder()
                    .setStep(moveIndex + 1)
                    .setX(recordedMove.x)
                    .setY(recordedMove.y)
                    .setColorValue(recordedMove.color)
                    .setPlayerId(playerIdByColor[recordedMove.color] ?: 0L)
                    .setIsPass(recordedMove.isPass)
                    .build()
            })
            .addAllDeadStones(dbReplay.deadStones)
            .build()
    }

    /*
     功能：组装围棋棋谱编号、双方执子、结束时间、手数、结果与数子得分。
     */
    private fun toSummary(dbReplay: DbGoReplay): GoReplaySummary =
        GoReplaySummary.newBuilder()
            .setReplayId(dbReplay._id)
            .setBoardSize(dbReplay.boardSize)
            .setEndedAt(dbReplay.endedAt.toEpochMilliseconds())
            .setExpiresAt((dbReplay.endedAt + goReplayArchiveService.retention).toEpochMilliseconds())
            .setMoveCount(dbReplay.moveCount)
            .setReasonValue(dbReplay.endReason)
            .setWinnerColorValue(dbReplay.winnerColor)
            .setBlackScore(dbReplay.blackScore)
            .setWhiteScore(dbReplay.whiteScore)
            .addAllPlayers(dbReplay.players.map { participant ->
                GoReplaySeat.newBuilder()
                    .setPlayerId(participant.playerId)
                    .setNickname(participant.nickname)
                    .setColorValue(participant.color)
                    .build()
            }).build()
}
