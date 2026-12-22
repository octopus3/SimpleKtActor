package game.game.modules.go.handler

import game.common.service.SingletonFactory
import game.game.clientMessage.handler.AbsPlayerRequestHandler
import game.game.modules.go.GoService
import game.game.modules.player.model.Player
import game.proto.GoDrawDisagreeReq

/*
 功能：接收围棋拒绝求和请求。
 */
class MsgGoDrawDisagreeHandler : AbsPlayerRequestHandler<Player, GoDrawDisagreeReq>() {
    private val goService: GoService
        get() = SingletonFactory.getInst(GoService::class.java)

    override suspend fun handlePlayerRequest(owner: Player, request: GoDrawDisagreeReq) {
        goService.handleGoDrawDisagree(owner)
    }
}
