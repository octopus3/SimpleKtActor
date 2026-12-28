package game.game.modules.pinball.handler

import game.common.service.SingletonFactory
import game.game.clientMessage.handler.AbsPlayerRequestHandler
import game.game.modules.pinball.PinballService
import game.game.modules.player.model.Player
import game.proto.PinballRewardReq

/*
 功能：接收选择弹球回合奖励请求。
 */
class MsgPinballRewardHandler : AbsPlayerRequestHandler<Player, PinballRewardReq>() {
    private val pinballService: PinballService
        get() = SingletonFactory.getInst(PinballService::class.java)

    override suspend fun handlePlayerRequest(owner: Player, request: PinballRewardReq) {
        pinballService.handlePinballReward(owner, request)
    }
}
