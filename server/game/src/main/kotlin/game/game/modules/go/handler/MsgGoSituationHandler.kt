package game.game.modules.go.handler

import game.common.service.SingletonFactory
import game.game.clientMessage.handler.AbsPlayerRequestHandler
import game.game.modules.go.GoService
import game.game.modules.player.model.Player
import game.proto.GoSituationReq

/*
 功能：接收围棋形势判断请求。
 */
class MsgGoSituationHandler : AbsPlayerRequestHandler<Player, GoSituationReq>() {
    private val goService: GoService
        get() = SingletonFactory.getInst(GoService::class.java)

    override suspend fun handlePlayerRequest(owner: Player, request: GoSituationReq) {
        goService.handleGoSituation(owner)
    }
}
