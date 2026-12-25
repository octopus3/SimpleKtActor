package game.room.modules.actorHandler

import game.common.actor.ActorManagerService
import game.common.service.IActorHandler
import game.common.service.SingletonFactory
import game.room.modules.go.GoRoomService
import game.room.modules.go.actor.GoRoomActorId
import game.room.modules.go.actor.GoRoomActorState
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
import game.rpc.proto.GoRoomShutdownAnswer
import game.rpc.proto.GoRoomShutdownAsk
import game.rpc.proto.GoRoomSituationSnapshotAnswer
import game.rpc.proto.GoRoomSituationSnapshotAsk

/*
 功能：GoRoomActor 的消息注册入口。
 */
class GoRoomActorHandler : IActorHandler {
    private val goRoomService: GoRoomService
        get() = SingletonFactory.getInst(GoRoomService::class.java)

    private val actorManagerService: ActorManagerService
        get() = SingletonFactory.getInst(ActorManagerService::class.java)

    override fun registerHandlers() {
        actorManagerService.serve<GoRoomActorId, GoRoomActorState> {

            /*******************玩家请求*******************/

            //功能：（Game.PlayerActor -> Room.GoRoomActor）读取围棋房间聊天历史。
            protoRequest<GoRoomChatHistoryAsk, GoRoomChatHistoryAnswer> { actor ->
                val response = goRoomService.handleGoRoomChatHistory(actor.state)
                GoRoomChatHistoryAnswer.newBuilder().setResponse(response).build()
            }

            //功能：（Game.PlayerActor -> Room.GoRoomActor）发送围棋房间聊天消息。
            protoRequest<GoRoomChatSendAsk, GoRoomChatSendAnswer> { actor ->
                val response = goRoomService.handleGoRoomChatSend(actor.state, playerId, request)
                GoRoomChatSendAnswer.newBuilder().setResponse(response).build()
            }

            //功能：（Game.PlayerActor -> Room.GoRoomActor）落子。
            protoRequest<GoRoomMoveAsk, GoRoomMoveAnswer> { actor ->
                val response = goRoomService.handleGoMove(actor, playerId, request)
                GoRoomMoveAnswer.newBuilder().setResponse(response).build()
            }

            //功能：（Game.PlayerActor -> Room.GoRoomActor）虚着，双方连续虚着时数子终局。
            protoRequest<GoRoomPassAsk, GoRoomPassAnswer> { actor ->
                val response = goRoomService.handleGoPass(actor, playerId)
                GoRoomPassAnswer.newBuilder().setResponse(response).build()
            }

            //功能：（Game.PlayerActor -> Room.GoRoomActor）认输。
            protoRequest<GoRoomResignAsk, GoRoomResignAnswer> { actor ->
                val response = goRoomService.handleGoResign(actor, playerId)
                GoRoomResignAnswer.newBuilder().setResponse(response).build()
            }

            //功能：（Game.PlayerActor -> Room.GoRoomActor）发起求和。
            protoRequest<GoRoomDrawOfferAsk, GoRoomDrawOfferAnswer> { actor ->
                val response = goRoomService.handleGoDrawOffer(actor.state, playerId)
                GoRoomDrawOfferAnswer.newBuilder().setResponse(response).build()
            }

            //功能：（Game.PlayerActor -> Room.GoRoomActor）同意求和并按和棋结算。
            protoRequest<GoRoomDrawAgreeAsk, GoRoomDrawAgreeAnswer> { actor ->
                val response = goRoomService.handleGoDrawAgree(actor, playerId)
                GoRoomDrawAgreeAnswer.newBuilder().setResponse(response).build()
            }

            //功能：（真人由 Game.PlayerActor -> Room.GoRoomActor；AI 由 Room.GoAiManager 延迟调度 -> Room.GoRoomActor）拒绝求和。
            protoRequest<GoRoomDrawDisagreeAsk, GoRoomDrawDisagreeAnswer> { actor ->
                val response = goRoomService.handleGoDrawDisagree(actor.state, playerId)
                GoRoomDrawDisagreeAnswer.newBuilder().setResponse(response).build()
            }

            //功能：（Game.PlayerActor -> Room.GoRoomActor）申请数子，暂停落子并异步判定死子。
            protoRequest<GoRoomCountingAsk, GoRoomCountingAnswer> { actor ->
                val response = goRoomService.handleGoCounting(actor, playerId)
                GoRoomCountingAnswer.newBuilder().setResponse(response).build()
            }

            //功能：（Game.PlayerActor -> Room.GoRoomActor）同意或拒绝数子结果，全部同意则数子终局。
            protoRequest<GoRoomCountingRespondAsk, GoRoomCountingRespondAnswer> { actor ->
                val response = goRoomService.handleGoCountingRespond(actor, playerId, request)
                GoRoomCountingRespondAnswer.newBuilder().setResponse(response).build()
            }

            //功能：（Game.PlayerActor -> Room.GoRoomActor）申请悔棋，校验可悔步数并通知对手（AI 自动同意）。
            protoRequest<GoRoomUndoAsk, GoRoomUndoAnswer> { actor ->
                val response = goRoomService.handleGoUndoOffer(actor.state, playerId)
                GoRoomUndoAnswer.newBuilder().setResponse(response).build()
            }

            //功能：（Game.PlayerActor / Room.GoAiManager -> Room.GoRoomActor）同意或拒绝悔棋申请，同意则回退棋盘并广播快照。
            protoRequest<GoRoomUndoRespondAsk, GoRoomUndoRespondAnswer> { actor ->
                val response = goRoomService.handleGoUndoRespond(actor.state, playerId, request)
                GoRoomUndoRespondAnswer.newBuilder().setResponse(response).build()
            }

            /*******************非玩家请求*******************/

            //功能：（Center.GoMatchActor -> Room.GoRoomActor）创建围棋对局 Actor，初始化棋盘、双方玩家和执子颜色。
            protoSpawn<GoRoomCreateAsk, GoRoomCreateAnswer> { actor ->
                goRoomService.handleGoRoomCreate(actor, this)
            }

            //功能：（Game.PlayerActor -> Room.GoRoomActor）恢复玩家在房间的在线状态和 Game 路由，向重连客户端发送对局快照。
            protoRequest<GoRoomPlayerReconnectAsk, GoRoomPlayerReconnectAnswer> { actor ->
                goRoomService.handleGoRoomPlayerReconnect(actor, this)
            }

            //功能：（Game.PlayerActor -> Room.GoRoomActor）标记玩家离线并通知对手，保留对局供重连。
            protoRequest<GoRoomPlayerOfflineAsk, GoRoomPlayerOfflineAnswer> { actor ->
                goRoomService.handleGoRoomPlayerOffline(actor, this)
            }

            //功能：（Room.RoomStart.stop -> Room.GoRoomActor）关闭本围棋房间 Actor，结束其邮箱处理。
            protoRequest<GoRoomShutdownAsk, GoRoomShutdownAnswer> { actor ->
                goRoomService.handleGoRoomShutdown(actor)
                GoRoomShutdownAnswer.newBuilder().setOk(true).build()
            }

            //功能：（Room.GoAiManager KataGo 思考完成 -> Room.GoRoomActor）执行人机棋手的一手落子或虚着。
            protoRequest<GoRoomAiActAsk, GoRoomAiActAnswer> { actor ->
                goRoomService.handleGoRoomAiAct(actor, this)
            }

            //功能：（Room.GoCountingManager KataGo 死子判定完成 -> Room.GoRoomActor）按中国规则数子并推送待确认结果。
            protoRequest<GoRoomCountingReadyAsk, GoRoomCountingReadyAnswer> { actor ->
                goRoomService.handleGoRoomCountingReady(actor, this)
            }

            //功能：（Room.GoSituationManager -> Room.GoRoomActor）形势判断前校验棋手身份并复制棋盘快照。
            protoRequest<GoRoomSituationSnapshotAsk, GoRoomSituationSnapshotAnswer> { actor ->
                goRoomService.handleGoRoomSituationSnapshot(actor, this)
            }
        }
    }
}
