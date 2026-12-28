<template>
  <div class="pinball-view-container">
    <header class="pinball-view-header">
      <h2 class="header-title">弹球 Roguelike · 白盒 Demo</h2>
      <div class="header-actions">
        <button class="btn" :disabled="pinball.pending" @click="refresh">刷新存档</button>
        <button class="btn" @click="closeView">返回大厅</button>
      </div>
    </header>

    <div v-if="pinball.error" class="pinball-view-error">{{ pinball.error }}</div>

    <div class="pinball-view-content">
      <section class="content-field">
        <div class="field-stats">
          <span>回合 {{ run ? `${run.round} / ${run.totalRounds}` : '-' }}</span>
          <span>得分 {{ hud.score }} / {{ run?.targetScore ?? '-' }}</span>
          <span>连击 {{ hud.combo }}（×{{ pinballComboMultiplier(hud.combo) }}）</span>
          <span>{{ hud.score >= (run?.targetScore ?? Infinity) && playing ? "已达标，可继续得分" : "不限时" }}</span>
        </div>
        <div v-if="playing || canDeploy" class="field-ball-box">
          <div class="ball-title">
            {{ playing && hud.inventoryCount > 0 && !hud.selectedBall ? '该类型已用完，请选择下一种弹球' : '选择要发射的弹球' }}
          </div>
          <div class="ball-list">
            <button
              v-for="group in ballGroups"
              :key="group.key"
              type="button"
              class="btn sm list-item"
              :class="{ 'is-selected': activeBallKey === group.key }"
              :aria-pressed="activeBallKey === group.key"
              :disabled="group.count === 0 || roundExhausted"
              :title="ballDescription(group.ball)"
              @click="selectBall(group.key)"
            >
              <span class="item-icon" :style="{ background: ballColor(group.ball) }"></span>
              {{ pinballBallLabel(group.ball) }} ×{{ group.count }}
            </button>
          </div>
          <div v-if="activeBallGroup" class="ball-desc">{{ ballDescription(activeBallGroup.ball) }}</div>
        </div>
        <canvas
          ref="canvasRef"
          class="field-canvas"
          :width="PINBALL_CONFIG.width"
          :height="PINBALL_CONFIG.height"
          @pointermove="onPointerMove"
          @pointerdown="onPointerDown"
        ></canvas>
        <div class="field-desc">先选择弹球类型，再移动鼠标瞄准并点击场地发射；可连续发射多个弹球。每个球可被底部护盾救回 {{ PINBALL_CONFIG.rescueCount }} 次，分裂出的小球比原球少一次救援（最少为 0 次）。准备阶段点击虚线槽位可部署机关。</div>
      </section>

      <aside class="content-panel">
        <div v-if="!profile" class="panel-section">
          <div class="section-desc">{{ pinball.pending ? '正在读取服务器存档...' : '尚未读取到服务器存档' }}</div>
          <button class="btn primary" :disabled="pinball.pending" @click="refresh">重新读取</button>
        </div>

        <template v-else>
          <div class="panel-section">
            <h3 class="section-title">我的记录</h3>
            <div class="section-stats">
              <span>最高分 {{ profile.highestScore }}</span>
              <span>已结束 {{ profile.totalGames }} 局</span>
              <span>通关 {{ profile.winGames }} 局</span>
            </div>
          </div>

          <div v-if="!run" class="panel-section">
            <h3 class="section-title">{{ showResult && latestRecord ? '本局结束' : '开始游戏' }}</h3>
            <div v-if="showResult && latestRecord" class="section-result">
              <strong>{{ endReasonText(latestRecord.reason) }}</strong>
              <span>累计 {{ latestRecord.score }} 分，获得 {{ latestRecord.rewardBeans }} 欢乐豆</span>
            </div>
            <div class="section-desc">
              共 3 回合，每回合达到目标分数后可选择一项强化。每通过一回合累计 {{ profile.beansPerRound }} 欢乐豆，
              通关额外 {{ profile.winBonusBeans }} 欢乐豆，对局结束时发放，每日上限 {{ profile.dailyBeanLimit }}。
            </div>
            <button class="btn primary" :disabled="pinball.pending" @click="startRun">开始新对局</button>
          </div>

          <template v-else>
            <div class="panel-section">
              <h3 class="section-title">第 {{ run.round }} 回合</h3>
              <div class="section-desc">本局累计 {{ run.totalScore }} 分</div>

              <template v-if="pinball.unsettledRound">
                <div class="section-desc">正在等待服务器确认本回合得分（{{ pinball.unsettledRound.score }}）...</div>
                <button class="btn primary" :disabled="pinball.pending" @click="pinball.retrySettle()">重新提交结算</button>
              </template>

              <template v-else-if="run.phase === proto.PinballPhase.PinballPhaseReward">
                <div class="section-desc">回合通过，请选择一项强化：</div>
                <button
                  v-for="reward in run.rewardChoices"
                  :key="reward"
                  class="btn section-choice-btn"
                  :disabled="pinball.pending"
                  @click="pinball.chooseReward(reward)"
                >
                  {{ rewardText[reward] ?? '未知奖励' }}
                </button>
              </template>

              <template v-else-if="playing">
                <div class="section-desc">
                  当前选择：{{ hud.selectedBall ? pinballBallLabel(hud.selectedBall) : '-' }} · 待发射 {{ hud.inventoryCount }} · 场上 {{ hud.activeCount }} · 触发 {{ hud.triggerCount }} 次
                </div>
                <div class="section-actions">
                  <button class="btn primary" :disabled="!hud.selectedBall || roundExhausted" @click="launch">
                    {{ hud.selectedBall ? `发射：${pinballBallLabel(hud.selectedBall)}` : '发射' }}
                  </button>
                  <button
                    class="btn"
                    :disabled="hud.activeCount === 0 || hud.shakeCount <= 0 || hud.shakeCooldown > 0"
                    @click="shake"
                  >
                    摇晃（{{ hud.shakeCount }}）{{ hud.shakeCooldown > 0 ? ` ${Math.ceil(hud.shakeCooldown)}秒` : '' }}
                  </button>
                  <button
                    v-if="targetReached"
                    class="btn primary"
                    :disabled="pinball.pending"
                    @click="endRound"
                  >
                    {{ run.round >= run.totalRounds ? '完成挑战' : '进入下一回合' }}
                  </button>
                </div>
                <div v-if="targetReached" class="section-desc">
                  {{ roundExhausted ? '本回合弹球已用完，请确认进入下一步。' : '已达到目标分数，可以继续得分，也可以现在结束本回合。' }}
                </div>
              </template>

              <template v-else>
                <div class="section-ball-list">
                  <span v-for="(ball, index) in run.balls" :key="index" class="ball-item">{{ pinballBallLabel(ball) }}</span>
                </div>
                <button class="btn primary" :disabled="pinball.pending" @click="beginRound">开始回合</button>
              </template>
            </div>

            <div v-if="canDeploy" class="panel-section">
              <h3 class="section-title">部署机关</h3>
              <div class="section-desc">先选择机关，再点击场地上的虚线槽位。</div>
              <div class="section-actions">
                <button
                  v-for="obstacle in ownedObstacles"
                  :key="obstacle"
                  class="btn"
                  :class="{ 'is-selected': selectedObstacle === obstacle }"
                  @click="selectedObstacle = obstacle"
                >
                  {{ obstacleName(obstacle) }}（剩余 {{ remainingObstacleCount(obstacle) }}）
                </button>
                <button class="btn" :class="{ 'is-selected': selectedObstacle === 0 }" @click="selectedObstacle = 0">
                  移除机关
                </button>
              </div>
              <div v-for="(_, index) in availableSlots" :key="index" class="section-slot">
                <span>槽位 {{ index + 1 }}：{{ slotText(index) }}</span>
                <button class="btn sm" :disabled="pinball.pending" @click="applySlot(index)">应用到此槽位</button>
              </div>
              <div class="section-desc">新增部署位置时，会同时获得并放置所选机关。</div>
              <div class="section-actions">
                <button
                  v-for="obstacle in addableObstacles"
                  :key="obstacle"
                  class="btn sm"
                  :class="{ 'is-selected': newSlotObstacle === obstacle }"
                  :disabled="run.slotCount >= run.maxSlotCount"
                  @click="newSlotObstacle = obstacle"
                >
                  {{ obstacleName(obstacle) }}
                </button>
              </div>
              <button
                class="btn primary"
                :disabled="pinball.pending || run.slotCount >= run.maxSlotCount"
                @click="addDeploymentSlot"
              >
                {{ run.slotCount >= run.maxSlotCount ? '部署位置已达上限' : `新增部署位置（${run.slotCount} / ${run.maxSlotCount}）` }}
              </button>
            </div>

            <div class="panel-section">
              <button class="btn danger" :disabled="pinball.pending || !!pinball.unsettledRound" @click="abandonRun">
                放弃本局
              </button>
            </div>
          </template>

          <div class="panel-section">
            <h3 class="section-title">机关说明</h3>
            <div class="section-legend">
              <span v-for="(info, kind) in PINBALL_OBSTACLE_INFO" :key="kind" class="legend-item">
                <b class="legend-mark">{{ info.label }}</b>{{ info.desc }}
              </span>
            </div>
          </div>

          <div v-if="profile.records.length" class="panel-section">
            <h3 class="section-title">最近对局</h3>
            <div v-for="record in profile.records" :key="record.runId" class="section-desc">
              {{ endReasonText(record.reason) }} · 第 {{ record.round }} 回合 · {{ record.score }} 分 · +{{ record.rewardBeans }} 豆
            </div>
          </div>
        </template>
      </aside>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { proto } from '../../proto/game_proto'
import { useGameStore } from '../../stores/gameStore'
import { usePinballStore } from '../../stores/pinballStore'
import { PinballWorld, buildPinballObstacles } from '../../pinball/PinballWorld'
import { renderPinball } from '../../pinball/pinballRenderer'
import {
  PINBALL_CONFIG,
  PINBALL_DEPLOYABLE,
  PINBALL_OBSTACLE_INFO,
  PINBALL_SLOTS,
  pinballBallKey,
  pinballBallLabel,
  pinballComboMultiplier,
  type PinballModifiers,
} from '../../pinball/pinballConfig'

const emit = defineEmits<{ close: [] }>()
const gameStore = useGameStore()
const pinball = usePinballStore()
const { profile } = storeToRefs(pinball)
const run = computed(() => profile.value?.run ?? null)
const latestRecord = computed(() => profile.value?.records[0] ?? null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const playing = ref(false)
const showResult = ref(false)
const selectedObstacle = ref(1)
const newSlotObstacle = ref(1)
const addableObstacles = [1, 2, 3]
const hud = reactive({
  score: 0,
  combo: 0,
  exhausted: false,
  inventoryCount: 0,
  activeCount: 0,
  triggerCount: 0,
  shakeCount: 0,
  shakeCooldown: 0,
  selectedBall: null as PinballModifiers | null,
  ballCounts: {} as Record<string, number>,
})

// 物理世界不放入响应式数据，避免逐帧追踪
let world: PinballWorld | null = null
let animationId = 0
let previousTime = 0
let hudElapsed = 0

const rewardText: Record<number, string> = {
  [proto.PinballRewardType.PinballRewardExtraBalls]: '增加 2 个普通球',
  [proto.PinballRewardType.PinballRewardSplit]: '增加 1 个分裂球',
  [proto.PinballRewardType.PinballRewardGiant]: '增加 1 个巨型球',
  [proto.PinballRewardType.PinballRewardRainbow]: '增加 1 个彩球（得分 ×2）',
  [proto.PinballRewardType.PinballRewardMultiplier]: '获得倍率机关',
  [proto.PinballRewardType.PinballRewardSplitter]: '获得分裂机关',
}

const canDeploy = computed(() =>
  !!run.value &&
  run.value.phase === proto.PinballPhase.PinballPhaseReady &&
  !playing.value &&
  !pinball.unsettledRound,
)
const availableSlots = computed(() => PINBALL_SLOTS.slice(0, run.value?.slotCount ?? 2))
const targetReached = computed(() => !!run.value && playing.value && hud.score >= run.value.targetScore)
const roundExhausted = computed(() => playing.value && hud.exhausted)
const preferredBallKey = ref('')
const activeBallKey = computed(() => {
  if (playing.value) {
    return hud.selectedBall ? pinballBallKey(hud.selectedBall) : ''
  }
  const balls = run.value?.balls ?? []
  if (balls.some((ball) => pinballBallKey(ball) === preferredBallKey.value)) {
    return preferredBallKey.value
  }
  return balls.length ? pinballBallKey(balls[0]) : ''
})
const ballGroups = computed(() => {
  const key2GroupMap = new Map<string, { key: string; ball: PinballModifiers; count: number }>()
  for (const ball of run.value?.balls ?? []) {
    const key = pinballBallKey(ball)
    const group = key2GroupMap.get(key)
    if (group) {
      if (!playing.value) {
        group.count++
      }
    } else {
      key2GroupMap.set(key, {
        key,
        ball,
        count: playing.value ? (hud.ballCounts[key] ?? 0) : 1,
      })
    }
  }
  return [...key2GroupMap.values()]
})
const activeBallGroup = computed(() => ballGroups.value.find((group) => group.key === activeBallKey.value))

function ballDescription(ball: PinballModifiers): string {
  const descriptions: string[] = []
  if (ball.split) {
    descriptions.push('碰到得分碰撞体时分裂')
  }
  if (ball.giant) {
    descriptions.push('体积更大、质量更高')
  }
  if (ball.rainbow) {
    descriptions.push('初始得分 ×2')
  }
  return descriptions.length ? descriptions.join('，') : '普通弹球，碰撞机关获得分数'
}

function ballColor(ball: PinballModifiers): string {
  if (ball.rainbow) {
    return 'linear-gradient(135deg, #f472b6, #fde047, #4ade80, #60a5fa)'
  }
  if (ball.giant) {
    return '#fdba74'
  }
  if (ball.split) {
    return '#86efac'
  }
  return '#bae6fd'
}

function selectBall(key: string): void {
  if (playing.value && world) {
    if (world.selectBall(key)) {
      preferredBallKey.value = key
      syncHud()
    }
  } else if (canDeploy.value) {
    preferredBallKey.value = key
  }
}

const ownedObstacles = computed(() => [...new Set(run.value?.obstacles ?? [])])
const previewObstacles = computed(() => buildPinballObstacles(run.value?.placements ?? []))

function obstacleName(obstacle: number): string {
  const names: Record<number, string> = { 1: '得分碰撞体', 2: '倍率机关', 3: '分裂机关' }
  return names[obstacle] ?? '未知机关'
}

function remainingObstacleCount(obstacle: number): number {
  if (!run.value) {
    return 0
  }
  const owned = run.value.obstacles.filter((item) => item === obstacle).length
  const placed = run.value.placements.filter((placement) => placement.obstacle === obstacle).length
  return owned - placed
}

function slotText(slot: number): string {
  const placement = run.value?.placements.find((item) => item.slot === slot)
  return placement ? obstacleName(placement.obstacle) : '空'
}

function endReasonText(reason: number): string {
  switch (reason) {
    case proto.PinballEndReason.PinballEndWin:
      return '通关'
    case proto.PinballEndReason.PinballEndLose:
      return '未达标'
    case proto.PinballEndReason.PinballEndAbandon:
      return '已放弃'
    default:
      return '已结束'
  }
}

function syncHud(): void {
  if (!world) {
    hud.score = 0
    hud.combo = 0
    hud.exhausted = false
    hud.inventoryCount = 0
    hud.activeCount = 0
    hud.triggerCount = 0
    hud.shakeCount = 0
    hud.shakeCooldown = 0
    hud.selectedBall = null
    hud.ballCounts = {}
    return
  }
  hud.score = world.score
  hud.combo = world.combo
  hud.exhausted = world.finished
  hud.inventoryCount = world.inventory.length
  hud.activeCount = world.balls.length
  hud.triggerCount = world.triggerCount
  hud.shakeCount = world.shakeCount
  hud.shakeCooldown = world.shakeCooldown
  const currentWorld = world
  hud.selectedBall = currentWorld.inventory.find((ball) => pinballBallKey(ball) === currentWorld.selectedBallKey) ?? null
  const key2CountMap: Record<string, number> = {}
  for (const ball of currentWorld.inventory) {
    const key = pinballBallKey(ball)
    key2CountMap[key] = (key2CountMap[key] ?? 0) + 1
  }
  hud.ballCounts = key2CountMap
}

function clearWorld(): void {
  world = null
  playing.value = false
  syncHud()
}

function startRun(): void {
  if (pinball.startRun()) {
    showResult.value = false
  }
}

function beginRound(): void {
  const currentRun = run.value
  if (!currentRun || !canDeploy.value || pinball.pending) {
    return
  }
  const initialBallKey = activeBallKey.value
  world = new PinballWorld(
    currentRun.balls,
    currentRun.placements,
    currentRun.seed + currentRun.round,
  )
  world.selectBall(initialBallKey)
  playing.value = true
  previousTime = performance.now()
  syncHud()
}

function submitRound(): void {
  if (!world || !playing.value) {
    return
  }
  const score = world.score
  clearWorld()
  pinball.settleRound(score)
}

function endRound(): void {
  if (world && run.value && !pinball.pending && world.score >= run.value.targetScore) {
    world.finish()
    submitRound()
  }
}

function addDeploymentSlot(): void {
  if (!canDeploy.value || !run.value || pinball.pending || run.value.slotCount >= run.value.maxSlotCount) {
    return
  }
  // 后续对接广告：观看广告完成后，再请求服务端新增部署位置
  pinball.addSlot(newSlotObstacle.value)
}

function launch(): void {
  if (world && !world.finished && world.inventory.length > 0 && !world.selectedBallKey) {
    gameStore.showToast('请先选择要发射的弹球类型', true)
    return
  }
  world?.launch()
  syncHud()
}

function shake(): void {
  world?.shake()
  syncHud()
}

function applySlot(slot: number): void {
  const currentRun = run.value
  if (!currentRun || !canDeploy.value || pinball.pending || slot < 0 || slot >= currentRun.slotCount) {
    return
  }
  const placements = currentRun.placements.filter((placement) => placement.slot !== slot).map((placement) => ({ ...placement }))
  const obstacle = selectedObstacle.value
  if (obstacle !== 0) {
    if (!PINBALL_DEPLOYABLE[obstacle]) {
      return
    }
    const owned = currentRun.obstacles.filter((item) => item === obstacle).length
    const used = placements.filter((placement) => placement.obstacle === obstacle).length
    if (used >= owned) {
      gameStore.showToast('没有可用的该类型机关，请先移除其他槽位中的机关', true)
      return
    }
    placements.push({ slot, obstacle })
  }
  pinball.deploy(placements)
}

function canvasPoint(event: PointerEvent): { x: number; y: number } | null {
  const canvas = canvasRef.value
  if (!canvas) {
    return null
  }
  const rect = canvas.getBoundingClientRect()
  return {
    x: ((event.clientX - rect.left) / rect.width) * PINBALL_CONFIG.width,
    y: ((event.clientY - rect.top) / rect.height) * PINBALL_CONFIG.height,
  }
}

function onPointerMove(event: PointerEvent): void {
  const point = canvasPoint(event)
  if (point && world) {
    world.aimAt(point.x, point.y)
  }
}

function onPointerDown(event: PointerEvent): void {
  if (event.button !== 0) {
    return
  }
  const point = canvasPoint(event)
  if (!point) {
    return
  }
  if (playing.value && world) {
    world.aimAt(point.x, point.y)
    launch()
    return
  }
  if (canDeploy.value) {
    const slot = availableSlots.value.findIndex((candidate) => Math.hypot(candidate.x - point.x, candidate.y - point.y) <= 32)
    if (slot >= 0) {
      applySlot(slot)
    }
  }
}

function refresh(): void {
  if (playing.value && !window.confirm('刷新存档会中断当前回合，之后需要重新开始本回合，确定吗？')) {
    return
  }
  if (pinball.loadInfo()) {
    clearWorld()
  }
}

function abandonRun(): void {
  if (window.confirm('确定放弃本局吗？已通过回合累计的欢乐豆仍会发放。')) {
    if (pinball.abandon()) {
      clearWorld()
    }
  }
}

function closeView(): void {
  if (playing.value && !window.confirm('返回大厅会中断当前回合，下次从本回合重新开始，确定吗？')) {
    return
  }
  emit('close')
}

function frame(now: number): void {
  const delta = previousTime ? (now - previousTime) / 1000 : 0
  previousTime = now
  if (world && playing.value) {
    world.update(delta)
    // 已达标时保留结果，等待玩家主动进入下一回合；未达标且弹球用尽则结算失败
    if (world.finished && run.value && world.score < run.value.targetScore) {
      submitRound()
    }
  }
  hudElapsed += delta
  if (hudElapsed >= 0.1) {
    hudElapsed = 0
    syncHud()
  }
  const context = canvasRef.value?.getContext('2d')
  if (context) {
    renderPinball(context, world?.obstacles ?? previewObstacles.value, world, canDeploy.value, availableSlots.value.length)
  }
  animationId = requestAnimationFrame(frame)
}

watch(
  () => (run.value ? `${run.value.runId}:${run.value.version}` : ''),
  (next, previous) => {
    if (next !== previous) {
      if (previous && !next && profile.value) {
        showResult.value = true
      }
      if (world) {
        clearWorld()
      } else {
        syncHud()
      }
    }
  },
)

onMounted(() => {
  if (!pinball.pending) {
    pinball.loadInfo()
  }
  animationId = requestAnimationFrame(frame)
})

onBeforeUnmount(() => {
  cancelAnimationFrame(animationId)
  world = null
})
</script>

<style scoped>
@media (min-width: 980px) {
  .pinball-view-container {
    position: fixed;
    inset: 0;
    z-index: 800;
    overflow-y: auto;
    padding: 20px;
    background: #0f172a;
  }
  .pinball-view-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    max-width: 1000px;
    margin: 0 auto 16px;
  }
  .header-title {
    margin: 0;
    font-size: 22px;
  }
  .header-actions {
    display: flex;
    gap: 8px;
  }
  .pinball-view-error {
    max-width: 1000px;
    margin: 0 auto 12px;
    color: #fca5a5;
  }
  .pinball-view-content {
    display: flex;
    justify-content: center;
    align-items: flex-start;
    gap: 20px;
    max-width: 1000px;
    margin: 0 auto;
  }
  .content-field {
    width: 480px;
    flex-shrink: 0;
  }
  .field-stats {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 8px;
    font-size: 14px;
  }
  .field-ball-box {
    margin-bottom: 8px;
    padding: 8px 10px;
    background: #1e293b;
    border: 1px solid #475569;
    border-radius: 8px;
  }
  .ball-title {
    margin-bottom: 6px;
    color: #e2e8f0;
    font-size: 13px;
  }
  .ball-list {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .list-item {
    display: inline-flex;
    align-items: center;
    gap: 5px;

    &.is-selected {
      background: #2563eb;
      outline: 1px solid #93c5fd;
    }
  }
  .item-icon {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 50%;
  }
  .ball-desc {
    margin-top: 6px;
    color: #cbd5e1;
    font-size: 12px;
  }
  .field-canvas {
    display: block;
    width: 100%;
    height: auto;
    cursor: crosshair;
    touch-action: none;
  }
  .field-desc {
    margin-top: 8px;
    color: #94a3b8;
    font-size: 12px;
  }
  .content-panel {
    display: flex;
    flex-direction: column;
    gap: 12px;
    width: 400px;
  }
  .panel-section {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px;
    background: #1e293b;
    border: 1px solid #475569;
    border-radius: 10px;
  }
  .section-title {
    margin: 0;
    font-size: 16px;
  }
  .section-stats,
  .section-actions,
  .section-ball-list {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    font-size: 13px;
  }
  .section-actions .is-selected {
    background: #2563eb;
    outline: 1px solid #93c5fd;
  }
  .section-desc {
    color: #cbd5e1;
    font-size: 13px;
    line-height: 1.5;
  }
  .section-result {
    display: flex;
    flex-direction: column;
    gap: 4px;
    color: #f8fafc;
  }
  .section-choice-btn {
    text-align: left;
  }
  .ball-item {
    padding: 3px 8px;
    border: 1px solid #64748b;
    border-radius: 6px;
  }
  .section-slot {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 13px;
  }
  .section-legend {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
    font-size: 12px;
    color: #cbd5e1;
  }
  .legend-item {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .legend-mark {
    display: inline-grid;
    place-items: center;
    width: 22px;
    height: 22px;
    flex-shrink: 0;
    border: 1px solid #94a3b8;
    border-radius: 4px;
  }
}

@media (max-width: 980px) {
  .pinball-view-container {
    position: fixed;
    inset: 0;
    z-index: 800;
    overflow-y: auto;
    padding: 10px;
    background: #0f172a;
  }
  .pinball-view-header {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 7px;
    margin-bottom: 10px;
  }
  .header-title {
    margin: 0;
    font-size: 19px;
  }
  .header-actions {
    display: flex;
    gap: 6px;
  }
  .pinball-view-error {
    margin-bottom: 7px;
    color: #fca5a5;
    font-size: 14px;
  }
  .pinball-view-content {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
  }
  .content-field {
    width: 100%;
    max-width: 480px;
  }
  .field-stats {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 5px;
    margin-bottom: 6px;
    font-size: 13px;
  }
  .field-ball-box {
    margin-bottom: 8px;
    padding: 8px 10px;
    background: #1e293b;
    border: 1px solid #475569;
    border-radius: 8px;
  }
  .ball-title {
    margin-bottom: 6px;
    color: #e2e8f0;
    font-size: 13px;
  }
  .ball-list {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .list-item {
    display: inline-flex;
    align-items: center;
    gap: 5px;

    &.is-selected {
      background: #2563eb;
      outline: 1px solid #93c5fd;
    }
  }
  .item-icon {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 50%;
  }
  .ball-desc {
    margin-top: 6px;
    color: #cbd5e1;
    font-size: 12px;
  }
  .field-canvas {
    display: block;
    width: 100%;
    height: auto;
    cursor: crosshair;
    touch-action: none;
  }
  .field-desc {
    margin-top: 6px;
    color: #94a3b8;
    font-size: 12px;
  }
  .content-panel {
    display: flex;
    flex-direction: column;
    gap: 7px;
    width: 100%;
    max-width: 480px;
  }
  .panel-section {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px;
    background: #1e293b;
    border: 1px solid #475569;
    border-radius: 10px;
  }
  .section-title {
    margin: 0;
    font-size: 17px;
  }
  .section-stats,
  .section-actions,
  .section-ball-list {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    font-size: 13px;
  }
  .section-actions .is-selected {
    background: #2563eb;
    outline: 1px solid #93c5fd;
  }
  .section-desc {
    color: #cbd5e1;
    font-size: 13px;
    line-height: 1.5;
  }
  .section-result {
    display: flex;
    flex-direction: column;
    gap: 4px;
    color: #f8fafc;
  }
  .section-choice-btn {
    text-align: left;
  }
  .ball-item {
    padding: 2px 6px;
    border: 1px solid #64748b;
    border-radius: 6px;
  }
  .section-slot {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 13px;
  }
  .section-legend {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 5px;
    font-size: 12px;
    color: #cbd5e1;
  }
  .legend-item {
    display: flex;
    align-items: center;
    gap: 5px;
  }
  .legend-mark {
    display: inline-grid;
    place-items: center;
    width: 19px;
    height: 19px;
    flex-shrink: 0;
    border: 1px solid #94a3b8;
    border-radius: 4px;
  }
}
</style>
