package game.room.modules.go.model

/*
 功能：KataGo 给出的 AI 着手（虚着或棋盘坐标）。
 */
data class GoAiMoveResult(
    val isPass: Boolean,
    val x: Int = -1,
    val y: Int = -1,
)
