package game.game.modules.pinball.handler

import game.common.service.SingletonFactory
import game.game.clientMessage.handler.AbsPlayerRequestHandler
import game.game.modules.pinball.PinballService
import game.game.modules.player.model.Player
import game.proto.PinballInfoReq

/*
 功能：接收查询弹球资料请求。
 */
class MsgPinballInfoHandler : AbsPlayerRequestHandler<Player, PinballInfoReq>() {
    private val pinballService: PinballService
        get() = SingletonFactory.getInst(PinballService::class.java)

    override suspend fun handlePlayerRequest(owner: Player, request: PinballInfoReq) {
        pinballService.handlePinballInfo(owner)
    }
}
