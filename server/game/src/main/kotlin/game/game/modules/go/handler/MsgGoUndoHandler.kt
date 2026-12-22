package game.game.modules.go.handler

import game.common.service.SingletonFactory
import game.game.clientMessage.handler.AbsPlayerRequestHandler
import game.game.modules.go.GoService
import game.game.modules.player.model.Player
import game.proto.GoUndoReq

/*
 功能：接收围棋申请悔棋请求。
 */
class MsgGoUndoHandler : AbsPlayerRequestHandler<Player, GoUndoReq>() {
    private val goService: GoService
        get() = SingletonFactory.getInst(GoService::class.java)

    override suspend fun handlePlayerRequest(owner: Player, request: GoUndoReq) {
        goService.handleGoUndo(owner)
    }
}
