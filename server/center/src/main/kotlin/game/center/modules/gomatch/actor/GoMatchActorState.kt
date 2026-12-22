package game.center.modules.gomatch.actor

import game.center.modules.gomatch.model.GoMatchEntry
import game.common.actor.ActorStateBase

/*
 功能：GoMatchActor 运行时匹配队列状态。
 */
data class GoMatchActorState(
    // 玩家 ID -> 围棋匹配入队记录（按入队先后 FIFO 排序）
    val playerId2MatchEntryMap: LinkedHashMap<Long, GoMatchEntry> = LinkedHashMap(),
) : ActorStateBase<GoMatchActorId>
