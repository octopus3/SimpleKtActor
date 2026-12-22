package game.room.modules.go.model

import game.proto.GoMoveRecord
import game.proto.GoPieceColor

/*
 功能：围棋棋盘数据模型与规则状态机（提子、禁自杀、简单劫、虚着与中国规则数子），纯内存。
 */
class GoBoard(val boardSize: Int) {
    // 棋盘格子一维数组，索引 y*boardSize+x，值为 GoPieceColor 枚举值
    val cells: IntArray = IntArray(boardSize * boardSize)

    // 当前累计手数（含虚着）
    var totalSteps: Int = 0
        private set

    // 最后一手落子/虚着记录
    var lastMove: GoMoveRecord? = null
        private set

    // 连续虚着次数
    var consecutivePasses: Int = 0
        private set

    // 黑方累计提子数
    var blackCaptured: Int = 0
        private set

    // 白方累计提子数
    var whiteCaptured: Int = 0
        private set

    // 当前禁止立即回提的劫争点索引（无劫时为 -1）
    var koIndex: Int = -1
        private set

    // 从开局到现在的全部着手（含虚着），供 AI 引擎还原局面
    private val moveRecordList = mutableListOf<GoMoveRecord>()

    val moveRecords: List<GoMoveRecord>
        get() = moveRecordList

    /*
     功能：悔棋回退指定手数：截断历史着手并从空盘重放，完整还原棋盘、提子数、劫争点与连续虚着状态。
     */
    fun undoSteps(stepCount: Int): Boolean {
        if (stepCount <= 0 || stepCount > moveRecordList.size) {
            return false
        }
        val remainingRecords = moveRecordList.subList(0, moveRecordList.size - stepCount).toList()
        cells.fill(GoPieceColor.GoEmpty.number)
        totalSteps = 0
        lastMove = null
        consecutivePasses = 0
        blackCaptured = 0
        whiteCaptured = 0
        koIndex = -1
        moveRecordList.clear()
        for (record in remainingRecords) {
            if (record.isPass) {
                pass(record.color, record.playerId)
            } else {
                place(record.x, record.y, record.color, record.playerId)
            }
        }
        return true
    }

    /*
     功能：校验坐标是否在棋盘边界内。
     */
    fun isInBounds(x: Int, y: Int): Boolean {
        return x in 0 until boardSize && y in 0 until boardSize
    }

    /*
     功能：检查指定坐标是否为空位。
     */
    fun isEmpty(x: Int, y: Int): Boolean {
        return cells[y * boardSize + x] == GoPieceColor.GoEmpty.number
    }

    /*
     功能：校验落子是否合法（越界、占位、打劫、自杀），合法返回 null，否则返回违规类型。
     */
    fun checkPlace(x: Int, y: Int, color: GoPieceColor): GoPlaceViolation? {
        if (!isInBounds(x, y)) {
            return GoPlaceViolation.OUT_OF_BOUNDS
        }
        if (!isEmpty(x, y)) {
            return GoPlaceViolation.OCCUPIED
        }
        val index = y * boardSize + x
        if (index == koIndex) {
            return GoPlaceViolation.KO
        }
        cells[index] = color.number
        val capturesSomething = neighborsOf(index).any { neighborIndex ->
            cells[neighborIndex] == opponentNumber(color) && !hasLiberty(neighborIndex)
        }
        val selfHasLiberty = hasLiberty(index)
        cells[index] = GoPieceColor.GoEmpty.number
        if (!capturesSomething && !selfHasLiberty) {
            return GoPlaceViolation.SUICIDE
        }
        return null
    }

    /*
     功能：执行已通过 checkPlace 校验的落子，提掉无气的对方棋块并更新劫争点，返回被提子索引列表。
     */
    fun place(x: Int, y: Int, color: GoPieceColor, playerId: Long): List<Int> {
        val index = y * boardSize + x
        cells[index] = color.number
        val capturedIndexList = mutableListOf<Int>()
        for (neighborIndex in neighborsOf(index)) {
            if (cells[neighborIndex] == opponentNumber(color) && !hasLiberty(neighborIndex)) {
                val deadGroup = collectGroup(neighborIndex)
                for (deadIndex in deadGroup) {
                    cells[deadIndex] = GoPieceColor.GoEmpty.number
                }
                capturedIndexList.addAll(deadGroup)
            }
        }
        if (color == GoPieceColor.GoBlack) {
            blackCaptured += capturedIndexList.size
        } else {
            whiteCaptured += capturedIndexList.size
        }

        // 单子提单子且落子后只剩被提点一口气时形成劫，对方下一手不能立即回提
        val placedGroup = collectGroup(index)
        koIndex = if (capturedIndexList.size == 1 && placedGroup.size == 1 && countLiberties(placedGroup) == 1) {
            capturedIndexList[0]
        } else {
            -1
        }

        consecutivePasses = 0
        recordMove(x, y, color, playerId, isPass = false)
        return capturedIndexList
    }

    /*
     功能：执行虚着，清除劫争点并累加连续虚着次数。
     */
    fun pass(color: GoPieceColor, playerId: Long) {
        koIndex = -1
        consecutivePasses++
        recordMove(-1, -1, color, playerId, isPass = true)
    }

    /*
     功能：拒绝数子后继续对局时清零连续虚着次数，双方需重新各虚着一次才再次触发数子。
     */
    fun resetConsecutivePasses() {
        consecutivePasses = 0
    }

    /*
     功能：按中国规则数子（先提掉死子，再计活子 + 只被单色包围的空点），返回黑白双方 10 倍定点得分，白方已含贴目。
     */
    fun countAreaScore(komiTenths: Int, deadIndexSet: Set<Int> = emptySet()): GoAreaScore {
        val countingCells = cells.copyOf()
        for (deadIndex in deadIndexSet) {
            countingCells[deadIndex] = GoPieceColor.GoEmpty.number
        }
        var blackPoints = 0
        var whitePoints = 0
        val visited = BooleanArray(countingCells.size)
        for (index in countingCells.indices) {
            when (countingCells[index]) {
                GoPieceColor.GoBlack.number -> {
                    blackPoints++
                }
                GoPieceColor.GoWhite.number -> {
                    whitePoints++
                }
                else -> {
                    if (!visited[index]) {
                        val emptyRegion = collectEmptyRegion(countingCells, index, visited)
                        val borderColorSet = emptyRegion.flatMap { neighborsOf(it) }
                            .map { countingCells[it] }
                            .filter { it != GoPieceColor.GoEmpty.number }
                            .toSet()
                        if (borderColorSet == setOf(GoPieceColor.GoBlack.number)) {
                            blackPoints += emptyRegion.size
                        } else if (borderColorSet == setOf(GoPieceColor.GoWhite.number)) {
                            whitePoints += emptyRegion.size
                        }
                    }
                }
            }
        }
        return GoAreaScore(blackScore = blackPoints * 10, whiteScore = whitePoints * 10 + komiTenths)
    }

    /*
     功能：导出当前棋盘一维整数列表供快照下发。
     */
    fun toBoardList(): List<Int> {
        return cells.toList()
    }

    /*
     功能：列出指定颜色所有合法且不填自己真眼的落子点索引，供 AI 引擎不可用时随机兜底。
     */
    fun listReasonableMoveIndexList(color: GoPieceColor): List<Int> {
        val candidateIndexList = mutableListOf<Int>()
        for (index in cells.indices) {
            if (cells[index] != GoPieceColor.GoEmpty.number) {
                continue
            }
            val fillsOwnEye = neighborsOf(index).all { cells[it] == color.number }
            if (fillsOwnEye) {
                continue
            }
            if (checkPlace(index % boardSize, index / boardSize, color) == null) {
                candidateIndexList.add(index)
            }
        }
        return candidateIndexList
    }

    private fun recordMove(x: Int, y: Int, color: GoPieceColor, playerId: Long, isPass: Boolean) {
        totalSteps++
        val moveRecord = GoMoveRecord.newBuilder()
            .setStep(totalSteps)
            .setX(x)
            .setY(y)
            .setColor(color)
            .setPlayerId(playerId)
            .setIsPass(isPass)
            .build()
        lastMove = moveRecord
        moveRecordList.add(moveRecord)
    }

    private fun opponentNumber(color: GoPieceColor): Int {
        return if (color == GoPieceColor.GoBlack) {
            GoPieceColor.GoWhite.number
        } else {
            GoPieceColor.GoBlack.number
        }
    }

    private fun neighborsOf(index: Int): List<Int> {
        val x = index % boardSize
        val y = index / boardSize
        val neighborIndexList = ArrayList<Int>(4)
        if (x > 0) {
            neighborIndexList.add(index - 1)
        }
        if (x < boardSize - 1) {
            neighborIndexList.add(index + 1)
        }
        if (y > 0) {
            neighborIndexList.add(index - boardSize)
        }
        if (y < boardSize - 1) {
            neighborIndexList.add(index + boardSize)
        }
        return neighborIndexList
    }

    private fun collectGroup(startIndex: Int): List<Int> {
        val groupColor = cells[startIndex]
        val visitedIndexSet = hashSetOf(startIndex)
        val pendingIndexDeque = ArrayDeque<Int>()
        pendingIndexDeque.addLast(startIndex)
        while (pendingIndexDeque.isNotEmpty()) {
            val currentIndex = pendingIndexDeque.removeFirst()
            for (neighborIndex in neighborsOf(currentIndex)) {
                if (cells[neighborIndex] == groupColor && visitedIndexSet.add(neighborIndex)) {
                    pendingIndexDeque.addLast(neighborIndex)
                }
            }
        }
        return visitedIndexSet.toList()
    }

    private fun countLiberties(group: List<Int>): Int {
        return group.flatMap { neighborsOf(it) }
            .filter { cells[it] == GoPieceColor.GoEmpty.number }
            .toSet()
            .size
    }

    private fun hasLiberty(stoneIndex: Int): Boolean {
        return collectGroup(stoneIndex).any { groupIndex ->
            neighborsOf(groupIndex).any { cells[it] == GoPieceColor.GoEmpty.number }
        }
    }

    private fun collectEmptyRegion(countingCells: IntArray, startIndex: Int, visited: BooleanArray): List<Int> {
        val regionIndexList = mutableListOf<Int>()
        val pendingIndexDeque = ArrayDeque<Int>()
        visited[startIndex] = true
        pendingIndexDeque.addLast(startIndex)
        while (pendingIndexDeque.isNotEmpty()) {
            val currentIndex = pendingIndexDeque.removeFirst()
            regionIndexList.add(currentIndex)
            for (neighborIndex in neighborsOf(currentIndex)) {
                if (!visited[neighborIndex] && countingCells[neighborIndex] == GoPieceColor.GoEmpty.number) {
                    visited[neighborIndex] = true
                    pendingIndexDeque.addLast(neighborIndex)
                }
            }
        }
        return regionIndexList
    }
}
