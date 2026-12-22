<template>
  <svg
    ref="svgRef"
    class="go-board-container"
    :class="{ 'is-interactive': interactive }"
    :viewBox="`0 0 ${svgSize} ${svgSize}`"
    role="img"
    aria-label="围棋棋盘"
    @mousemove="onPointerMove"
    @mouseleave="hoverIndex = -1"
    @click="onBoardClick"
  >
    <defs>
      <linearGradient id="go-wood" x2="1" y2=".8" gradientUnits="objectBoundingBox">
        <stop stop-color="#e9c88c" />
        <stop offset=".5" stop-color="#d6a865" />
        <stop offset="1" stop-color="#e2bd83" />
      </linearGradient>
      <radialGradient id="go-black-stone" cx=".34" cy=".25" r=".75">
        <stop stop-color="#686d6b" />
        <stop offset=".5" stop-color="#202625" />
        <stop offset="1" stop-color="#060909" />
      </radialGradient>
      <radialGradient id="go-white-stone" cx=".33" cy=".22" r=".8">
        <stop stop-color="#fffef8" />
        <stop offset=".6" stop-color="#ece7d8" />
        <stop offset="1" stop-color="#a5a496" />
      </radialGradient>
    </defs>

    <rect class="board-frame" x="0" y="0" :width="svgSize" :height="svgSize" rx="10" />

    <!-- 网格线 -->
    <g class="board-grid">
      <line v-for="i in boardSize" :key="`h-${i}`" :x1="padding" :y1="toPos(i - 1)" :x2="toPos(boardSize - 1)" :y2="toPos(i - 1)" />
      <line v-for="i in boardSize" :key="`v-${i}`" :x1="toPos(i - 1)" :y1="padding" :x2="toPos(i - 1)" :y2="toPos(boardSize - 1)" />
    </g>

    <!-- 星位 -->
    <g class="board-star">
      <circle v-for="[sx, sy] in starPoints" :key="`${sx}-${sy}`" :cx="toPos(sx)" :cy="toPos(sy)" r="3.6" />
    </g>

    <!-- 坐标：横向字母（跳过 I），纵向数字自下而上 -->
    <g class="board-coord">
      <text v-for="i in boardSize" :key="`cx-${i}`" :x="toPos(i - 1)" :y="padding - 16">{{ columnLabels[i - 1] }}</text>
      <text v-for="i in boardSize" :key="`cy-${i}`" :x="padding - 18" :y="toPos(i - 1) + 4">{{ boardSize - i + 1 }}</text>
    </g>

    <!-- 棋子 -->
    <g>
      <template v-for="(cell, index) in cells" :key="index">
        <circle
          v-if="cell !== 0"
          class="board-stone"
          :class="[cell === 1 ? 'is-black' : 'is-white', { 'is-dead': deadStoneSet.has(index) }]"
          :cx="toPos(index % boardSize)"
          :cy="toPos(Math.floor(index / boardSize))"
          :r="cellSize * 0.46"
        />
      </template>
    </g>

    <!-- 地盘归属标记（空点与死子位置显示归属方小方块） -->
    <g v-if="territory">
      <template v-for="(owner, index) in territory" :key="`t-${index}`">
        <rect
          v-if="owner !== 0 && (!cells[index] || deadStoneSet.has(index))"
          class="board-territory"
          :class="owner > 0 ? 'is-black' : 'is-white'"
          :x="toPos(index % boardSize) - cellSize * 0.16"
          :y="toPos(Math.floor(index / boardSize)) - cellSize * 0.16"
          :width="cellSize * 0.32"
          :height="cellSize * 0.32"
        />
      </template>
    </g>

    <!-- 死子叉号 -->
    <g class="board-dead">
      <template v-for="index in deadStoneSet" :key="`d-${index}`">
        <path
          v-if="!territory"
          :class="cells[index] === 1 ? 'is-on-black' : 'is-on-white'"
          :d="crossPath(index)"
        />
      </template>
    </g>

    <!-- 悬停预览 -->
    <circle
      v-if="interactive && hoverIndex >= 0 && !cells[hoverIndex]"
      class="board-preview"
      :class="previewColor === 1 ? 'is-black' : 'is-white'"
      :cx="toPos(hoverIndex % boardSize)"
      :cy="toPos(Math.floor(hoverIndex / boardSize))"
      :r="cellSize * 0.44"
    />

    <!-- 最后一手标记（虚着时坐标为 -1 不显示） -->
    <circle
      v-if="lastMove && !lastMove.isPass && (lastMove.x ?? -1) >= 0"
      class="board-last"
      :class="cells[(lastMove.y ?? 0) * boardSize + (lastMove.x ?? 0)] === 1 ? 'is-on-black' : 'is-on-white'"
      :cx="toPos(lastMove.x ?? 0)"
      :cy="toPos(lastMove.y ?? 0)"
      :r="cellSize * 0.18"
    />
  </svg>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'

const props = defineProps<{
  boardSize: number
  cells: number[]
  lastMove?: { x?: number | null; y?: number | null; isPass?: boolean | null } | null
  interactive?: boolean
  previewColor?: number | null
  // 需要标记的死子索引（数子确认、终局展示与形势判断）
  deadStones?: number[] | null
  // 每个点的归属（1 黑、-1 白、0 未定），传入时显示地盘方块
  territory?: number[] | null
}>()
const emit = defineEmits<{ move: [x: number, y: number] }>()

const cellSize = 32
const padding = 40
const svgRef = ref<SVGSVGElement | null>(null)
const hoverIndex = ref(-1)

const deadStoneSet = computed(() => new Set(props.deadStones ?? []))

function crossPath(index: number): string {
  const centerX = toPos(index % props.boardSize)
  const centerY = toPos(Math.floor(index / props.boardSize))
  const arm = cellSize * 0.2
  return `M${centerX - arm} ${centerY - arm}L${centerX + arm} ${centerY + arm}M${centerX + arm} ${centerY - arm}L${centerX - arm} ${centerY + arm}`
}

const svgSize = computed(() => padding * 2 + (props.boardSize - 1) * cellSize)

// 围棋坐标惯例：横向字母跳过 I
const columnLabels = computed(() => 'ABCDEFGHJKLMNOPQRST'.slice(0, props.boardSize).split(''))

// 9 路 5 星，13 路 5 星，19 路 9 星
const starPoints = computed<[number, number][]>(() => {
  const size = props.boardSize
  if (size === 19) {
    const lines = [3, 9, 15]
    return lines.flatMap((sx) => lines.map((sy): [number, number] => [sx, sy]))
  }
  const edge = size >= 13 ? 3 : 2
  const far = size - 1 - edge
  const middle = Math.floor(size / 2)
  return [[edge, edge], [edge, far], [middle, middle], [far, edge], [far, far]]
})

function toPos(line: number): number {
  return padding + line * cellSize
}

// 将鼠标位置换算为最近的交叉点索引，超出棋盘半格之外返回 -1
function pointerToIndex(event: MouseEvent): number {
  const svg = svgRef.value
  const matrix = svg?.getScreenCTM()
  if (!svg || !matrix) {
    return -1
  }
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
  const x = Math.round((point.x - padding) / cellSize)
  const y = Math.round((point.y - padding) / cellSize)
  if (x < 0 || y < 0 || x >= props.boardSize || y >= props.boardSize) {
    return -1
  }
  return y * props.boardSize + x
}

function onPointerMove(event: MouseEvent) {
  if (props.interactive) {
    hoverIndex.value = pointerToIndex(event)
  }
}

function onBoardClick(event: MouseEvent) {
  if (!props.interactive) {
    return
  }
  const index = pointerToIndex(event)
  if (index >= 0 && !props.cells[index]) {
    emit('move', index % props.boardSize, Math.floor(index / props.boardSize))
  }
}
</script>

<style scoped>
.go-board-container {
  width: 100%;
  height: auto;
  display: block;
  user-select: none;
}
.go-board-container.is-interactive {
  cursor: pointer;
}
.board-frame {
  fill: url(#go-wood);
  stroke: #8b5a2b;
  stroke-width: 3;
}
.board-grid line {
  stroke: #4a2e18;
  stroke-width: 1;
}
.board-star circle {
  fill: #4a2e18;
}
.board-coord text {
  fill: #5c3a21;
  font-size: 12px;
  font-weight: 600;
  text-anchor: middle;
}
.board-stone {
  pointer-events: none;
}
.board-stone.is-black {
  fill: url(#go-black-stone);
  stroke: #1f2937;
  stroke-width: 1;
}
.board-stone.is-white {
  fill: url(#go-white-stone);
  stroke: #8d8b7e;
  stroke-width: 1;
}
.board-stone.is-dead {
  opacity: 0.4;
}
.board-territory {
  pointer-events: none;
}
.board-territory.is-black {
  fill: #111827;
}
.board-territory.is-white {
  fill: #f8fafc;
  stroke: #475569;
  stroke-width: 0.6;
}
.board-dead path {
  pointer-events: none;
  stroke-width: 2.4;
  stroke-linecap: round;
}
.board-dead .is-on-black {
  stroke: #f87171;
}
.board-dead .is-on-white {
  stroke: #dc2626;
}
.board-preview {
  pointer-events: none;
}
.board-preview.is-black {
  fill: rgba(15, 23, 42, 0.45);
}
.board-preview.is-white {
  fill: rgba(255, 255, 255, 0.65);
}
.board-last {
  pointer-events: none;
}
.board-last.is-on-black {
  fill: #f8fafc;
}
.board-last.is-on-white {
  fill: #dc2626;
}
</style>
