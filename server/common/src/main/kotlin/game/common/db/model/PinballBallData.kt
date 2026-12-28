package game.common.db.model

import kotlinx.serialization.Serializable

/** 弹球存档中的单个弹球属性，全部为 false 表示普通球。 */
@Serializable
data class PinballBallData(
    val split: Boolean = false,
    val giant: Boolean = false,
    val rainbow: Boolean = false,
)
