package game.game.modules.pinball.handler

import game.common.service.SingletonFactory
import game.game.clientMessage.handler.AbsPlayerRequestHandler
import game.game.modules.pinball.PinballService
import game.game.modules.player.model.Player
import game.proto.PinballRoundSettleReq

/*
 功能：接收结算弹球回合请求。
 */
class MsgPinballRoundSettleHandler : AbsPlayerRequestHandler<Player, PinballRoundSettleReq>() {
    private val pinballService: PinballService
        get() = SingletonFactory.getInst(PinballService::class.java)

    override suspend fun handlePlayerRequest(owner: Player, request: PinballRoundSettleReq) {
        pinballService.handlePinballRoundSettle(owner, request)
    }
}
