package game.game.modules.go.handler

import game.common.service.SingletonFactory
import game.game.clientMessage.handler.AbsPlayerRequestHandler
import game.game.modules.go.GoService
import game.game.modules.player.model.Player
import game.proto.GoReplayPlayReq

/*
 功能：接收围棋单局完整棋谱播放请求。
 */
class MsgGoReplayPlayHandler : AbsPlayerRequestHandler<Player, GoReplayPlayReq>() {
    private val goService: GoService
        get() = SingletonFactory.getInst(GoService::class.java)

    override suspend fun handlePlayerRequest(owner: Player, request: GoReplayPlayReq) {
        goService.handleGoReplayPlay(owner, request)
    }
}
