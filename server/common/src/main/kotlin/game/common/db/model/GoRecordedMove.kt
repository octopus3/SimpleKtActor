package game.common.db.model

import kotlinx.serialization.Serializable

/**
 * 围棋棋谱单手记录（虚着时坐标为 -1）。
 */
@Serializable
data class GoRecordedMove(val color: Int, val x: Int, val y: Int, val isPass: Boolean = false)
