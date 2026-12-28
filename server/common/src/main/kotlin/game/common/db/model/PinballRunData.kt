package game.common.db.model

import kotlinx.serialization.Contextual
import kotlinx.serialization.Serializable
import kotlin.time.Instant

/** 玩家未完成的弹球对局存档，只保存回合之间的逻辑进度。 */
@Serializable
data class PinballRunData(
    val saveVersion: Int = 1,
    val runId: Long,
    val version: Int = 1,
    val phase: Int,
    val round: Int = 1,
    val clearedRounds: Int = 0,
    val bestRoundScore: Long = 0L,
    val balls: List<PinballBallData> = emptyList(),
    val rewardChoices: List<Int> = emptyList(),
    val obstacles: List<Int> = emptyList(),
    val placements: List<PinballPlacementData> = emptyList(),
    val seed: Int = 0,
    val slotCount: Int = 0,
    val bumperLevel: Int = 1,
    @Contextual val startedAt: Instant,
)
