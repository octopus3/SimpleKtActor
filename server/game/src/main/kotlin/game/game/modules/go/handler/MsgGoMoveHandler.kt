package game.game.modules.go.handler

import game.common.service.SingletonFactory
import game.game.clientMessage.handler.AbsPlayerRequestHandler
import game.game.modules.go.GoService
import game.game.modules.player.model.Player
import game.proto.GoMoveReq

/*
 功能：接收围棋落子请求。
 */
class MsgGoMoveHandler : AbsPlayerRequestHandler<Player, GoMoveReq>() {
    private val goService: GoService
        get() = SingletonFactory.getInst(GoService::class.java)

    override suspend fun handlePlayerRequest(owner: Player, request: GoMoveReq) {
        goService.handleGoMove(owner, request)
    }
}
