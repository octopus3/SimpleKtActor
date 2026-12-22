package game.room.modules.go.model

/*
 功能：向 KataGo 查询 AI 下一手所需的局面快照（在房间 Actor 内拷贝，计算期间不再访问棋盘）。
 */
data class GoAiMoveQuery(
    // 棋盘路数
    val boardSize: Int,
    // 白方贴目（目）
    val komi: Double,
    // KataGo humanSLProfile，如 rank_5k
    val aiProfile: String,
    // 已下着手，每项为 GTP 颜色（B/W）与 GTP 坐标（如 Q16、pass）
    val gtpMoveList: List<Pair<String, String>>,
    // 对手上一手是否为虚着
    val opponentJustPassed: Boolean,
)
