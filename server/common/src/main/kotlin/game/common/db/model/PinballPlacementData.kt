package game.common.db.model

import kotlinx.serialization.Serializable

/** 弹球存档中的机关部署位置，坐标为机关中心在 480×640 场地中的位置。 */
@Serializable
data class PinballPlacementData(
    val obstacle: Int = 0,
    val x: Int = 0,
    val y: Int = 0,
)
