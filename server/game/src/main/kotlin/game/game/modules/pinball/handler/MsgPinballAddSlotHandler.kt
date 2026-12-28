package game.game.modules.pinball.handler

import game.common.service.SingletonFactory
import game.game.clientMessage.handler.AbsPlayerRequestHandler
import game.game.modules.pinball.PinballService
import game.game.modules.player.model.Player
import game.proto.PinballAddSlotReq

/*
 功能：接收新增弹球可部署机关请求。
 */
class MsgPinballAddSlotHandler : AbsPlayerRequestHandler<Player, PinballAddSlotReq>() {
    private val pinballService: PinballService
        get() = SingletonFactory.getInst(PinballService::class.java)

    override suspend fun handlePlayerRequest(owner: Player, request: PinballAddSlotReq) {
        pinballService.handlePinballAddSlot(owner, request)
    }
}
