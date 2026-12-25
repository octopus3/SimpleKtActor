package game.common.db.model

import kotlinx.serialization.Serializable

/**
 * 围棋棋谱参与者终局快照。
 */
@Serializable
data class GoReplayParticipant(val playerId: Long, val nickname: String, val color: Int)
