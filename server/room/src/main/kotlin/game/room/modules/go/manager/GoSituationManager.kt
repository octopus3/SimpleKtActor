package game.room.modules.go.manager

import game.common.actor.ActorManagerService
import game.common.service.IService
import game.common.service.SingletonFactory
import game.proto.ErrorCode
import game.proto.GoPieceColor
import game.proto.GoSituationResp
import game.room.modules.go.actor.GoRoomActor
import game.room.modules.go.actor.GoRoomActorId
import game.rpc.proto.GoGtpMove
import game.rpc.proto.GoRoomSituationAnswer
import game.rpc.proto.GoRoomSituationAsk
import game.rpc.proto.GoRoomSituationSnapshotAnswer
import game.rpc.proto.GoRoomSituationSnapshotAsk

/*
 功能：围棋形势判断管理器：在房间 Actor 内复制棋盘快照，在 Actor 外用 KataGo 归属分析判定死子与地，按中国规则估算双方目数。
 */
object GoSituationManager : IService {
    // 空点归属绝对值达到该阈值才计为某方的地，否则视为未定
    private const val TERRITORY_OWNERSHIP_THRESHOLD = 0.5

    private val actorManagerService: ActorManagerService
        get() = SingletonFactory.getInst(ActorManagerService::class.java)

    private val kataGoEngineManager: KataGoEngineManager
        get() = SingletonFactory.getInst(KataGoEngineManager::class.java)

    private val goCountingManager: GoCountingManager
        get() = SingletonFactory.getInst(GoCountingManager::class.java)

    /*
     功能：受理形势判断：先向 GoRoomActor 读取棋盘快照，再在 Actor 外查询 KataGo 归属并组装结果；引擎不可用返回 GoSituationUnavailable，由客户端退回本地估算。
     */
    suspend fun callGoSituation(request: GoRoomSituationAsk): GoRoomSituationAnswer {
        val snapshotAnswer = actorManagerService.callProto<GoRoomActorId, GoRoomSituationSnapshotAsk, GoRoomSituationSnapshotAnswer>(
            GoRoomActorId(request.roomId),
            GoRoomSituationSnapshotAsk.newBuilder()
                .setRoomId(request.roomId)
                .setPlayerId(request.playerId)
                .build(),
        ) ?: return buildAnswer(GoSituationResp.newBuilder().setCode(ErrorCode.GoRoomNotFound).build())
        if (snapshotAnswer.code != ErrorCode.ErrOk) {
            return buildAnswer(GoSituationResp.newBuilder().setCode(snapshotAnswer.code).build())
        }

        val gtpMoveList = snapshotAnswer.movesList.map { gtpMove -> gtpMove.color to gtpMove.coordinate }
        val ownershipList = kataGoEngineManager.queryOwnership(
            snapshotAnswer.boardSize,
            GoRoomGameManager.KOMI_TENTHS / 10.0,
            gtpMoveList,
        ) ?: return buildAnswer(
            GoSituationResp.newBuilder()
                .setCode(ErrorCode.GoSituationUnavailable)
                .setStep(snapshotAnswer.step)
                .build(),
        )
        return buildAnswer(buildSituationResp(snapshotAnswer, ownershipList))
    }

    /*
     功能：在 GoRoomActor 邮箱内校验请求者为房间棋手且对局未结束，复制当前棋盘与 GTP 着手序列。
     */
    fun handleGoRoomSituationSnapshot(actor: GoRoomActor, request: GoRoomSituationSnapshotAsk): GoRoomSituationSnapshotAnswer {
        if (!actor.hasState()) {
            return GoRoomSituationSnapshotAnswer.newBuilder().setCode(ErrorCode.GoRoomNotFound).build()
        }
        val state = actor.state
        if (!state.playerId2RoomPlayerStateMap.containsKey(request.playerId)) {
            return GoRoomSituationSnapshotAnswer.newBuilder().setCode(ErrorCode.GoRoomNotFound).build()
        }
        if (state.finished) {
            return GoRoomSituationSnapshotAnswer.newBuilder().setCode(ErrorCode.GoGameAlreadyFinished).build()
        }
        val board = state.board
        val gtpMoveList = kataGoEngineManager.buildGtpMoveList(board).map { (gtpColor, gtpCoordinate) ->
            GoGtpMove.newBuilder()
                .setColor(gtpColor)
                .setCoordinate(gtpCoordinate)
                .build()
        }
        return GoRoomSituationSnapshotAnswer.newBuilder()
            .setCode(ErrorCode.ErrOk)
            .setBoardSize(board.boardSize)
            .setStep(board.totalSteps)
            .addAllCells(board.cells.toList())
            .addAllMoves(gtpMoveList)
            .build()
    }

    // 死子按对方计；空点按归属阈值计地；活子计本方，白方另加贴目
    private fun buildSituationResp(snapshotAnswer: GoRoomSituationSnapshotAnswer, ownershipList: List<Double>): GoSituationResp {
        val cellSnapshot = snapshotAnswer.cellsList.toIntArray()
        val deadIndexSet = goCountingManager.collectDeadStones(cellSnapshot, ownershipList).toSet()
        val ownerList = ArrayList<Int>(cellSnapshot.size)
        var blackPoints = 0
        var whitePoints = 0
        for (index in cellSnapshot.indices) {
            val owner = resolvePointOwner(cellSnapshot[index], index in deadIndexSet, ownershipList[index])
            ownerList.add(owner)
            if (owner > 0) {
                blackPoints++
            } else if (owner < 0) {
                whitePoints++
            }
        }
        return GoSituationResp.newBuilder()
            .setCode(ErrorCode.ErrOk)
            .setStep(snapshotAnswer.step)
            .addAllOwnership(ownerList)
            .addAllDeadStones(deadIndexSet.sorted())
            .setBlackScore(blackPoints * 10)
            .setWhiteScore(whitePoints * 10 + GoRoomGameManager.KOMI_TENTHS)
            .build()
    }

    // 返回 1 属黑、-1 属白、0 未定
    private fun resolvePointOwner(cellColor: Int, isDead: Boolean, ownership: Double): Int {
        return when (cellColor) {
            GoPieceColor.GoBlack.number -> {
                if (isDead) {
                    -1
                } else {
                    1
                }
            }
            GoPieceColor.GoWhite.number -> {
                if (isDead) {
                    1
                } else {
                    -1
                }
            }
            else -> {
                if (ownership >= TERRITORY_OWNERSHIP_THRESHOLD) {
                    1
                } else if (ownership <= -TERRITORY_OWNERSHIP_THRESHOLD) {
                    -1
                } else {
                    0
                }
            }
        }
    }

    private fun buildAnswer(response: GoSituationResp): GoRoomSituationAnswer {
        return GoRoomSituationAnswer.newBuilder().setResponse(response).build()
    }
}
