package game.common.db.model

import kotlinx.serialization.Serializable

/** 弹球存档中的机关部署位置。 */
@Serializable
data class PinballPlacementData(
    val slot: Int = 0,
    val obstacle: Int = 0,
)
