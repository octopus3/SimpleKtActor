<template>
  <div class="go-replay-player-container">
    <div class="replay-board-box">
      <ul class="board-seat-list">
        <li v-for="seat in sortedSeats" :key="seat.playerId!" class="seat-item" :class="{ 'is-me': seat.playerId === myPlayerId }">
          <span class="seat-stone" :class="{ 'is-white': seat.color === WHITE }"></span>
          <span class="seat-name">{{ seat.nickname }}</span>
          <span class="seat-desc">
            {{ seat.color === WHITE ? '执白' : '执黑' }}{{ seat.playerId === myPlayerId ? ' · 我' : '' }}
            · 提 {{ seat.color === WHITE ? displayFrame.whiteCaptured : displayFrame.blackCaptured }} 子
          </span>
        </li>
      </ul>
      <GoBoard
        :board-size="boardSize"
        :cells="displayFrame.cells"
        :last-move="displayLastMove"
        :dead-stones="visibleDeadStones"
        :interactive="trialMode"
        :preview-color="trialMode ? trialNextColor : null"
        @move="onTrialMove"
      />
    </div>

    <aside class="replay-panel-box">
      <h3 class="panel-title">{{ statusText }}</h3>
      <p class="panel-counter">
        第 <b>{{ step }}</b> 手 / 共 {{ totalSteps }} 手
        <span v-if="trialMode" class="counter-trial">（试下 +{{ trialMoves.length }} 手）</span>
      </p>
      <input
        v-model.number="step"
        class="panel-progress"
        type="range"
        min="0"
        :max="totalSteps"
        aria-label="回放进度"
        @input="onSliderInput"
      />
      <p class="panel-action" aria-live="polite">{{ actionText }}</p>
      <p v-if="!trialMode && finished" class="panel-ending">{{ endingText }}</p>

      <!-- 手数控制 -->
      <div class="panel-control-box">
        <button class="control-btn" :disabled="step === 0" title="回到开头" @click="jumpTo(0)">|‹</button>
        <button class="control-btn" :disabled="step === 0" title="快退 5 手" @click="jumpTo(step - 5)">«5</button>
        <button class="control-btn" :disabled="step === 0" title="上一手" @click="jumpTo(step - 1)">上一手</button>
        <button class="control-btn is-primary" @click="togglePlay">{{ finished ? '重播' : playing ? '暂停' : '播放' }}</button>
        <button class="control-btn" :disabled="finished" title="下一手" @click="jumpTo(step + 1)">下一手</button>
        <button class="control-btn" :disabled="finished" title="快进 5 手" @click="jumpTo(step + 5)">5»</button>
        <button class="control-btn" :disabled="finished" title="跳到终局" @click="jumpTo(totalSteps)">›|</button>
      </div>

      <!-- 跳手与倍速 -->
      <div class="panel-jump-box">
        <label class="jump-label">
          跳至
          <input
            v-model="jumpInput"
            class="jump-input"
            type="number"
            min="0"
            :max="totalSteps"
            placeholder="手数"
            @keyup.enter="applyJumpInput"
          />
          手
        </label>
        <button class="control-btn" @click="applyJumpInput">跳转</button>
        <div class="jump-speed-box">
          <button
            v-for="speed in SPEED_OPTIONS"
            :key="speed"
            class="speed-btn"
            :class="{ 'is-active': playSpeed === speed }"
            @click="playSpeed = speed"
          >
            {{ speed }}x
          </button>
        </div>
      </div>

      <!-- 试下摆棋与下载棋谱 -->
      <div class="panel-tool-box">
        <button class="tool-btn" :class="{ 'is-active': trialMode }" @click="toggleTrialMode">
          {{ trialMode ? '退出试下' : '试下摆棋' }}
        </button>
        <button class="tool-btn" @click="downloadSgf">下载 SGF 棋谱</button>
      </div>

      <!-- 试下模式专属控制 -->
      <div v-if="trialMode" class="panel-trial-box">
        <p class="trial-tip">点击棋盘空位自由摆棋，不影响原谱</p>
        <div class="trial-action-box">
          <button class="control-btn" @click="toggleTrialColor">
            下一手：{{ trialNextColor === WHITE ? '白棋' : '黑棋' }}
          </button>
          <button class="control-btn" :disabled="!trialMoves.length" @click="undoTrialMove">悔一手</button>
          <button class="control-btn" :disabled="!trialMoves.length" @click="resetTrialMoves">清空试下</button>
        </div>
      </div>
    </aside>
  </div>
</template>

<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { proto } from '../../proto/game_proto'
import type { ProtoView } from '../../net/protoView'
import { useGameStore } from '../../stores/gameStore'
import { applyGoStone, buildGoReplayFrames, buildGoSgf, goMoveLabel, type GoReplayFrame } from '../../utils/goReplayBoard'
import GoBoard from './GoBoard.vue'

interface TrialMoveRecord {
  x: number
  y: number
  color: number
  capturedCount: number
  frame: GoReplayFrame
}

const props = defineProps<{
  replay: ProtoView<proto.IGoReplayPlayResp>
  summary: ProtoView<proto.IGoReplaySummary>
}>()

const BASE_INTERVAL_MILLIS = 1000
const SPEED_OPTIONS = [0.5, 1, 2]
const BLACK = proto.GoPieceColor.GoBlack
const WHITE = proto.GoPieceColor.GoWhite

const gameStore = useGameStore()
const myPlayerId = computed(() => gameStore.myPlayerId)

const step = ref(0)
const playing = ref(false)
const playSpeed = ref(1)
const jumpInput = ref('')
let playTimer: number | undefined

// 试下摆棋状态
const trialMode = ref(false)
const trialNextColor = ref<number>(BLACK)
const trialMoves = ref<TrialMoveRecord[]>([])

const boardSize = computed(() => props.replay.boardSize || props.summary.boardSize || 19)
const moves = computed(() => props.replay.moves || [])
const totalSteps = computed(() => moves.value.length)
// 所有局面一次性推演好，前进、后退和拖动进度都直接取帧
const frames = computed(() => buildGoReplayFrames(boardSize.value, moves.value))
const currentFrame = computed(() => frames.value[Math.min(step.value, frames.value.length - 1)])
const currentMove = computed(() => (step.value > 0 ? moves.value[step.value - 1] : null))
const finished = computed(() => step.value >= totalSteps.value)
const sortedSeats = computed(() => [...(props.summary.players || [])].sort((a, b) => (a.color ?? 0) - (b.color ?? 0)))

const displayFrame = computed<GoReplayFrame>(() => {
  if (trialMode.value && trialMoves.value.length > 0) {
    return trialMoves.value[trialMoves.value.length - 1].frame
  }
  return currentFrame.value
})

const displayLastMove = computed(() => {
  if (trialMode.value && trialMoves.value.length > 0) {
    const lastTrial = trialMoves.value[trialMoves.value.length - 1]
    return { x: lastTrial.x, y: lastTrial.y, isPass: false }
  }
  return currentMove.value
})

const visibleDeadStones = computed(() =>
  !trialMode.value && finished.value && props.summary.reason === proto.GoFinishReason.GoFinishCount
    ? props.replay.deadStones || []
    : null,
)

const sideName = (color?: number | null) => (color === WHITE ? '白方' : '黑方')

const statusText = computed(() => {
  if (trialMode.value) return '试下摆棋中'
  if (finished.value) return '已至终局'
  return playing.value ? '正在播放' : '已暂停'
})

const actionText = computed(() => {
  if (trialMode.value) {
    if (!trialMoves.value.length) {
      return `从第 ${step.value} 手开始试下 · 请落${trialNextColor.value === WHITE ? '白' : '黑'}子`
    }
    const lastTrial = trialMoves.value[trialMoves.value.length - 1]
    const label = goMoveLabel(lastTrial.x, lastTrial.y, boardSize.value)
    return `试下第 ${trialMoves.value.length} 手 · ${sideName(lastTrial.color)} ${label}${lastTrial.capturedCount > 0 ? `，提 ${lastTrial.capturedCount} 子` : ''}`
  }
  const move = currentMove.value
  if (!move) return '开局 · 等待第一手'
  if (move.isPass) return `${sideName(move.color)}虚着（停一手）`
  const previousFrame = frames.value[step.value - 1]
  const capturedCount = move.color === WHITE
    ? currentFrame.value.whiteCaptured - previousFrame.whiteCaptured
    : currentFrame.value.blackCaptured - previousFrame.blackCaptured
  const label = goMoveLabel(move.x ?? 0, move.y ?? 0, boardSize.value)
  return `${sideName(move.color)}落子 · ${label}${capturedCount > 0 ? `，提 ${capturedCount} 子` : ''}`
})

const endingText = computed(() => {
  const { reason, winnerColor } = props.summary
  if (reason === proto.GoFinishReason.GoFinishDraw) return '双方协议和棋'
  const winnerName = winnerColor === BLACK || winnerColor === WHITE ? sideName(winnerColor) : ''
  if (reason === proto.GoFinishReason.GoFinishResign) {
    return winnerName ? `${sideName(winnerColor === BLACK ? WHITE : BLACK)}认输，${winnerName}获胜` : '一方认输'
  }
  if (reason === proto.GoFinishReason.GoFinishCount) {
    const blackScore = props.summary.blackScore ?? 0
    const whiteScore = props.summary.whiteScore ?? 0
    const margin = (Math.abs(blackScore - whiteScore) / 10).toFixed(1)
    return `数子终局 · 黑 ${(blackScore / 10).toFixed(1)} : 白 ${(whiteScore / 10).toFixed(1)}${winnerName ? ` · ${winnerName}胜 ${margin} 目` : ''}`
  }
  return winnerName ? `${winnerName}获胜` : '对局结束'
})

function stopTimer() {
  window.clearTimeout(playTimer)
  playTimer = undefined
}

function scheduleNext() {
  stopTimer()
  if (!playing.value) return
  if (finished.value) {
    playing.value = false
    return
  }
  playTimer = window.setTimeout(() => {
    step.value++
    scheduleNext()
  }, Math.round(BASE_INTERVAL_MILLIS / playSpeed.value))
}

function pause() {
  playing.value = false
  stopTimer()
}

function exitTrialMode() {
  trialMode.value = false
  trialMoves.value = []
}

function onSliderInput() {
  pause()
  exitTrialMode()
}

function jumpTo(targetStep: number) {
  pause()
  exitTrialMode()
  step.value = Math.max(0, Math.min(targetStep, totalSteps.value))
}

function applyJumpInput() {
  const parsed = Number.parseInt(String(jumpInput.value), 10)
  if (Number.isNaN(parsed)) return
  jumpTo(parsed)
  jumpInput.value = ''
}

function togglePlay() {
  exitTrialMode()
  if (finished.value) {
    step.value = 0
    playing.value = true
  } else {
    playing.value = !playing.value
  }
  scheduleNext()
}

function defaultNextColorForStep(): number {
  const nextMove = moves.value[step.value]
  if (nextMove?.color === BLACK || nextMove?.color === WHITE) return nextMove.color
  const prevMove = currentMove.value
  if (prevMove?.color === BLACK) return WHITE
  if (prevMove?.color === WHITE) return BLACK
  return BLACK
}

function toggleTrialMode() {
  if (trialMode.value) {
    exitTrialMode()
    return
  }
  pause()
  trialMoves.value = []
  trialNextColor.value = defaultNextColorForStep()
  trialMode.value = true
}

function toggleTrialColor() {
  trialNextColor.value = trialNextColor.value === BLACK ? WHITE : BLACK
}

function onTrialMove(x: number, y: number) {
  if (!trialMode.value) return
  const baseFrame = displayFrame.value
  const color = trialNextColor.value
  const applied = applyGoStone(baseFrame.cells, boardSize.value, x, y, color, false)
  if (!applied) return
  const nextFrame: GoReplayFrame = {
    cells: applied.cells,
    blackCaptured: baseFrame.blackCaptured + (color === BLACK ? applied.capturedCount : 0),
    whiteCaptured: baseFrame.whiteCaptured + (color === WHITE ? applied.capturedCount : 0),
  }
  trialMoves.value = [
    ...trialMoves.value,
    { x, y, color, capturedCount: applied.capturedCount, frame: nextFrame },
  ]
  trialNextColor.value = color === BLACK ? WHITE : BLACK
}

function undoTrialMove() {
  if (!trialMoves.value.length) return
  const removed = trialMoves.value[trialMoves.value.length - 1]
  trialMoves.value = trialMoves.value.slice(0, -1)
  trialNextColor.value = removed.color
}

function resetTrialMoves() {
  trialMoves.value = []
  trialNextColor.value = defaultNextColorForStep()
}

function downloadSgf() {
  const sgfContent = buildGoSgf(props.summary, props.replay)
  const blackName = props.summary.players?.find((seat) => seat.color === BLACK)?.nickname || '黑方'
  const whiteName = props.summary.players?.find((seat) => seat.color === WHITE)?.nickname || '白方'
  const safeName = `${blackName}_vs_${whiteName}_${boardSize.value}路`.replace(/[\\/:*?"<>|]/g, '_')
  const blob = new Blob([sgfContent], { type: 'application/x-go-sgf;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `go_${safeName}.sgf`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

// 打开新棋谱时从空盘开始自动播放
watch(
  () => props.replay,
  () => {
    exitTrialMode()
    step.value = 0
    playing.value = true
    scheduleNext()
  },
  { immediate: true },
)

onUnmounted(stopTimer)
</script>

<style scoped>
.go-replay-player-container {
  display: grid;
  align-items: center;
  color: #e9e5d6;
}
.board-seat-list {
  display: flex;
  justify-content: space-between;
  margin: 0;
  padding: 0;
  list-style: none;
}
.seat-item {
  display: grid;
  grid-template-columns: auto 1fr;
  align-items: center;
  column-gap: 7px;
}
.seat-item.is-me .seat-name {
  color: #f0d8aa;
}
.seat-stone {
  grid-row: 1 / 3;
  border-radius: 50%;
  border: 1px solid #9f9989;
  background: radial-gradient(at 30% 20%, #6b6d63, #161511);
}
.seat-stone.is-white {
  background: radial-gradient(at 30% 20%, #fff, #c1bcac);
}
.seat-desc {
  color: #b5c6bb;
}
.replay-panel-box {
  display: grid;
}
.panel-title {
  margin: 0;
  color: #f0d8aa;
  font-family: var(--display);
  font-weight: 600;
}
.panel-counter {
  margin: 0;
  color: #b5c6bb;
}
.panel-counter b {
  color: #efce8c;
  font-family: Georgia, serif;
}
.counter-trial {
  color: #7ee3b8;
}
.panel-progress {
  width: 100%;
  accent-color: #cba770;
}
.panel-action {
  margin: 0;
  color: #ffdfac;
  font-family: var(--display);
}
.panel-ending {
  margin: 0;
  color: #e5cf9f;
}
.panel-control-box {
  display: flex;
  flex-wrap: wrap;
}
.control-btn {
  border: 1px solid #8d7b5699;
  border-radius: 4px;
  background: #12272c;
  color: #e3c48e;
  cursor: pointer;
}
.control-btn.is-primary {
  border-color: #c7aa77;
  background: linear-gradient(#e4ce94, #c6a260);
  color: #362e20;
  font-weight: 600;
}
.control-btn:hover:not(:disabled) {
  opacity: 0.9;
}
.control-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.control-btn:focus-visible,
.speed-btn:focus-visible,
.tool-btn:focus-visible {
  outline: 2px solid #ffd387;
  outline-offset: 2px;
}
.panel-jump-box {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
}
.jump-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #b5c6bb;
}
.jump-input {
  width: 58px;
  padding: 4px 6px;
  border: 1px solid #8d7b5699;
  border-radius: 4px;
  background: #0d1d21;
  color: #f0d8aa;
  text-align: center;
}
.jump-speed-box {
  display: inline-flex;
  margin-left: auto;
  gap: 4px;
}
.speed-btn {
  padding: 4px 8px;
  border: 1px solid #8d7b5666;
  border-radius: 4px;
  background: #102327;
  color: #b5c6bb;
  cursor: pointer;
}
.speed-btn.is-active {
  border-color: #c7aa77;
  background: #233f44;
  color: #f0d8aa;
  font-weight: 600;
}
.panel-tool-box {
  display: flex;
  flex-wrap: wrap;
}
.tool-btn {
  flex: 1;
  border: 1px solid #8d7b56aa;
  border-radius: 4px;
  background: #173036;
  color: #f0d8aa;
  cursor: pointer;
}
.tool-btn.is-active {
  border-color: #5cc99d;
  background: #153c33;
  color: #8df2c8;
  font-weight: 600;
}
.tool-btn:hover {
  opacity: 0.92;
}
.panel-trial-box {
  display: grid;
  border: 1px solid #5cc99d66;
  border-radius: 6px;
  background: #0e2724;
}
.trial-tip {
  margin: 0;
  color: #9edbc2;
}
.trial-action-box {
  display: flex;
  flex-wrap: wrap;
}

@media (min-width: 980px) {
  .go-replay-player-container {
    grid-template-columns: minmax(0, 1.7fr) minmax(240px, 1fr);
    gap: 22px;
    margin-top: 12px;
  }
  .board-seat-list {
    padding-bottom: 10px;
  }
  .seat-name {
    font-size: 14px;
  }
  .seat-desc {
    font-size: 12px;
  }
  .seat-stone {
    width: 18px;
    height: 18px;
  }
  .replay-panel-box {
    gap: 10px;
    padding: 16px;
    border-left: 1px solid #b59a655e;
  }
  .panel-title {
    font-size: 24px;
  }
  .panel-counter {
    font-size: 13px;
  }
  .panel-counter b {
    font-size: 22px;
  }
  .panel-action {
    min-height: 1.6em;
    font-size: 18px;
  }
  .panel-ending {
    font-size: 14px;
  }
  .panel-control-box {
    gap: 6px;
  }
  .control-btn {
    padding: 6px 10px;
    font-size: 13px;
  }
  .panel-jump-box {
    gap: 8px;
    font-size: 13px;
  }
  .panel-tool-box {
    gap: 8px;
  }
  .tool-btn {
    padding: 8px 12px;
    font-size: 14px;
  }
  .panel-trial-box {
    gap: 8px;
    padding: 10px 12px;
  }
  .trial-tip {
    font-size: 12px;
  }
  .trial-action-box {
    gap: 6px;
  }
}

@media (max-width: 980px) {
  .go-replay-player-container {
    grid-template-columns: 1fr;
    gap: 10px;
    margin-top: 8px;
  }
  .board-seat-list {
    padding-bottom: 6px;
  }
  .seat-name {
    font-size: 13px;
  }
  .seat-desc {
    font-size: 11px;
  }
  .seat-stone {
    width: 16px;
    height: 16px;
  }
  .replay-panel-box {
    gap: 8px;
    padding: 10px 12px;
    border: 1px solid #b59a655e;
  }
  .panel-title {
    font-size: 19px;
  }
  .panel-counter {
    font-size: 12px;
  }
  .panel-counter b {
    font-size: 19px;
  }
  .panel-action {
    min-height: 1.4em;
    font-size: 15px;
  }
  .panel-ending {
    font-size: 13px;
  }
  .panel-control-box {
    gap: 5px;
  }
  .control-btn {
    padding: 6px 8px;
    font-size: 13px;
  }
  .panel-jump-box {
    gap: 6px;
    font-size: 12px;
  }
  .panel-tool-box {
    gap: 6px;
  }
  .tool-btn {
    padding: 7px 10px;
    font-size: 13px;
  }
  .panel-trial-box {
    gap: 6px;
    padding: 8px 10px;
  }
  .trial-tip {
    font-size: 12px;
  }
  .trial-action-box {
    gap: 6px;
  }
}
</style>
