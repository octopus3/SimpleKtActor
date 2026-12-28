package game.game.modules.pinball.handler

import game.common.service.SingletonFactory
import game.game.clientMessage.handler.AbsPlayerRequestHandler
import game.game.modules.pinball.PinballService
import game.game.modules.player.model.Player
import game.proto.PinballDeployReq

/*
 功能：接收部署弹球机关请求。
 */
class MsgPinballDeployHandler : AbsPlayerRequestHandler<Player, PinballDeployReq>() {
    private val pinballService: PinballService
        get() = SingletonFactory.getInst(PinballService::class.java)

    override suspend fun handlePlayerRequest(owner: Player, request: PinballDeployReq) {
        pinballService.handlePinballDeploy(owner, request)
    }
}
