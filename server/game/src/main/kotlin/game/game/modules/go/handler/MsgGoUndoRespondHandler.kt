package game.game.modules.go.handler

import game.common.service.SingletonFactory
import game.game.clientMessage.handler.AbsPlayerRequestHandler
import game.game.modules.go.GoService
import game.game.modules.player.model.Player
import game.proto.GoUndoRespondReq

/*
 功能：接收围棋同意或拒绝悔棋请求。
 */
class MsgGoUndoRespondHandler : AbsPlayerRequestHandler<Player, GoUndoRespondReq>() {
    private val goService: GoService
        get() = SingletonFactory.getInst(GoService::class.java)

    override suspend fun handlePlayerRequest(owner: Player, request: GoUndoRespondReq) {
        goService.handleGoUndoRespond(owner, request)
    }
}
