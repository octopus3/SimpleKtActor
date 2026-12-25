package game.game.modules.go

import game.common.service.IService
import game.common.service.SingletonFactory
import game.game.modules.go.manager.GoMatchManager
import game.game.modules.go.manager.GoReplayManager
import game.game.modules.go.manager.GoRoomProxyManager
import game.game.modules.go.manager.GoSettleManager
import game.game.modules.player.actor.PlayerActor
import game.game.modules.player.model.Player
import game.proto.ChatSendReq
import game.proto.GoCountingRespondReq
import game.proto.GoMoveReq
import game.proto.GoReplayPlayReq
import game.proto.GoUndoRespondReq
import game.rpc.proto.GameGoMatchSuccessAsk
import game.rpc.proto.GameGoSettleAnswer
import game.rpc.proto.GameGoSettleAsk

/*
 功能：Game 节点围棋玩法领域唯一对外入口（匹配、对局转发、房间聊天与终局结算）。
 */
object GoService : IService {
    private val goMatchManager: GoMatchManager
        get() = SingletonFactory.getInst(GoMatchManager::class.java)

    private val goRoomProxyManager: GoRoomProxyManager
        get() = SingletonFactory.getInst(GoRoomProxyManager::class.java)

    private val goSettleManager: GoSettleManager
        get() = SingletonFactory.getInst(GoSettleManager::class.java)

    private val goReplayManager: GoReplayManager
        get() = SingletonFactory.getInst(GoReplayManager::class.java)

    /*
     功能：处理开始围棋快速匹配请求（预扣入场费）。
     */
    suspend fun handleGoMatchStart(player: Player) {
        goMatchManager.handleGoMatchStart(player)
    }

    /*
     功能：处理取消围棋快速匹配请求（确认出队后退款）。
     */
    suspend fun handleGoMatchCancel(player: Player) {
        goMatchManager.handleGoMatchCancel(player)
    }

    /*
     功能：绑定围棋匹配成功的房间并推送对局信息。
     */
    fun applyGoMatchAssignment(actor: PlayerActor, req: GameGoMatchSuccessAsk) {
        goMatchManager.applyGoMatchAssignment(actor, req)
    }

    /*
     功能：处理围棋落子请求。
     */
    suspend fun handleGoMove(player: Player, request: GoMoveReq) {
        goRoomProxyManager.handleGoMove(player, request)
    }

    /*
     功能：处理围棋虚着请求。
     */
    suspend fun handleGoPass(player: Player) {
        goRoomProxyManager.handleGoPass(player)
    }

    /*
     功能：处理围棋认输请求。
     */
    suspend fun handleGoResign(player: Player) {
        goRoomProxyManager.handleGoResign(player)
    }

    /*
     功能：处理围棋发起求和请求。
     */
    suspend fun handleGoDraw(player: Player) {
        goRoomProxyManager.handleGoDraw(player)
    }

    /*
     功能：处理围棋同意求和请求。
     */
    suspend fun handleGoDrawAgree(player: Player) {
        goRoomProxyManager.handleGoDrawAgree(player)
    }

    /*
     功能：处理围棋拒绝求和请求。
     */
    suspend fun handleGoDrawDisagree(player: Player) {
        goRoomProxyManager.handleGoDrawDisagree(player)
    }

    /*
     功能：处理围棋申请数子请求。
     */
    suspend fun handleGoCounting(player: Player) {
        goRoomProxyManager.handleGoCounting(player)
    }

    /*
     功能：处理围棋同意或拒绝数子结果请求。
     */
    suspend fun handleGoCountingRespond(player: Player, request: GoCountingRespondReq) {
        goRoomProxyManager.handleGoCountingRespond(player, request)
    }

    /*
     功能：处理围棋申请悔棋请求。
     */
    suspend fun handleGoUndo(player: Player) {
        goRoomProxyManager.handleGoUndo(player)
    }

    /*
     功能：处理围棋同意或拒绝悔棋请求。
     */
    suspend fun handleGoUndoRespond(player: Player, request: GoUndoRespondReq) {
        goRoomProxyManager.handleGoUndoRespond(player, request)
    }

    /*
     功能：处理围棋形势判断请求（Room 侧 KataGo 判定归属与死子）。
     */
    suspend fun handleGoSituation(player: Player) {
        goRoomProxyManager.handleGoSituation(player)
    }

    /*
     功能：处理查询本人最近 72 小时围棋对局历史列表请求。
     */
    suspend fun handleGoReplayList(player: Player) {
        goReplayManager.handleGoReplayList(player)
    }

    /*
     功能：处理读取单局完整围棋棋谱请求（校验参赛身份与有效期）。
     */
    suspend fun handleGoReplayPlay(player: Player, request: GoReplayPlayReq) {
        goReplayManager.handleGoReplayPlay(player, request)
    }

    /*
     功能：处理读取围棋房间聊天历史请求。
     */
    suspend fun handleGoRoomChatHistory(player: Player) {
        goRoomProxyManager.handleGoRoomChatHistory(player)
    }

    /*
     功能：处理发送围棋房间聊天消息请求。
     */
    suspend fun handleGoRoomChatSend(player: Player, request: ChatSendReq) {
        goRoomProxyManager.handleGoRoomChatSend(player, request)
    }

    /*
     功能：将在线围棋对局终局结算计入玩家主档。
     */
    suspend fun applyOnlineGoSettlement(actor: PlayerActor, req: GameGoSettleAsk): GameGoSettleAnswer {
        return goSettleManager.applyGoSettlement(actor, req)
    }

    /*
     功能：处理离线玩家围棋对局终局结算兜底落库。
     */
    suspend fun applyOfflineGoSettlement(req: GameGoSettleAsk): GameGoSettleAnswer {
        return goSettleManager.applyOfflineGoSettlement(req)
    }
}
