package game.game.modules.go.handler

import game.common.service.SingletonFactory
import game.game.clientMessage.handler.AbsPlayerRequestHandler
import game.game.modules.go.GoService
import game.game.modules.player.model.Player
import game.proto.GoMatchStartReq

/*
 功能：接收开始围棋快速匹配请求。
 */
class MsgGoMatchStartHandler : AbsPlayerRequestHandler<Player, GoMatchStartReq>() {
    private val goService: GoService
        get() = SingletonFactory.getInst(GoService::class.java)

    override suspend fun handlePlayerRequest(owner: Player, request: GoMatchStartReq) {
        goService.handleGoMatchStart(owner)
    }
}
