package game.game.modules.go.handler

import game.common.service.SingletonFactory
import game.game.clientMessage.handler.AbsPlayerRequestHandler
import game.game.modules.go.GoService
import game.game.modules.player.model.Player
import game.proto.GoReplayListReq

/*
 功能：接收围棋历史棋谱摘要列表请求。
 */
class MsgGoReplayListHandler : AbsPlayerRequestHandler<Player, GoReplayListReq>() {
    private val goService: GoService
        get() = SingletonFactory.getInst(GoService::class.java)

    override suspend fun handlePlayerRequest(owner: Player, request: GoReplayListReq) {
        goService.handleGoReplayList(owner)
    }
}
