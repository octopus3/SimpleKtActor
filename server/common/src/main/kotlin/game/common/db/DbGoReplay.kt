package game.common.db

import game.common.db.model.GoRecordedMove
import game.common.db.model.GoReplayParticipant
import game.common.mongo.DbDocument
import kotlinx.serialization.Contextual
import kotlinx.serialization.Serializable
import kotlin.time.Instant

/** 围棋棋谱使用独立序号，仅在终局写入一次（集合名：GoReplay）。历史列表投影不加载 moves 与 deadStones。 */
@Serializable
data class DbGoReplay(
    override val _id: Long,
    @Contextual val endedAt: Instant,
    val players: List<GoReplayParticipant>,
    val boardSize: Int,
    val moveCount: Int,
    val winnerColor: Int,
    val endReason: Int,
    val blackScore: Int = 0,
    val whiteScore: Int = 0,
    val moves: List<GoRecordedMove> = emptyList(),
    val deadStones: List<Int> = emptyList(),
) : DbDocument<Long>
