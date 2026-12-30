<template>
  <div class="stellar-view-container">
    <header class="stellar-view-header">
      <h2 class="header-title">恒星 STELLAR</h2>
      <div class="header-actions">
        <button class="header-restart-btn" type="button" @click="restart">重新开始</button>
        <button class="header-close-btn" type="button" @click="emit('close')">返回大厅</button>
      </div>
    </header>

    <div class="stellar-view-content">
      <div class="content-stage">
        <canvas
          ref="canvasRef"
          class="stage-canvas"
          @pointermove="onPointerMove"
          @pointerdown="onPointerDown"
          @pointerup="onPointerUp"
          @pointerleave="onPointerUp"
          @contextmenu.prevent
        ></canvas>
        <div class="stage-overlay">
          <div class="overlay-top">
            <div class="top-stats">
              <span class="stats-item">质量 {{ hud.mass }}</span>
              <span class="stats-item">能量 {{ hud.energy }}%</span>
              <span class="stats-item">行星 {{ hud.planetCount }}</span>
              <span class="stats-item">卫星 {{ hud.moonCount }}</span>
              <span class="stats-item">星系财富 {{ hud.systemWealth }}</span>
            </div>
            <button
              class="top-mode-btn"
              type="button"
              :class="{ 'is-active': hud.mode === 'preserve' }"
              @pointerdown.stop
              @click="toggleMode"
            >
              {{ hud.mode === 'preserve' ? '保留轨道' : '直接吸收' }}
            </button>
          </div>
          <div v-if="hud.notice" class="overlay-notice">
            <div class="notice-text">{{ hud.notice }}</div>
          </div>
          <div class="overlay-skills">
            <div v-if="!hud.skillsUnlocked" class="skills-lock">质量达到 {{ skillUnlockMass }} 后解锁恒星技能</div>
            <button
              class="skills-harvest-btn"
              type="button"
              :class="{ 'is-disabled': !hud.skillsUnlocked || hud.harvestPulseCooldown > 0 }"
              :disabled="!hud.skillsUnlocked || hud.harvestPulseCooldown > 0 || hud.ended"
              @pointerdown.stop
              @click="useHarvestPulse"
            >
              {{ harvestLabel }}
            </button>
            <button
              class="skills-tide-btn"
              type="button"
              :class="{ 'is-disabled': !hud.skillsUnlocked || hud.resourceTideCooldown > 0 }"
              :disabled="!hud.skillsUnlocked || hud.resourceTideCooldown > 0 || hud.ended"
              @pointerdown.stop
              @click="useResourceTide"
            >
              {{ tideLabel }}
            </button>
          </div>
          <div v-if="hud.ended" class="overlay-end">
            <div class="end-box">
              <h3 class="end-title">本局结束</h3>
              <div class="end-desc">{{ hud.endReason }}</div>
              <div class="end-desc">存活 {{ hud.elapsed }} 秒，最高质量 {{ hud.peakMass }}，行星 {{ hud.planetCount }}，卫星峰值 {{ hud.peakMoonCount }}。</div>
              <button class="end-restart-btn" type="button" @pointerdown.stop @click="restart">再来一局</button>
            </div>
          </div>
        </div>
      </div>
      <aside class="content-panel">
        <div class="panel-section">
          <h3 class="section-title">恒星状态</h3>
          <div class="section-stats">
            <span>质量 {{ hud.mass }}</span>
            <span>能量 {{ hud.energy }}%</span>
            <span>速度 {{ hud.speed }}</span>
            <span>环绕 {{ hud.boundCount }}</span>
            <span>行星 {{ hud.planetCount }}</span>
            <span>卫星 {{ hud.moonCount }}</span>
            <span>星系财富 {{ hud.systemWealth }}</span>
            <span>外围星系 {{ hud.npcCount }}</span>
            <span>已吸收 {{ hud.absorbedCount }}</span>
            <span>外围物质 {{ hud.nearbyFreeCount }}</span>
          </div>
        </div>
        <div class="panel-section">
          <h3 class="section-title">星系规则</h3>
          <div class="section-desc">陨石刷在星系外围，飞近捕获环后才能抓。质量变大时，捕获环和飞入速度会一起放大。顺着旋转方向、速度接近轨道速度时更容易捕获。</div>
          <div class="section-desc">只能在捕获环内捕获，轨道数量有限。越远的轨道控制力越弱。捕获、撞散后会进入约 1.8 秒冷却。行星互撞可以合并，撞上恒星则会被吸收。</div>
          <div class="section-desc">吸收模式只吃未捕获的自由物质。外围会刷新其他恒星系统。移动鼠标指定方向，按住左键推进。空格或右键制动。</div>
        </div>
      </aside>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { STELLAR_CONFIG, stellarTargetViewScale } from '../../stellar/stellarConfig'
import { StellarWorld } from '../../stellar/StellarWorld'
import { renderStellar } from '../../stellar/stellarRenderer'

const emit = defineEmits<{ close: [] }>()
const canvasRef = ref<HTMLCanvasElement | null>(null)
const skillUnlockMass = STELLAR_CONFIG.skillUnlockMass
const hud = reactive({
  mass: '0',
  energy: '0',
  speed: '0',
  boundCount: 0,
  planetCount: 0,
  moonCount: 0,
  peakMoonCount: 0,
  systemWealth: '0',
  notice: '',
  absorbedCount: 0,
  nearbyFreeCount: 0,
  npcCount: 0,
  mode: 'preserve' as 'absorb' | 'preserve',
  ended: false,
  endReason: '',
  elapsed: '0',
  peakMass: '0',
  skillsUnlocked: false,
  harvestPulseCooldown: 0,
  resourceTideCooldown: 0,
})

let world = new StellarWorld(Date.now() % 100000)
let animationId = 0
let previousTime = 0
let hudElapsed = 0
let viewScale = 1

const harvestLabel = computed(() => {
  if (!hud.skillsUnlocked) {
    return '急速吸收陨石'
  }
  if (hud.harvestPulseCooldown > 0) {
    return `急速吸收 ${hud.harvestPulseCooldown.toFixed(0)}s`
  }
  return '急速吸收陨石'
})

const tideLabel = computed(() => {
  if (!hud.skillsUnlocked) {
    return '外围资源潮汐'
  }
  if (hud.resourceTideCooldown > 0) {
    return `资源潮汐 ${hud.resourceTideCooldown.toFixed(0)}s`
  }
  return '外围资源潮汐'
})

function syncHud(): void {
  hud.mass = world.star.mass.toFixed(1)
  hud.energy = world.star.energy.toFixed(1)
  hud.speed = Math.hypot(world.star.vx, world.star.vy).toFixed(1)
  hud.boundCount = world.boundCount
  hud.planetCount = world.planetCount
  hud.moonCount = world.moonCount
  hud.peakMoonCount = world.peakMoonCount
  hud.systemWealth = world.systemWealth.toFixed(0)
  hud.notice = world.notice
  hud.absorbedCount = world.absorbedCount
  hud.nearbyFreeCount = world.nearbyFreeCount
  hud.npcCount = world.npcStars.length
  hud.mode = world.mode
  hud.ended = world.ended
  hud.endReason = world.endReason
  hud.elapsed = world.elapsed.toFixed(1)
  hud.peakMass = world.peakMass.toFixed(1)
  hud.skillsUnlocked = world.skillsUnlocked
  hud.harvestPulseCooldown = world.harvestPulseCooldown
  hud.resourceTideCooldown = world.resourceTideCooldown
}

function resizeCanvas(): void {
  const canvas = canvasRef.value
  if (!canvas) {
    return
  }
  const rect = canvas.getBoundingClientRect()
  const ratio = window.devicePixelRatio || 1
  canvas.width = Math.max(1, Math.floor(rect.width * ratio))
  canvas.height = Math.max(1, Math.floor(rect.height * ratio))
}

function canvasPoint(event: PointerEvent): { x: number; y: number } | null {
  const canvas = canvasRef.value
  if (!canvas) {
    return null
  }
  const rect = canvas.getBoundingClientRect()
  const ratioX = canvas.width / rect.width
  const ratioY = canvas.height / rect.height
  return {
    x: (event.clientX - rect.left) * ratioX,
    y: (event.clientY - rect.top) * ratioY,
  }
}

function aimAt(event: PointerEvent): void {
  const point = canvasPoint(event)
  const canvas = canvasRef.value
  if (!point || !canvas) {
    return
  }
  world.targetX = world.star.x + (point.x - canvas.width / 2) / viewScale
  world.targetY = world.star.y + (point.y - canvas.height / 2) / viewScale
}

function onPointerMove(event: PointerEvent): void {
  aimAt(event)
}

function onPointerDown(event: PointerEvent): void {
  if (world.ended) {
    return
  }
  aimAt(event)
  if (event.button === 0) {
    world.thrusting = true
  }
  if (event.button === 2) {
    world.braking = true
  }
}

function onPointerUp(): void {
  world.thrusting = false
  world.braking = false
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.code === 'Space') {
    event.preventDefault()
    world.braking = true
  }
  if (event.code === 'KeyE') {
    toggleMode()
  }
  if (event.code === 'KeyQ') {
    useHarvestPulse()
  }
  if (event.code === 'KeyF') {
    useResourceTide()
  }
  if (event.code === 'KeyR') {
    restart()
  }
}

function onKeyUp(event: KeyboardEvent): void {
  if (event.code === 'Space') {
    world.braking = false
  }
}

function toggleMode(): void {
  world.mode = world.mode === 'absorb' ? 'preserve' : 'absorb'
  syncHud()
}

function useHarvestPulse(): void {
  world.activateHarvestPulse()
  syncHud()
}

function useResourceTide(): void {
  world.activateResourceTide()
  syncHud()
}

function restart(): void {
  world = new StellarWorld(Date.now() % 100000)
  viewScale = currentTargetScale()
  syncHud()
}

function cameraFocusRadius(): number {
  const starRadius = world.star.radius
  let radius = starRadius * STELLAR_CONFIG.cameraFocusStarMultiple
  const nearLimit = Math.max(
    starRadius * STELLAR_CONFIG.cameraNearOrbitMultiple,
    STELLAR_CONFIG.cameraNearOrbitRadius,
  )
  for (const body of world.bodies) {
    if (!body.bound) {
      continue
    }
    const distance = Math.hypot(body.x - world.star.x, body.y - world.star.y) + body.radius
    if (distance <= nearLimit) {
      radius = Math.max(radius, distance)
    }
  }
  return radius
}

function currentTargetScale(): number {
  const canvas = canvasRef.value
  if (!canvas) {
    return 1
  }
  return stellarTargetViewScale(world.star.radius, cameraFocusRadius(), canvas.width, canvas.height)
}

function frame(now: number): void {
  const delta = previousTime ? (now - previousTime) / 1000 : 0
  previousTime = now
  world.update(delta)
  const targetScale = currentTargetScale()
  viewScale += (targetScale - viewScale) * Math.min(1, delta * STELLAR_CONFIG.viewScaleLerp)
  hudElapsed += delta
  if (hudElapsed >= 0.1) {
    hudElapsed = 0
    syncHud()
  }
  const canvas = canvasRef.value
  const context = canvas?.getContext('2d')
  if (canvas && context) {
    renderStellar(context, world, canvas.width, canvas.height, viewScale)
  }
  animationId = requestAnimationFrame(frame)
}

onMounted(() => {
  resizeCanvas()
  viewScale = currentTargetScale()
  syncHud()
  window.addEventListener('resize', resizeCanvas)
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  animationId = requestAnimationFrame(frame)
})

onBeforeUnmount(() => {
  cancelAnimationFrame(animationId)
  window.removeEventListener('resize', resizeCanvas)
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('keyup', onKeyUp)
})
</script>

<style scoped>
@media (min-width: 980px) {
  .stellar-view-container {
    position: fixed;
    inset: 0;
    z-index: 800;
    display: flex;
    flex-direction: column;
    padding: 16px 20px 20px;
    background: #050814;
    color: #e2e8f0;
  }
  .stellar-view-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 12px;
  }
  .header-title {
    margin: 0;
    font-size: 22px;
  }
  .header-actions {
    display: flex;
    gap: 8px;
  }
  .header-restart-btn,
  .header-close-btn,
  .top-mode-btn,
  .skills-harvest-btn,
  .skills-tide-btn,
  .end-restart-btn {
    padding: 8px 14px;
    border: 1px solid #475569;
    border-radius: 8px;
    background: #1e293b;
    color: #e2e8f0;
    cursor: pointer;
  }
  .stellar-view-content {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 280px;
    gap: 14px;
    min-height: 0;
    flex: 1;
  }
  .content-stage {
    position: relative;
    min-height: 0;
  }
  .stage-canvas {
    width: 100%;
    height: 100%;
    border: 1px solid #334155;
    border-radius: 12px;
    cursor: crosshair;
    touch-action: none;
  }
  .stage-overlay {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .overlay-top {
    position: absolute;
    top: 12px;
    left: 12px;
    right: 12px;
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
  }
  .top-stats {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding: 8px 10px;
    background: rgba(15, 23, 42, 0.72);
    border: 1px solid #334155;
    border-radius: 10px;
  }
  .stats-item {
    font-size: 13px;
    color: #e2e8f0;
  }
  .top-mode-btn {
    pointer-events: auto;
  }
  .top-mode-btn.is-active {
    border-color: #38bdf8;
    background: #0c4a6e;
  }
  .overlay-notice {
    position: absolute;
    top: 64px;
    left: 50%;
    transform: translateX(-50%);
  }
  .notice-text {
    padding: 8px 14px;
    background: rgba(15, 23, 42, 0.82);
    border: 1px solid #38bdf8;
    border-radius: 999px;
    font-size: 14px;
    color: #e0f2fe;
  }
  .overlay-skills {
    position: absolute;
    left: 12px;
    bottom: 12px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .skills-lock {
    padding: 8px 10px;
    background: rgba(15, 23, 42, 0.72);
    border: 1px solid #334155;
    border-radius: 8px;
    font-size: 13px;
    color: #94a3b8;
  }
  .skills-harvest-btn,
  .skills-tide-btn {
    pointer-events: auto;
  }
  .skills-harvest-btn.is-disabled,
  .skills-tide-btn.is-disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
  .overlay-end {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(2, 6, 23, 0.55);
    pointer-events: auto;
  }
  .end-box {
    width: min(420px, calc(100% - 32px));
    padding: 20px;
    background: #0f172a;
    border: 1px solid #334155;
    border-radius: 12px;
  }
  .end-title {
    margin: 0 0 10px;
    font-size: 20px;
  }
  .end-desc {
    margin-bottom: 8px;
    font-size: 14px;
    line-height: 1.5;
    color: #94a3b8;
  }
  .end-restart-btn {
    pointer-events: auto;
    border-color: #38bdf8;
    background: #0c4a6e;
  }
  .content-panel {
    display: flex;
    flex-direction: column;
    gap: 10px;
    overflow: auto;
  }
  .panel-section {
    padding: 12px;
    background: #0f172a;
    border: 1px solid #334155;
    border-radius: 10px;
  }
  .section-title {
    margin: 0 0 8px;
    font-size: 15px;
  }
  .section-stats {
    display: grid;
    gap: 4px;
    font-size: 13px;
    color: #cbd5e1;
  }
  .section-desc {
    margin-bottom: 8px;
    font-size: 13px;
    line-height: 1.5;
    color: #94a3b8;
  }
}

@media (max-width: 980px) {
  .stellar-view-container {
    position: fixed;
    inset: 0;
    z-index: 800;
    display: flex;
    flex-direction: column;
    padding: 12px;
    background: #050814;
    color: #e2e8f0;
  }
  .stellar-view-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 8px;
  }
  .header-title {
    margin: 0;
    font-size: 18px;
  }
  .header-actions {
    display: flex;
    gap: 6px;
  }
  .header-restart-btn,
  .header-close-btn,
  .top-mode-btn,
  .skills-harvest-btn,
  .skills-tide-btn,
  .end-restart-btn {
    padding: .08rem .12rem;
    border: 1px solid #475569;
    border-radius: 8px;
    background: #1e293b;
    color: #e2e8f0;
    cursor: pointer;
  }
  .stellar-view-content {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-height: 0;
    flex: 1;
  }
  .content-stage {
    position: relative;
    height: 58vh;
  }
  .stage-canvas {
    width: 100%;
    height: 100%;
    border: 1px solid #334155;
    border-radius: 10px;
    touch-action: none;
  }
  .stage-overlay {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .overlay-top {
    position: absolute;
    top: .1rem;
    left: .1rem;
    right: .1rem;
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: .08rem;
  }
  .top-stats {
    display: flex;
    flex-wrap: wrap;
    gap: .06rem;
    padding: .08rem .1rem;
    background: rgba(15, 23, 42, 0.72);
    border: 1px solid #334155;
    border-radius: 10px;
  }
  .stats-item {
    font-size: .2rem;
    color: #e2e8f0;
  }
  .top-mode-btn {
    pointer-events: auto;
  }
  .top-mode-btn.is-active {
    border-color: #38bdf8;
    background: #0c4a6e;
  }
  .overlay-notice {
    position: absolute;
    top: .72rem;
    left: 50%;
    transform: translateX(-50%);
  }
  .notice-text {
    padding: .08rem .12rem;
    background: rgba(15, 23, 42, 0.82);
    border: 1px solid #38bdf8;
    border-radius: 999px;
    font-size: .22rem;
    color: #e0f2fe;
  }
  .overlay-skills {
    position: absolute;
    left: .1rem;
    bottom: .1rem;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: .08rem;
  }
  .skills-lock {
    padding: .08rem .1rem;
    background: rgba(15, 23, 42, 0.72);
    border: 1px solid #334155;
    border-radius: 8px;
    font-size: .2rem;
    color: #94a3b8;
  }
  .skills-harvest-btn,
  .skills-tide-btn {
    pointer-events: auto;
  }
  .skills-harvest-btn.is-disabled,
  .skills-tide-btn.is-disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
  .overlay-end {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(2, 6, 23, 0.55);
    pointer-events: auto;
  }
  .end-box {
    width: min(4.2rem, calc(100% - .32rem));
    padding: .2rem;
    background: #0f172a;
    border: 1px solid #334155;
    border-radius: 12px;
  }
  .end-title {
    margin: 0 0 .1rem;
    font-size: .32rem;
  }
  .end-desc {
    margin-bottom: .08rem;
    font-size: .22rem;
    line-height: 1.5;
    color: #94a3b8;
  }
  .end-restart-btn {
    pointer-events: auto;
    border-color: #38bdf8;
    background: #0c4a6e;
  }
  .content-panel {
    display: flex;
    flex-direction: column;
    gap: 8px;
    overflow: auto;
  }
  .panel-section {
    padding: 10px;
    background: #0f172a;
    border: 1px solid #334155;
    border-radius: 8px;
  }
  .section-title {
    margin: 0 0 6px;
    font-size: 14px;
  }
  .section-stats {
    display: grid;
    gap: 4px;
    font-size: 12px;
    color: #cbd5e1;
  }
  .section-desc {
    margin-bottom: 6px;
    font-size: 12px;
    line-height: 1.5;
    color: #94a3b8;
  }
}
</style>
