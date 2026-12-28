package game.game.modules.pinball.handler

import game.common.service.SingletonFactory
import game.game.clientMessage.handler.AbsPlayerRequestHandler
import game.game.modules.pinball.PinballService
import game.game.modules.player.model.Player
import game.proto.PinballAbandonReq

/*
 功能：接收放弃弹球对局请求。
 */
class MsgPinballAbandonHandler : AbsPlayerRequestHandler<Player, PinballAbandonReq>() {
    private val pinballService: PinballService
        get() = SingletonFactory.getInst(PinballService::class.java)

    override suspend fun handlePlayerRequest(owner: Player, request: PinballAbandonReq) {
        pinballService.handlePinballAbandon(owner, request)
    }
}
