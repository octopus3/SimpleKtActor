package game.room.modules.go.model

/*
 功能：围棋数子结果（10 倍定点数，白方已含贴目）。
 */
data class GoAreaScore(
    val blackScore: Int,
    val whiteScore: Int,
)
