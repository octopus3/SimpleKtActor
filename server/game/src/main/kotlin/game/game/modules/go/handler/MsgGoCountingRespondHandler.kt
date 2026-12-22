package game.game.modules.go.handler

import game.common.service.SingletonFactory
import game.game.clientMessage.handler.AbsPlayerRequestHandler
import game.game.modules.go.GoService
import game.game.modules.player.model.Player
import game.proto.GoCountingRespondReq

/*
 功能：接收围棋同意或拒绝数子结果请求。
 */
class MsgGoCountingRespondHandler : AbsPlayerRequestHandler<Player, GoCountingRespondReq>() {
    private val goService: GoService
        get() = SingletonFactory.getInst(GoService::class.java)

    override suspend fun handlePlayerRequest(owner: Player, request: GoCountingRespondReq) {
        goService.handleGoCountingRespond(owner, request)
    }
}
