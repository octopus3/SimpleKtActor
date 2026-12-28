package game.game.modules.pinball.handler

import game.common.service.SingletonFactory
import game.game.clientMessage.handler.AbsPlayerRequestHandler
import game.game.modules.pinball.PinballService
import game.game.modules.player.model.Player
import game.proto.PinballStartReq

/*
 功能：接收开始或恢复弹球对局请求。
 */
class MsgPinballStartHandler : AbsPlayerRequestHandler<Player, PinballStartReq>() {
    private val pinballService: PinballService
        get() = SingletonFactory.getInst(PinballService::class.java)

    override suspend fun handlePlayerRequest(owner: Player, request: PinballStartReq) {
        pinballService.handlePinballStart(owner)
    }
}
