package game.room.modules.go.manager

import game.common.service.IService
import game.proto.GoPieceColor
import game.room.modules.go.model.GoAiMoveQuery
import game.room.modules.go.model.GoAiMoveResult
import game.room.modules.go.model.GoBoard
import io.github.oshai.kotlinlogging.KotlinLogging
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import java.io.BufferedWriter
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong
import kotlin.random.Random

/*
 功能：KataGo 分析引擎（analysis 模式）子进程管理器，按 JSON 行协议并发查询 AI 着手，支持人类棋风段位模拟。
 */
object KataGoEngineManager : IService {
    // GTP 列字母（跳过 I）
    private const val GTP_COLUMN_LETTERS = "ABCDEFGHJKLMNOPQRSTUVWXYZ"

    // 单次查询最长等待时间
    private const val QUERY_TIMEOUT_MILLIS = 20_000L

    // 人类策略中低于该概率的点不参与抽样，过滤噪声
    private const val HUMAN_POLICY_MIN_PROB = 0.001

    // 判定死子时的搜索量（比落子查询多，归属判断更稳定）
    private const val OWNERSHIP_MAX_VISITS = 200

    private val logger = KotlinLogging.logger {}

    private val engineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val startMutex = Mutex()

    private val writeMutex = Mutex()

    private val requestId2ResponseDeferredMap = ConcurrentHashMap<String, CompletableDeferred<JsonObject?>>()

    private val requestSeq = AtomicLong()

    @Volatile
    private var kataGoProcess: Process? = null

    @Volatile
    private var kataGoStdinWriter: BufferedWriter? = null

    @Volatile
    private var hasHumanModel = false

    // 未配置引擎路径时只提示一次
    @Volatile
    private var missingConfigWarned = false

    override suspend fun onAfterInit() {
        engineScope.launch {
            ensureEngineStarted()
        }
    }

    override suspend fun onShutdown() {
        kataGoProcess?.destroy()
        kataGoProcess = null
        engineScope.cancel()
    }

    /*
     功能：查询 AI 在给定局面的下一手；引擎未配置、未启动或超时返回 null，由调用方兜底。
     */
    suspend fun queryAiMove(query: GoAiMoveQuery): GoAiMoveResult? {
        val response = sendQuery { requestId ->
            buildQueryJson(requestId, query.boardSize, query.komi, query.gtpMoveList, readMaxVisits()) {
                if (hasHumanModel && query.aiProfile.isNotEmpty()) {
                    put("includePolicy", true)
                    put(
                        "overrideSettings",
                        buildJsonObject {
                            put("humanSLProfile", query.aiProfile)
                        },
                    )
                }
            }
        } ?: return null
        return chooseMove(response, query)
    }

    /*
     功能：查询当前局面每个点的归属（ownership，按黑方视角，+1 属黑、-1 属白），用于数子前判定死子；引擎不可用返回 null。
     */
    suspend fun queryOwnership(boardSize: Int, komi: Double, gtpMoveList: List<Pair<String, String>>): List<Double>? {
        val response = sendQuery { requestId ->
            buildQueryJson(requestId, boardSize, komi, gtpMoveList, OWNERSHIP_MAX_VISITS) {
                put("includeOwnership", true)
            }
        } ?: return null
        val ownershipList = response["ownership"]?.jsonArray?.map { it.jsonPrimitive.doubleOrNull ?: 0.0 }
        if (ownershipList == null || ownershipList.size != boardSize * boardSize) {
            logger.warn { "KataGo 未返回有效的 ownership: size=${ownershipList?.size}" }
            return null
        }
        return ownershipList
    }

    /*
     功能：把棋盘着手记录转换为 KataGo 所需的 GTP 着手序列。
     */
    fun buildGtpMoveList(board: GoBoard): List<Pair<String, String>> {
        return board.moveRecords.map { moveRecord ->
            val gtpColor = if (moveRecord.color == GoPieceColor.GoBlack) "B" else "W"
            val gtpCoordinate = if (moveRecord.isPass) {
                "pass"
            } else {
                toGtpCoordinate(moveRecord.x, moveRecord.y, board.boardSize)
            }
            gtpColor to gtpCoordinate
        }
    }

    /*
     功能：写入一条查询并等待同 ID 的结果，引擎不可用、超时或返回错误时返回 null。
     */
    private suspend fun sendQuery(buildRequest: (String) -> JsonObject): JsonObject? {
        val stdinWriter = ensureEngineStarted() ?: return null
        val requestId = "go-${requestSeq.incrementAndGet()}"
        val responseDeferred = CompletableDeferred<JsonObject?>()
        requestId2ResponseDeferredMap[requestId] = responseDeferred
        try {
            val requestLine = buildRequest(requestId).toString()
            writeMutex.withLock {
                withContext(Dispatchers.IO) {
                    stdinWriter.write(requestLine)
                    stdinWriter.newLine()
                    stdinWriter.flush()
                }
            }
            val response = withTimeoutOrNull(QUERY_TIMEOUT_MILLIS) { responseDeferred.await() }
            if (response == null) {
                logger.warn { "KataGo 查询超时或无结果: requestId=$requestId" }
                return null
            }
            if (response.containsKey("error")) {
                logger.warn { "KataGo 返回错误: requestId=$requestId, error=${response["error"]}" }
                return null
            }
            return response
        } catch (exception: Exception) {
            logger.warn(exception) { "KataGo 查询异常: requestId=$requestId" }
            return null
        } finally {
            requestId2ResponseDeferredMap.remove(requestId)
        }
    }

    /*
     功能：从分析结果选出着手。有人类模型时按人类策略抽样（模拟对应段位水平），否则取最佳着手。
     */
    private fun chooseMove(response: JsonObject, query: GoAiMoveQuery): GoAiMoveResult? {
        val bestMove = response["moveInfos"]?.jsonArray
            ?.firstOrNull()
            ?.jsonObject
            ?.get("move")
            ?.jsonPrimitive
            ?.content
        val humanPolicy = response["humanPolicy"]?.jsonArray
        if (humanPolicy == null || humanPolicy.size != query.boardSize * query.boardSize + 1) {
            return bestMove?.let { parseGtpMove(it, query.boardSize) }
        }

        val passIndex = query.boardSize * query.boardSize
        val probabilityList = humanPolicy.map { it.jsonPrimitive.doubleOrNull ?: -1.0 }
        val humanWantsPass = probabilityList.indices.maxByOrNull { probabilityList[it] } == passIndex
        val passIsBest = bestMove.equals("pass", ignoreCase = true)
        if (passIsBest && (query.opponentJustPassed || humanWantsPass)) {
            return GoAiMoveResult(isPass = true)
        }

        val sampledIndex = sampleIndex(probabilityList, passIndex)
        if (sampledIndex == null) {
            return bestMove?.let { parseGtpMove(it, query.boardSize) }
        }
        return GoAiMoveResult(
            isPass = false,
            x = sampledIndex % query.boardSize,
            y = sampledIndex / query.boardSize,
        )
    }

    /*
     功能：按概率在棋盘点（不含虚着）中抽样一个索引，没有可选点时返回 null。
     */
    private fun sampleIndex(probabilityList: List<Double>, passIndex: Int): Int? {
        var totalProbability = 0.0
        for (index in 0 until passIndex) {
            if (probabilityList[index] >= HUMAN_POLICY_MIN_PROB) {
                totalProbability += probabilityList[index]
            }
        }
        if (totalProbability <= 0.0) {
            return null
        }
        var remaining = Random.nextDouble() * totalProbability
        for (index in 0 until passIndex) {
            if (probabilityList[index] >= HUMAN_POLICY_MIN_PROB) {
                remaining -= probabilityList[index]
                if (remaining <= 0.0) {
                    return index
                }
            }
        }
        return (0 until passIndex).lastOrNull { probabilityList[it] >= HUMAN_POLICY_MIN_PROB }
    }

    private fun buildQueryJson(
        requestId: String,
        boardSize: Int,
        komi: Double,
        gtpMoveList: List<Pair<String, String>>,
        maxVisits: Int,
        appendExtraFields: JsonObjectBuilder.() -> Unit,
    ): JsonObject {
        return buildJsonObject {
            put("id", requestId)
            put(
                "moves",
                buildJsonArray {
                    for ((gtpColor, gtpCoordinate) in gtpMoveList) {
                        add(JsonArray(listOf(JsonPrimitive(gtpColor), JsonPrimitive(gtpCoordinate))))
                    }
                },
            )
            put("rules", "chinese")
            put("komi", komi)
            put("boardXSize", boardSize)
            put("boardYSize", boardSize)
            put("maxVisits", maxVisits)
            appendExtraFields()
        }
    }

    /*
     功能：将棋盘坐标转换为 GTP 坐标（列字母跳过 I，行号自下而上）。
     */
    fun toGtpCoordinate(x: Int, y: Int, boardSize: Int): String {
        return "${GTP_COLUMN_LETTERS[x]}${boardSize - y}"
    }

    private fun parseGtpMove(gtpMove: String, boardSize: Int): GoAiMoveResult? {
        if (gtpMove.equals("pass", ignoreCase = true)) {
            return GoAiMoveResult(isPass = true)
        }
        val x = GTP_COLUMN_LETTERS.indexOf(gtpMove[0].uppercaseChar())
        val row = gtpMove.substring(1).toIntOrNull()
        if (x < 0 || row == null) {
            return null
        }
        return GoAiMoveResult(isPass = false, x = x, y = boardSize - row)
    }

    private fun readMaxVisits(): Int {
        return System.getenv("KATAGO_MAX_VISITS")?.toIntOrNull() ?: 50
    }

    /*
     功能：按环境变量启动 KataGo analysis 子进程（已运行则直接复用），未配置或启动失败返回 null。
     */
    private suspend fun ensureEngineStarted(): BufferedWriter? {
        val runningProcess = kataGoProcess
        if (runningProcess != null && runningProcess.isAlive) {
            return kataGoStdinWriter
        }
        return startMutex.withLock {
            val processInLock = kataGoProcess
            if (processInLock != null && processInLock.isAlive) {
                return@withLock kataGoStdinWriter
            }
            val kataGoHomeDir = findKataGoHomeDir()
            val kataGoBin = System.getenv("KATAGO_BIN") ?: kataGoHomeDir?.let { findKataGoBin(it) }.orEmpty()
            val kataGoConfig = System.getenv("KATAGO_CFG") ?: kataGoHomeDir?.let { existingPath(File(it, "analysis.cfg")) }.orEmpty()
            val kataGoModel = System.getenv("KATAGO_MODEL") ?: kataGoHomeDir?.let { findModel(it, humanModel = false) }.orEmpty()
            val kataGoHumanModel = System.getenv("KATAGO_HUMAN_MODEL") ?: kataGoHomeDir?.let { findModel(it, humanModel = true) }.orEmpty()
            if (kataGoBin.isEmpty() || kataGoModel.isEmpty() || kataGoConfig.isEmpty()) {
                if (!missingConfigWarned) {
                    missingConfigWarned = true
                    logger.warn {
                        "未找到 KataGo（tools/katago 下的程序、analysis.cfg、models/*.bin.gz，或环境变量 KATAGO_BIN / KATAGO_MODEL / KATAGO_CFG），" +
                            "围棋 AI 将使用随机合法着兜底: bin=$kataGoBin, cfg=$kataGoConfig, model=$kataGoModel"
                    }
                }
                return@withLock null
            }

            val commandList = mutableListOf(kataGoBin, "analysis", "-config", kataGoConfig, "-model", kataGoModel)
            val humanModelExists = kataGoHumanModel.isNotEmpty() && File(kataGoHumanModel).exists()
            if (humanModelExists) {
                commandList.add("-human-model")
                commandList.add(kataGoHumanModel)
            } else {
                logger.warn { "未配置 KATAGO_HUMAN_MODEL 或文件不存在，AI 不模拟段位，直接按 KataGo 最佳着下棋" }
            }
            val kataGoOverrideConfig = System.getenv("KATAGO_OVERRIDE_CONFIG").orEmpty()
            if (kataGoOverrideConfig.isNotBlank()) {
                commandList.add("-override-config")
                commandList.add(kataGoOverrideConfig)
            }

            try {
                val workingDir = File(kataGoBin).absoluteFile.parentFile
                val startedProcess = withContext(Dispatchers.IO) {
                    ProcessBuilder(commandList).directory(workingDir).start()
                }
                kataGoProcess = startedProcess
                kataGoStdinWriter = startedProcess.outputStream.bufferedWriter()
                hasHumanModel = humanModelExists
                launchStdoutReader(startedProcess)
                launchStderrReader(startedProcess)
                logger.info { "KataGo 分析引擎已启动: ${commandList.joinToString(" ")}" }
                kataGoStdinWriter
            } catch (exception: Exception) {
                logger.error(exception) { "KataGo 启动失败，围棋 AI 使用随机合法着兜底" }
                null
            }
        }
    }

    /*
     功能：从工作目录逐级向上查找项目自带的 tools/katago 目录，兼容从仓库根目录或 server 目录启动。
     */
    private fun findKataGoHomeDir(): File? {
        var currentDir: File? = File(System.getProperty("user.dir")).absoluteFile
        while (currentDir != null) {
            val kataGoHomeDir = File(currentDir, "tools/katago")
            if (kataGoHomeDir.isDirectory) {
                return kataGoHomeDir
            }
            currentDir = currentDir.parentFile
        }
        return null
    }

    private fun findKataGoBin(kataGoHomeDir: File): String? {
        return existingPath(File(kataGoHomeDir, "katago.exe")) ?: existingPath(File(kataGoHomeDir, "katago"))
    }

    /*
     功能：在 models 目录按文件名区分人类棋风模型（含 human）与主模型，各取文件名排序最后一个。
     */
    private fun findModel(kataGoHomeDir: File, humanModel: Boolean): String? {
        val modelFileList = File(kataGoHomeDir, "models").listFiles { file -> file.name.endsWith(".bin.gz") }
            ?: return null
        return modelFileList
            .filter { it.name.contains("human", ignoreCase = true) == humanModel }
            .maxByOrNull { it.name }
            ?.absolutePath
    }

    private fun existingPath(file: File): String? {
        return if (file.isFile) {
            file.absolutePath
        } else {
            null
        }
    }

    /*
     功能：持续读取引擎标准输出，按请求 ID 唤醒对应查询；进程退出时让所有等待中的查询立即失败。
     */
    private fun launchStdoutReader(process: Process) {
        engineScope.launch {
            process.inputStream.bufferedReader().useLines { lineSequence ->
                for (line in lineSequence) {
                    dispatchResponseLine(line)
                }
            }
            logger.warn { "KataGo 进程已退出: exitCode=${runCatching { process.exitValue() }.getOrNull()}" }
            for (responseDeferred in requestId2ResponseDeferredMap.values) {
                responseDeferred.complete(null)
            }
        }
    }

    private fun launchStderrReader(process: Process) {
        engineScope.launch {
            process.errorStream.bufferedReader().useLines { lineSequence ->
                for (line in lineSequence) {
                    logger.info { "[KataGo] $line" }
                }
            }
        }
    }

    private fun dispatchResponseLine(line: String) {
        val response = runCatching { Json.parseToJsonElement(line).jsonObject }.getOrNull()
        if (response == null) {
            logger.debug { "忽略无法解析的 KataGo 输出: $line" }
            return
        }
        if (response.containsKey("warning")) {
            logger.warn { "KataGo 警告: $line" }
            return
        }
        val requestId = response["id"]?.jsonPrimitive?.content ?: return
        requestId2ResponseDeferredMap[requestId]?.complete(response)
    }
}
