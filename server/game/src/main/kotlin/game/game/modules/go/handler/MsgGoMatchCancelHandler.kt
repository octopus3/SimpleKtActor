package game.game.modules.go.handler

import game.common.service.SingletonFactory
import game.game.clientMessage.handler.AbsPlayerRequestHandler
import game.game.modules.go.GoService
import game.game.modules.player.model.Player
import game.proto.GoMatchCancelReq

/*
 功能：接收取消围棋快速匹配请求。
 */
class MsgGoMatchCancelHandler : AbsPlayerRequestHandler<Player, GoMatchCancelReq>() {
    private val goService: GoService
        get() = SingletonFactory.getInst(GoService::class.java)

    override suspend fun handlePlayerRequest(owner: Player, request: GoMatchCancelReq) {
        goService.handleGoMatchCancel(owner)
    }
}
