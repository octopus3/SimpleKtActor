package game.common.db.model

import kotlinx.serialization.Contextual
import kotlinx.serialization.Serializable
import kotlin.time.Instant

/** 玩家已结束的弹球对局记录。 */
@Serializable
data class PinballRecordData(
    val runId: Long,
    val reason: Int,
    val round: Int,
    val score: Long,
    val rewardBeans: Int,
    @Contextual val startedAt: Instant,
    @Contextual val finishedAt: Instant,
)
