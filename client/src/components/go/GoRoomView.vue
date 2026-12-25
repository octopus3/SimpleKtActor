<template>
  <main class="go-room-view-container game-scene">
    <div class="room-page">
      <header class="room-header">
        <div class="header-title">
          <h2 class="title-text">围棋对局 · 房间 {{ go.roomId }}</h2>
          <span class="title-turn" :class="{ 'is-mine': go.isMyTurn }">{{ turnText }}</span>
        </div>
        <div class="header-actions">
          <button class="btn" @click="showChat = true">
            聊天室<NoticeDot v-if="store.hasChatUnread" label="有未读聊天" />
          </button>
          <button class="btn" :disabled="!go.isMyTurn" @click="onPass">虚着</button>
          <button class="btn" :disabled="go.roomFinished || go.countingInProgress || !!go.pendingUndoOfferBy || !canRequestUndo" @click="go.requestUndo()">
            {{ go.pendingUndoOfferBy === store.myPlayerId ? '已申请悔棋...' : '悔棋' }}
          </button>
          <button class="btn" :class="{ 'is-active': showSituation }" :disabled="go.roomFinished" @click="showSituation = !showSituation">
            {{ showSituation ? '关闭形势' : '形势判断' }}
          </button>
          <button class="btn" :disabled="go.roomFinished || go.countingInProgress" @click="onRequestCounting">申请数子</button>
          <button class="btn warn" :disabled="go.roomFinished || go.countingInProgress || !!go.pendingDrawOfferBy" @click="go.offerDraw()">
            {{ go.pendingDrawOfferBy === store.myPlayerId ? '已发起求和...' : '求和' }}
          </button>
          <button class="btn danger" :disabled="go.roomFinished" @click="onResign">认输</button>
          <button v-if="go.roomFinished" class="btn primary" @click="go.leaveFinishedRoom()">返回大厅</button>
        </div>
      </header>

      <div class="room-body">
        <section class="body-board">
          <div class="board-players">
            <div
              v-for="roomPlayer in sortedPlayers"
              :key="roomPlayer.brief?.playerId || ''"
              class="players-item"
              :class="{ 'is-active': !go.roomFinished && roomPlayer.color === go.currentTurn }"
            >
              <span class="item-stone" :class="roomPlayer.color === BLACK ? 'is-black' : 'is-white'"></span>
              <div class="item-info">
                <div class="info-name">
                  {{ roomPlayer.brief?.nickname }}
                  <span v-if="roomPlayer.brief?.playerId === store.myPlayerId" class="name-self">我</span>
                </div>
                <div class="info-desc">
                  {{ roomPlayer.color === BLACK ? '执黑（先手 · 贴 7.5 目）' : '执白（受贴 7.5 目）' }} · 提子 {{ capturedOf(roomPlayer.color) }} · 积分 {{ roomPlayer.brief?.score }}
                </div>
              </div>
              <span class="item-online" :class="roomPlayer.online ? 'is-online' : 'is-offline'">
                {{ roomPlayer.online ? '在线' : '离线（保留对局）' }}
              </span>
            </div>
          </div>

          <div class="board-box">
            <GoBoard
              :board-size="go.boardSize"
              :cells="go.board"
              :last-move="go.lastMove"
              :interactive="go.isMyTurn"
              :preview-color="go.myRoomPlayer?.color"
              :dead-stones="boardDeadStones"
              :territory="situation?.ownership"
              @move="onBoardMove"
            />
          </div>
          <div class="board-desc">
            第 {{ go.totalSteps }} 手 · {{ passText }} · 中国规则数子，双方连续各虚着一次或申请数子后进入数子确认
          </div>
          <div v-if="situation" class="board-situation">
            <div class="situation-main">
              <span>形势判断：黑 {{ situation.blackScore.toFixed(1) }} 目 · 白 {{ situation.whiteScore.toFixed(1) }} 目（含贴目 7.5）</span>
              <span class="situation-diff" :class="situationDiffClass">{{ situationMyLeadText }}</span>
            </div>
            <div class="situation-desc">前端粗略估算，仅供参考，最终以数子结果为准</div>
          </div>

          <!-- 数子判定与确认面板（不遮挡棋盘，便于查看死子标记） -->
          <div v-if="go.countingComputing" class="board-counting">
            <div class="counting-title">正在判定死子并按中国规则数子...</div>
          </div>
          <div v-else-if="go.countingOffer" class="board-counting">
            <div class="counting-title">{{ countingTitle }}</div>
            <div class="counting-score">
              黑 {{ formatScore(go.countingOffer.blackScore) }} 目 : 白 {{ formatScore(go.countingOffer.whiteScore) }} 目（含贴目）· {{ countingLeadText }}
            </div>
            <div class="counting-desc">
              棋盘上半透明并打叉的棋子为判定的死子（共 {{ go.countingOffer.deadStones?.length ?? 0 }} 颗），已计入对方。
            </div>
            <div v-if="go.needMyCountingConfirm" class="counting-actions">
              <button class="btn success" @click="go.respondCounting(true)">同意结果并终局</button>
              <button class="btn danger" @click="go.respondCounting(false)">不同意，继续下</button>
            </div>
            <div v-else class="counting-desc">已确认，等待对手确认数子结果...</div>
          </div>
        </section>

        <aside class="body-chat">
          <ChatPanel room />
        </aside>
      </div>

      <GameDialog v-if="showChat && !go.incomingDrawOffer && !go.incomingUndoOffer && !go.finishData" title="聊天室" @close="showChat = false">
        <ChatPanel />
      </GameDialog>

      <!-- 对手求和确认弹窗 -->
      <div v-if="go.incomingDrawOffer" class="modal-mask">
        <div class="modal-card">
          <h3>对手请求和棋</h3>
          <p>{{ go.incomingDrawOffer.fromNickname }} 向您发起了求和申请，是否同意？</p>
          <div class="draw-actions">
            <button class="btn success" @click="go.respondDraw(true)">同意和棋</button>
            <button class="btn danger" @click="go.respondDraw(false)">拒绝继续下</button>
          </div>
        </div>
      </div>

      <!-- 对手悔棋确认弹窗 -->
      <div v-if="go.incomingUndoOffer" class="modal-mask">
        <div class="modal-card">
          <h3>对手申请悔棋</h3>
          <p>{{ go.incomingUndoOffer.fromNickname }} 申请悔棋，是否同意？</p>
          <div class="draw-actions">
            <button class="btn success" @click="go.respondUndo(true)">同意悔棋</button>
            <button class="btn danger" @click="go.respondUndo(false)">拒绝悔棋</button>
          </div>
        </div>
      </div>

      <!-- 终局结算弹窗 -->
      <div v-if="go.finishData" class="modal-mask">
        <div class="modal-card settle-content">
          <h2 class="settle-title">{{ finishTitle }}</h2>
          <p class="settle-desc">{{ reasonText }}</p>
          <p v-if="isCountFinish" class="settle-score">
            黑 {{ formatScore(go.finishData.blackScore) }} 目 : 白 {{ formatScore(go.finishData.whiteScore) }} 目（含贴目）
            <span v-if="go.finishData.deadStones?.length">· 提掉死子 {{ go.finishData.deadStones.length }} 颗</span>
          </p>
          <div class="settle-list">
            <div
              v-for="settle in go.finishData.settles"
              :key="settle.playerId || ''"
              class="settle-item"
              :class="{ 'is-mine': settle.playerId === store.myPlayerId }"
            >
              <strong class="item-name">{{ nicknameOf(settle.playerId) }}</strong>
              <span class="item-score">积分 {{ settle.scoreDelta ? formatSigned(settle.scoreDelta) : '不变' }} → {{ toNum(settle.newScore) }}</span>
              <span class="item-beans">剩余豆子 {{ toNum(settle.newBeans) }}</span>
              <span class="item-result" :class="`is-${resultKind(settle.playerId)}`">{{ resultLabel(settle.playerId) }}</span>
            </div>
          </div>
          <button class="btn primary settle-btn" @click="go.leaveFinishedRoom()">返回大厅</button>
        </div>
      </div>
    </div>
  </main>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import GoBoard from './GoBoard.vue'
import GameDialog from '../GameDialog.vue'
import NoticeDot from '../NoticeDot.vue'
import ChatPanel from '../ChatPanel.vue'
import { proto } from '../../proto/game_proto'
import { useGameStore } from '../../stores/gameStore'
import { useGoStore } from '../../stores/goStore'
import { estimateGoSituation } from '../../utils/goSituation'

const BLACK = proto.GoPieceColor.GoBlack

const store = useGameStore()
const go = useGoStore()
const showChat = ref(false)
const showSituation = ref(false)

// 棋盘上只要有棋子即可随时悔棋
const canRequestUndo = computed(() => go.totalSteps > 0)

function onBoardMove(x: number, y: number) {
  showSituation.value = false
  go.makeMove(x, y)
}

// 形势判断只在打开时计算，数子确认与终局阶段以服务端结果为准
const situation = computed(() => {
  if (!showSituation.value || go.roomFinished || go.countingOffer) {
    return null
  }
  return estimateGoSituation(go.board, go.boardSize)
})

// 以当前玩家视角计算的目数差（正数表示我方领先，负数表示我方落后）
const situationMyDiff = computed(() => {
  if (!situation.value || !go.myRoomPlayer) {
    return null
  }
  const diff = situation.value.blackScore - situation.value.whiteScore
  return go.myRoomPlayer.color === BLACK ? diff : -diff
})

const situationMyLeadText = computed(() => {
  if (!situation.value) {
    return ''
  }
  if (situationMyDiff.value === null) {
    return leadText(situation.value.blackScore * 10, situation.value.whiteScore * 10)
  }
  if (situationMyDiff.value === 0) {
    return '双方持平'
  }
  return situationMyDiff.value > 0
    ? `我方领先 ${situationMyDiff.value.toFixed(1)} 目`
    : `我方落后 ${(-situationMyDiff.value).toFixed(1)} 目`
})

const situationDiffClass = computed(() => {
  if (situationMyDiff.value === null || situationMyDiff.value === 0) {
    return ''
  }
  return situationMyDiff.value > 0 ? 'is-ahead' : 'is-behind'
})

// 数子待确认时标记服务端判定的死子；终局后保留数子终局的死子；形势判断时标记估算的死子
const boardDeadStones = computed(() => go.countingOffer?.deadStones ?? go.finishData?.deadStones ?? situation.value?.deadStones ?? [])

const countingTitle = computed(() => {
  const requesterId = go.countingOffer?.requesterId
  if (!requesterId) {
    return '双方连续虚着，请确认数子结果'
  }
  return requesterId === store.myPlayerId ? '您申请了数子，等待对手确认' : '对手申请数子，请确认结果'
})

const countingLeadText = computed(() => leadText(go.countingOffer?.blackScore ?? 0, go.countingOffer?.whiteScore ?? 0))

// 得分为 10 倍定点数
function leadText(blackScoreTenths: number, whiteScoreTenths: number): string {
  const diff = (blackScoreTenths - whiteScoreTenths) / 10
  if (diff === 0) {
    return '双方持平'
  }
  return diff > 0 ? `黑领先 ${diff.toFixed(1)} 目` : `白领先 ${(-diff).toFixed(1)} 目`
}

// 黑方固定显示在左侧
const sortedPlayers = computed(() => [...go.roomPlayers].sort((a, b) => (a.color ?? 0) - (b.color ?? 0)))

const turnText = computed(() => {
  if (go.roomFinished) {
    return '对局已结束'
  }
  if (go.countingComputing) {
    return '数子判定中'
  }
  if (go.countingOffer) {
    return '等待确认数子结果'
  }
  const colorName = go.currentTurn === BLACK ? '黑棋' : '白棋'
  return go.isMyTurn ? `轮到您落子（${colorName}）` : `等待对手落子（${colorName}）`
})

const passText = computed(() => (go.consecutivePasses > 0 ? `已连续虚着 ${go.consecutivePasses} 次` : '无虚着'))

const isCountFinish = computed(() => go.finishData?.reason === proto.GoFinishReason.GoFinishCount)

const finishTitle = computed(() => {
  const winnerId = go.finishData?.winnerPlayerId
  if (!winnerId) {
    return '本局和棋'
  }
  return winnerId === store.myPlayerId ? '恭喜获胜！' : '遗憾落败'
})

const reasonText = computed(() => {
  switch (go.finishData?.reason) {
    case proto.GoFinishReason.GoFinishCount:
      return '结束原因：双方确认数子结果，按中国规则定胜负'
    case proto.GoFinishReason.GoFinishResign:
      return '结束原因：一方认输'
    case proto.GoFinishReason.GoFinishDraw:
      return '结束原因：双方协议和棋'
    default:
      return '对局已结束'
  }
})

function capturedOf(color?: number | null): number {
  return color === BLACK ? go.blackCaptured : go.whiteCaptured
}

function nicknameOf(playerId?: string | null): string {
  const roomPlayer = go.roomPlayers.find((p) => p.brief?.playerId === playerId)
  const colorName = roomPlayer?.color === BLACK ? '黑' : '白'
  const selfMark = playerId === store.myPlayerId ? '(我)' : ''
  return `${selfMark}${roomPlayer?.brief?.nickname ?? playerId}（${colorName}）`
}

function resultKind(playerId?: string | null): 'win' | 'lose' | 'draw' {
  const winnerId = go.finishData?.winnerPlayerId
  if (!winnerId) {
    return 'draw'
  }
  return winnerId === playerId ? 'win' : 'lose'
}

function resultLabel(playerId?: string | null): string {
  return { win: '胜利', lose: '失败', draw: '和棋' }[resultKind(playerId)]
}

// 服务端得分为 10 倍定点数
function formatScore(score?: number | null): string {
  return ((score ?? 0) / 10).toFixed(1)
}

function formatSigned(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`
}

function toNum(value: number | { toNumber(): number } | null | undefined): number {
  if (value === null || value === undefined) {
    return 0
  }
  return typeof value === 'number' ? value : value.toNumber()
}

function onPass() {
  const hint = go.consecutivePasses > 0 ? '对手刚刚已虚着，您再虚着将进入数子确认，确认吗？' : '确认虚着（停一手）吗？'
  if (window.confirm(hint)) {
    go.pass()
  }
}

function onRequestCounting() {
  if (window.confirm('确认申请数子吗？系统将判定死子并按中国规则数子，对手同意后终局。')) {
    go.requestCounting()
  }
}

function onResign() {
  if (window.confirm('确认认输并结束本局吗？')) {
    go.resign()
  }
}
</script>

<style scoped>
.go-room-view-container {
  background: linear-gradient(#102222b0, #071c20dc), url('../../assets/game/lobby.webp') center/cover fixed;
}
.room-page {
  max-width: 1240px;
  margin: 0 auto;
  padding: 18px;
}
.room-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 16px;
  padding: 12px 16px;
  background: #14282be6;
  border: 1px solid #96835988;
}
.header-title {
  display: flex;
  align-items: center;
  gap: 12px;
}
.title-text {
  margin: 0;
  font-size: 19px;
  color: #f2d59b;
  font-family: var(--display);
}
.title-turn {
  background: #334155;
  padding: 5px 12px;
  border-radius: 999px;
  font-size: 13px;
}
.title-turn.is-mine {
  background: #059669;
  color: #fff;
  font-weight: 600;
}
.header-actions .btn.is-active {
  color: #1f2937;
  background: #f4d386;
}
.header-actions {
  display: flex;
  gap: 8px;
}
.room-body {
  display: grid;
  grid-template-columns: 1fr 320px;
  gap: 18px;
}
.body-board {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 16px;
  background: #182d30ed;
  border: 1px solid #334155;
  border-radius: 14px;
}
.board-players {
  width: 100%;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  margin-bottom: 14px;
}
.players-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  background: #0f172a;
  border: 1px solid #334155;
  border-radius: 10px;
}
.players-item.is-active {
  border-color: #dec38e;
  box-shadow: 0 0 0 1px #a88d504f;
}
.item-stone {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  flex-shrink: 0;
}
.item-stone.is-black {
  background: #111827;
  border: 1px solid #64748b;
}
.item-stone.is-white {
  background: #f8fafc;
}
.item-info {
  flex: 1;
}
.info-name {
  font-weight: 600;
  font-size: 14px;
}
.name-self {
  margin-left: 6px;
  padding: 1px 6px;
  font-size: 11px;
  background: #2563eb;
  border-radius: 999px;
}
.info-desc {
  font-size: 12px;
  color: #94a3b8;
}
.item-online {
  padding: 3px 8px;
  font-size: 11px;
  border-radius: 999px;
}
.item-online.is-online {
  background: rgba(74, 222, 128, 0.15);
  color: #4ade80;
}
.item-online.is-offline {
  background: rgba(248, 113, 113, 0.18);
  color: #fca5a5;
}
.board-box {
  width: 100%;
  max-width: 680px;
}
.board-desc {
  margin-top: 10px;
  font-size: 12px;
  color: #94a3b8;
}
.board-situation {
  width: 100%;
  max-width: 680px;
  margin-top: 10px;
  padding: 10px 14px;
  text-align: center;
  background: #0f172a;
  border: 1px solid #334155;
  border-radius: 10px;
}
.situation-main {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  color: #e2e8f0;
}
.situation-diff {
  padding: 2px 10px;
  font-weight: 700;
  color: #f4d386;
  background: #1e293b;
  border-radius: 999px;
}
.situation-diff.is-ahead {
  color: #4ade80;
  background: #14532d66;
}
.situation-diff.is-behind {
  color: #f87171;
  background: #7f1d1d66;
}
.situation-desc {
  margin-top: 4px;
  font-size: 12px;
  color: #94a3b8;
}
.board-counting {
  width: 100%;
  max-width: 680px;
  margin-top: 12px;
  padding: 12px 16px;
  text-align: center;
  background: #0f172a;
  border: 1px solid #dec38e88;
  border-radius: 10px;
}
.counting-title {
  font-weight: 700;
  color: #f2d59b;
}
.counting-score {
  margin-top: 6px;
  font-size: 14px;
  font-weight: 600;
  color: #f4d386;
}
.counting-desc {
  margin-top: 6px;
  font-size: 12px;
  color: #94a3b8;
}
.counting-actions {
  display: flex;
  justify-content: center;
  gap: 10px;
  margin-top: 10px;
}
.body-chat {
  display: flex;
  flex-direction: column;
  height: 720px;
  padding: 14px;
  background: #182d30ed;
  border: 1px solid #334155;
  border-radius: 14px;
}
.draw-actions {
  display: flex;
  justify-content: center;
  gap: 10px;
}
.settle-content {
  width: 460px;
}
.settle-title {
  margin: 0 0 8px;
}
.settle-desc {
  margin-bottom: 6px;
}
.settle-score {
  color: #f4d386;
  font-weight: 600;
}
.settle-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 18px;
}
.settle-item {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 76px 10px 14px;
  font-size: 13px;
  text-align: left;
  background: #0f172a;
  border: 1px solid transparent;
  border-radius: 8px;
}
.settle-item.is-mine {
  border-color: #dec38e88;
  background: #142636;
}
.item-result {
  position: absolute;
  right: 14px;
  top: 50%;
  transform: translateY(-50%);
  padding: 4px 10px;
  font-size: 13px;
  font-weight: 700;
  border-radius: 999px;
}
.item-result.is-win {
  color: #4ade80;
  background: rgba(74, 222, 128, 0.16);
}
.item-result.is-lose {
  color: #f87171;
  background: rgba(248, 113, 113, 0.16);
}
.item-result.is-draw {
  color: #e2c88f;
  background: rgba(226, 200, 143, 0.14);
}
.settle-btn {
  width: 100%;
  padding: 10px;
}
@media (max-width: 980px) {
  .room-body {
    grid-template-columns: 1fr;
  }
  .body-chat {
    height: 420px;
  }
}
</style>
