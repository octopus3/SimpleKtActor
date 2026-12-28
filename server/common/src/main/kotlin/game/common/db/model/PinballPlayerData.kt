package game.common.db.model

import kotlinx.datetime.LocalDate
import kotlinx.serialization.Contextual
import kotlinx.serialization.Serializable

/** 玩家弹球长期资料（内嵌于 DbPlayer.pinballData）。 */
@Serializable
data class PinballPlayerData(
    val lastRunId: Long = 0L,
    val highestRoundScore: Long = 0L,
    val totalGames: Int = 0,
    val winGames: Int = 0,
    val run: PinballRunData? = null,
    val records: List<PinballRecordData> = emptyList(),
    @Contextual val rewardDay: LocalDate? = null,
    val dailyRewardBeans: Int = 0,
) {
    /** 历史单关最高分，包含未结束对局中已结算的回合。 */
    fun topRoundScore(): Long {
        return maxOf(highestRoundScore, run?.bestRoundScore ?: 0L)
    }
}
