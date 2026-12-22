package game.room.modules.go.model

import game.common.nacos.NodeId
import game.proto.GoPieceColor
import game.proto.GoRoomPlayerInfo
import game.proto.PlayerBrief

/*
 功能：围棋房间内单方玩家运行时状态数据模型，支持断线重连后更新最新 Game 节点。
 */
data class GoRoomPlayerState(
    var brief: PlayerBrief,
    var gameNodeId: NodeId?,
    val color: GoPieceColor,
    var online: Boolean = true,
    // 是否为 KataGo 人机棋手（不推送、不回调 Game 结算）
    val isAi: Boolean = false,
    // AI 模拟段位（KataGo humanSLProfile）
    val aiProfile: String = "",
) {
    val playerId: Long
        get() = brief.playerId

    /*
     功能：转换为协议层 GoRoomPlayerInfo 结构。
     */
    fun toProto(): GoRoomPlayerInfo {
        return GoRoomPlayerInfo.newBuilder()
            .setBrief(brief.toBuilder().setOnline(online).build())
            .setColor(color)
            .setOnline(online)
            .build()
    }
}
