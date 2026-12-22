package game.game.modules.go.handler

import game.common.service.SingletonFactory
import game.game.clientMessage.handler.AbsPlayerRequestHandler
import game.game.modules.go.GoService
import game.game.modules.player.model.Player
import game.proto.GoPassReq

/*
 功能：接收围棋虚着请求。
 */
class MsgGoPassHandler : AbsPlayerRequestHandler<Player, GoPassReq>() {
    private val goService: GoService
        get() = SingletonFactory.getInst(GoService::class.java)

    override suspend fun handlePlayerRequest(owner: Player, request: GoPassReq) {
        goService.handleGoPass(owner)
    }
}
