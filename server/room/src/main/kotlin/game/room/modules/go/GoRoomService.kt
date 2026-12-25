package game.room.modules.go

import game.common.service.IService
import game.common.service.SingletonFactory
import game.proto.ChatHistoryResp
import game.proto.ChatSendReq
import game.proto.ChatSendResp
import game.proto.GoCountingResp
import game.proto.GoCountingRespondReq
import game.proto.GoCountingRespondResp
import game.proto.GoDrawAgreeResp
import game.proto.GoDrawDisagreeResp
import game.proto.GoDrawResp
import game.proto.GoMoveReq
import game.proto.GoMoveResp
import game.proto.GoPassResp
import game.proto.GoResignResp
import game.proto.GoUndoResp
import game.proto.GoUndoRespondReq
import game.proto.GoUndoRespondResp
import game.room.modules.go.actor.GoRoomActor
import game.room.modules.go.actor.GoRoomActorState
import game.room.modules.go.manager.GoAiManager
import game.room.modules.go.manager.GoCountingManager
import game.room.modules.go.manager.GoRoomActorManager
import game.room.modules.go.manager.GoRoomGameManager
import game.room.modules.go.manager.GoSituationManager
import game.rpc.proto.GoRoomAiActAnswer
import game.rpc.proto.GoRoomAiActAsk
import game.rpc.proto.GoRoomChatHistoryAnswer
import game.rpc.proto.GoRoomChatHistoryAsk
import game.rpc.proto.GoRoomChatSendAnswer
import game.rpc.proto.GoRoomChatSendAsk
import game.rpc.proto.GoRoomCountingAnswer
import game.rpc.proto.GoRoomCountingAsk
import game.rpc.proto.GoRoomCountingReadyAnswer
import game.rpc.proto.GoRoomCountingReadyAsk
import game.rpc.proto.GoRoomCountingRespondAnswer
import game.rpc.proto.GoRoomCountingRespondAsk
import game.rpc.proto.GoRoomUndoAnswer
import game.rpc.proto.GoRoomUndoAsk
import game.rpc.proto.GoRoomUndoRespondAnswer
import game.rpc.proto.GoRoomUndoRespondAsk
import game.rpc.proto.GoRoomCreateAnswer
import game.rpc.proto.GoRoomCreateAsk
import game.rpc.proto.GoRoomDrawAgreeAnswer
import game.rpc.proto.GoRoomDrawAgreeAsk
import game.rpc.proto.GoRoomDrawDisagreeAnswer
import game.rpc.proto.GoRoomDrawDisagreeAsk
import game.rpc.proto.GoRoomDrawOfferAnswer
import game.rpc.proto.GoRoomDrawOfferAsk
import game.rpc.proto.GoRoomMoveAnswer
import game.rpc.proto.GoRoomMoveAsk
import game.rpc.proto.GoRoomPassAnswer
import game.rpc.proto.GoRoomPassAsk
import game.rpc.proto.GoRoomPlayerOfflineAnswer
import game.rpc.proto.GoRoomPlayerOfflineAsk
import game.rpc.proto.GoRoomPlayerReconnectAnswer
import game.rpc.proto.GoRoomPlayerReconnectAsk
import game.rpc.proto.GoRoomResignAnswer
import game.rpc.proto.GoRoomResignAsk
import game.rpc.proto.GoRoomSituationAnswer
import game.rpc.proto.GoRoomSituationAsk
import game.rpc.proto.GoRoomSituationSnapshotAnswer
import game.rpc.proto.GoRoomSituationSnapshotAsk

/*
 功能：Room 节点围棋对局领域的唯一对外服务入口。
 */
object GoRoomService : IService {
    private val goRoomActorManager: GoRoomActorManager
        get() = SingletonFactory.getInst(GoRoomActorManager::class.java)

    private val goRoomGameManager: GoRoomGameManager
        get() = SingletonFactory.getInst(GoRoomGameManager::class.java)

    private val goAiManager: GoAiManager
        get() = SingletonFactory.getInst(GoAiManager::class.java)

    private val goCountingManager: GoCountingManager
        get() = SingletonFactory.getInst(GoCountingManager::class.java)

    private val goSituationManager: GoSituationManager
        get() = SingletonFactory.getInst(GoSituationManager::class.java)

    /*
     功能：创建纯内存围棋对局房间。
     */
    suspend fun callGoRoomActorCreate(request: GoRoomCreateAsk): GoRoomCreateAnswer {
        return goRoomActorManager.callGoRoomActorCreate(request)
    }

    /*
     功能：处理围棋玩家断线重连进入房间。
     */
    suspend fun callGoRoomActorPlayerReconnect(request: GoRoomPlayerReconnectAsk): GoRoomPlayerReconnectAnswer {
        return goRoomActorManager.callGoRoomActorPlayerReconnect(request)
    }

    /*
     功能：处理围棋房间内玩家离线状态同步。
     */
    suspend fun callGoRoomActorPlayerOffline(request: GoRoomPlayerOfflineAsk): GoRoomPlayerOfflineAnswer {
        return goRoomActorManager.callGoRoomActorPlayerOffline(request)
    }

    /*
     功能：将落子交给 GoRoomActor 串行处理。
     */
    suspend fun callGoRoomActorMove(request: GoRoomMoveAsk): GoRoomMoveAnswer {
        return goRoomActorManager.callGoRoomActorMove(request)
    }

    /*
     功能：将虚着交给 GoRoomActor 串行处理。
     */
    suspend fun callGoRoomActorPass(request: GoRoomPassAsk): GoRoomPassAnswer {
        return goRoomActorManager.callGoRoomActorPass(request)
    }

    /*
     功能：将认输交给 GoRoomActor 串行处理。
     */
    suspend fun callGoRoomActorResign(request: GoRoomResignAsk): GoRoomResignAnswer {
        return goRoomActorManager.callGoRoomActorResign(request)
    }

    /*
     功能：将发起求和交给 GoRoomActor 串行处理。
     */
    suspend fun callGoRoomActorDrawOffer(request: GoRoomDrawOfferAsk): GoRoomDrawOfferAnswer {
        return goRoomActorManager.callGoRoomActorDrawOffer(request)
    }

    /*
     功能：将同意求和交给 GoRoomActor 串行处理。
     */
    suspend fun callGoRoomActorDrawAgree(request: GoRoomDrawAgreeAsk): GoRoomDrawAgreeAnswer {
        return goRoomActorManager.callGoRoomActorDrawAgree(request)
    }

    /*
     功能：将拒绝求和交给 GoRoomActor 串行处理。
     */
    suspend fun callGoRoomActorDrawDisagree(request: GoRoomDrawDisagreeAsk): GoRoomDrawDisagreeAnswer {
        return goRoomActorManager.callGoRoomActorDrawDisagree(request)
    }

    /*
     功能：将申请数子交给 GoRoomActor 串行处理。
     */
    suspend fun callGoRoomActorCounting(request: GoRoomCountingAsk): GoRoomCountingAnswer {
        return goRoomActorManager.callGoRoomActorCounting(request)
    }

    /*
     功能：将回应数子结果交给 GoRoomActor 串行处理。
     */
    suspend fun callGoRoomActorCountingRespond(request: GoRoomCountingRespondAsk): GoRoomCountingRespondAnswer {
        return goRoomActorManager.callGoRoomActorCountingRespond(request)
    }

    /*
     功能：将申请悔棋交给 GoRoomActor 串行处理。
     */
    suspend fun callGoRoomActorUndo(request: GoRoomUndoAsk): GoRoomUndoAnswer {
        return goRoomActorManager.callGoRoomActorUndo(request)
    }

    /*
     功能：将回应悔棋申请交给 GoRoomActor 串行处理。
     */
    suspend fun callGoRoomActorUndoRespond(request: GoRoomUndoRespondAsk): GoRoomUndoRespondAnswer {
        return goRoomActorManager.callGoRoomActorUndoRespond(request)
    }

    /*
     功能：处理形势判断：从 GoRoomActor 读取棋盘快照后在 Actor 外查询 KataGo，返回归属、死子与估算目数。
     */
    suspend fun callGoRoomSituation(request: GoRoomSituationAsk): GoRoomSituationAnswer {
        return goSituationManager.callGoSituation(request)
    }

    /*
     功能：将读取围棋房间聊天历史交给 GoRoomActor 串行处理。
     */
    suspend fun callGoRoomActorChatHistory(request: GoRoomChatHistoryAsk): GoRoomChatHistoryAnswer {
        return goRoomActorManager.callGoRoomActorChatHistory(request)
    }

    /*
     功能：将发送围棋房间聊天消息交给 GoRoomActor 串行处理。
     */
    suspend fun callGoRoomActorChatSend(request: GoRoomChatSendAsk): GoRoomChatSendAnswer {
        return goRoomActorManager.callGoRoomActorChatSend(request)
    }

    /*
     功能：停服时关闭全部活跃围棋房间 Actor。
     */
    suspend fun callAllGoRoomActorShutdown() {
        goRoomActorManager.callAllGoRoomActorShutdown()
    }

    /*
     功能：根据匹配结果初始化围棋房间玩家、执子颜色和棋盘。
     */
    fun handleGoRoomCreate(actor: GoRoomActor, request: GoRoomCreateAsk): GoRoomCreateAnswer {
        return goRoomGameManager.handleCreate(actor, request)
    }

    /*
     功能：更新玩家的 Game 节点，推送当前棋盘快照。
     */
    fun handleGoRoomPlayerReconnect(actor: GoRoomActor, request: GoRoomPlayerReconnectAsk): GoRoomPlayerReconnectAnswer {
        return goRoomGameManager.handleReconnect(actor, request)
    }

    /*
     功能：标记围棋房间玩家离线，保留棋盘并通知对手。
     */
    fun handleGoRoomPlayerOffline(actor: GoRoomActor, request: GoRoomPlayerOfflineAsk): GoRoomPlayerOfflineAnswer {
        return goRoomGameManager.handleOffline(actor, request)
    }

    /*
     功能：校验轮次与落子合法性，执行提子并广播。
     */
    fun handleGoMove(actor: GoRoomActor, playerId: Long, request: GoMoveReq): GoMoveResp {
        return goRoomGameManager.handleGoMove(actor, playerId, request)
    }

    /*
     功能：处理虚着，双方连续虚着时数子终局。
     */
    fun handleGoPass(actor: GoRoomActor, playerId: Long): GoPassResp {
        return goRoomGameManager.handleGoPass(actor, playerId)
    }

    /*
     功能：处理认输并按对手获胜结算对局。
     */
    fun handleGoResign(actor: GoRoomActor, playerId: Long): GoResignResp {
        return goRoomGameManager.handleGoResign(actor, playerId)
    }

    /*
     功能：记录求和方并通知对手处理求和。
     */
    fun handleGoDrawOffer(state: GoRoomActorState, playerId: Long): GoDrawResp {
        return goRoomGameManager.handleGoDrawOffer(state, playerId)
    }

    /*
     功能：对手同意求和并按和棋结算。
     */
    fun handleGoDrawAgree(actor: GoRoomActor, playerId: Long): GoDrawAgreeResp {
        return goRoomGameManager.handleGoDrawAgree(actor, playerId)
    }

    /*
     功能：对手拒绝求和并广播结果。
     */
    fun handleGoDrawDisagree(state: GoRoomActorState, playerId: Long): GoDrawDisagreeResp {
        return goRoomGameManager.handleGoDrawDisagree(state, playerId)
    }

    /*
     功能：返回当前围棋房间最近的聊天记录。
     */
    fun handleGoRoomChatHistory(state: GoRoomActorState): ChatHistoryResp {
        return goRoomGameManager.handleGoRoomChatHistory(state)
    }

    /*
     功能：校验房间成员和消息内容，保存围棋房间聊天并推送双方。
     */
    fun handleGoRoomChatSend(state: GoRoomActorState, playerId: Long, request: ChatSendReq): ChatSendResp {
        return goRoomGameManager.handleGoRoomChatSend(state, playerId, request)
    }

    /*
     功能：关闭当前围棋房间 Actor。
     */
    fun handleGoRoomShutdown(actor: GoRoomActor) {
        actor.close()
    }

    /*
     功能：执行 KataGo 人机棋手计算完成的一手（局面已变化则丢弃，引擎不可用时随机合法着兜底）。
     */
    fun handleGoRoomAiAct(actor: GoRoomActor, request: GoRoomAiActAsk): GoRoomAiActAnswer {
        return goAiManager.handleGoRoomAiAct(actor, request)
    }

    /*
     功能：处理玩家申请数子，校验后暂停落子并异步判定死子。
     */
    fun handleGoCounting(actor: GoRoomActor, playerId: Long): GoCountingResp {
        return goCountingManager.handleGoCounting(actor, playerId)
    }

    /*
     功能：处理玩家同意或拒绝数子结果，全部同意则按中国规则数子终局。
     */
    fun handleGoCountingRespond(actor: GoRoomActor, playerId: Long, request: GoCountingRespondReq): GoCountingRespondResp {
        return goCountingManager.handleGoCountingRespond(actor, playerId, request.accept)
    }

    /*
     功能：死子判定完成后生成待确认的数子结果（对手为 AI 时直接终局）。
     */
    fun handleGoRoomCountingReady(actor: GoRoomActor, request: GoRoomCountingReadyAsk): GoRoomCountingReadyAnswer {
        return goCountingManager.handleGoRoomCountingReady(actor, request)
    }

    /*
     功能：形势判断前在 GoRoomActor 邮箱内校验棋手身份并复制棋盘快照。
     */
    fun handleGoRoomSituationSnapshot(actor: GoRoomActor, request: GoRoomSituationSnapshotAsk): GoRoomSituationSnapshotAnswer {
        return goSituationManager.handleGoRoomSituationSnapshot(actor, request)
    }

    /*
     功能：处理玩家申请悔棋，校验可悔步数并通知对手（AI 自动同意）。
     */
    fun handleGoUndoOffer(state: GoRoomActorState, playerId: Long): GoUndoResp {
        return goRoomGameManager.handleGoUndoOffer(state, playerId)
    }

    /*
     功能：处理对手回应悔棋申请，同意则回退棋盘并广播最新快照。
     */
    fun handleGoUndoRespond(state: GoRoomActorState, playerId: Long, request: GoUndoRespondReq): GoUndoRespondResp {
        return goRoomGameManager.handleGoUndoRespond(state, playerId, request.accept)
    }
}
