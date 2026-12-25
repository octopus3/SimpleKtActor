<template>
  <div class="go-replay-player-container">
    <div class="replay-board-box">
      <ul class="board-seat-list">
        <li v-for="seat in sortedSeats" :key="seat.playerId!" class="seat-item" :class="{ 'is-me': seat.playerId === myPlayerId }">
          <span class="seat-stone" :class="{ 'is-white': seat.color === WHITE }"></span>
          <span class="seat-name">{{ seat.nickname }}</span>
          <span class="seat-desc">
            {{ seat.color === WHITE ? '执白' : '执黑' }}{{ seat.playerId === myPlayerId ? ' · 我' : '' }}
            · 提 {{ seat.color === WHITE ? currentFrame.whiteCaptured : currentFrame.blackCaptured }} 子
          </span>
        </li>
      </ul>
      <GoBoard :board-size="boardSize" :cells="currentFrame.cells" :last-move="currentMove" :dead-stones="visibleDeadStones" />
    </div>

    <aside class="replay-panel-box">
      <h3 class="panel-title">{{ statusText }}</h3>
      <p class="panel-counter">第 <b>{{ step }}</b> 手 / 共 {{ totalSteps }} 手</p>
      <input
        v-model.number="step"
        class="panel-progress"
        type="range"
        min="0"
        :max="totalSteps"
        aria-label="回放进度"
        @input="pause"
      />
      <p class="panel-action" aria-live="polite">{{ actionText }}</p>
      <p v-if="finished" class="panel-ending">{{ endingText }}</p>
      <div class="panel-control-box">
        <button class="control-btn" :disabled="step === 0" @click="jumpTo(0)">开头</button>
        <button class="control-btn" :disabled="step === 0" @click="jumpTo(step - 1)">上一手</button>
        <button class="control-btn is-primary" @click="togglePlay">{{ finished ? '重播' : playing ? '暂停' : '播放' }}</button>
        <button class="control-btn" :disabled="finished" @click="jumpTo(step + 1)">下一手</button>
        <button class="control-btn" :disabled="finished" @click="jumpTo(totalSteps)">终局</button>
      </div>
    </aside>
  </div>
</template>

<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { proto } from '../../proto/game_proto'
import type { ProtoView } from '../../net/protoView'
import { useGameStore } from '../../stores/gameStore'
import { buildGoReplayFrames, goMoveLabel } from '../../utils/goReplayBoard'
import GoBoard from './GoBoard.vue'

const props = defineProps<{
  replay: ProtoView<proto.IGoReplayPlayResp>
  summary: ProtoView<proto.IGoReplaySummary>
}>()

const PLAY_INTERVAL_MILLIS = 1000
const BLACK = proto.GoPieceColor.GoBlack
const WHITE = proto.GoPieceColor.GoWhite

const gameStore = useGameStore()
const myPlayerId = computed(() => gameStore.myPlayerId)

const step = ref(0)
const playing = ref(false)
let playTimer: number | undefined

const boardSize = computed(() => props.replay.boardSize || props.summary.boardSize || 19)
const moves = computed(() => props.replay.moves || [])
const totalSteps = computed(() => moves.value.length)
// 所有局面一次性推演好，前进、后退和拖动进度都直接取帧
const frames = computed(() => buildGoReplayFrames(boardSize.value, moves.value))
const currentFrame = computed(() => frames.value[Math.min(step.value, frames.value.length - 1)])
const currentMove = computed(() => (step.value > 0 ? moves.value[step.value - 1] : null))
const finished = computed(() => step.value >= totalSteps.value)
const sortedSeats = computed(() => [...(props.summary.players || [])].sort((a, b) => (a.color ?? 0) - (b.color ?? 0)))

const visibleDeadStones = computed(() =>
  finished.value && props.summary.reason === proto.GoFinishReason.GoFinishCount ? props.replay.deadStones || [] : null,
)

const sideName = (color?: number | null) => (color === WHITE ? '白方' : '黑方')

const statusText = computed(() => {
  if (finished.value) return '已至终局'
  return playing.value ? '正在播放' : '已暂停'
})

const actionText = computed(() => {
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
  }, PLAY_INTERVAL_MILLIS)
}

function pause() {
  playing.value = false
  stopTimer()
}

function jumpTo(targetStep: number) {
  pause()
  step.value = Math.max(0, Math.min(targetStep, totalSteps.value))
}

function togglePlay() {
  if (finished.value) {
    step.value = 0
    playing.value = true
  } else {
    playing.value = !playing.value
  }
  scheduleNext()
}

// 打开新棋谱时从空盘开始自动播放
watch(
  () => props.replay,
  () => {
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
.control-btn:focus-visible {
  outline: 2px solid #ffd387;
  outline-offset: 3px;
}

@media (min-width: 980px) {
  .go-replay-player-container {
    grid-template-columns: minmax(0, 1.8fr) minmax(200px, 1fr);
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
    font-size: 26px;
  }
  .panel-counter {
    font-size: 13px;
  }
  .panel-counter b {
    font-size: 24px;
  }
  .panel-action {
    min-height: 1.6em;
    font-size: 20px;
  }
  .panel-ending {
    font-size: 14px;
  }
  .panel-control-box {
    gap: 8px;
  }
  .control-btn {
    padding: 7px 12px;
    font-size: 14px;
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
    gap: 6px;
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
    font-size: 20px;
  }
  .panel-action {
    min-height: 1.4em;
    font-size: 16px;
  }
  .panel-ending {
    font-size: 13px;
  }
  .panel-control-box {
    gap: 6px;
  }
  .control-btn {
    flex: 1;
    padding: 6px 4px;
    font-size: 13px;
  }
}
</style>
