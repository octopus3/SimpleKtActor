<template>
  <div class="stellar-view-container">
    <header class="stellar-view-header">
      <h2 class="header-title">恒星 STELLAR</h2>
      <div class="header-actions">
        <button class="btn" @click="restart">重新开始</button>
        <button class="btn" @click="emit('close')">返回大厅</button>
      </div>
    </header>

    <div class="stellar-view-content">
      <canvas
        ref="canvasRef"
        class="content-canvas"
        @pointermove="onPointerMove"
        @pointerdown="onPointerDown"
        @pointerup="onPointerUp"
        @pointerleave="onPointerUp"
        @contextmenu.prevent
      ></canvas>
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
            <span>外围星系 {{ hud.npcCount }}</span>
            <span>已吸收 {{ hud.absorbedCount }}</span>
            <span>附近物质 {{ hud.nearbyFreeCount }}</span>
          </div>
        </div>
        <div class="panel-section">
          <h3 class="section-title">吸积模式</h3>
          <div class="section-desc">保留模式会捕获飞来的天体，并让它们稳定绕恒星旋转。质量足够的行星还能继续捕获陨石，形成自己的卫星。</div>
          <button class="btn" :class="{ primary: hud.mode === 'preserve' }" @click="toggleMode">
            {{ hud.mode === 'preserve' ? '保留轨道' : '直接吸收' }}
          </button>
        </div>
        <div class="panel-section">
          <div class="section-desc">移动鼠标指定方向，按住左键推进。空格或右键制动。系统外会飞来适量陨石和行星，可吸收补充能量。外围有其他恒星系统，质量更大就能吞噬对方，否则会被吸收；也可以让行星去撞击那些恒星。</div>
        </div>
        <div v-if="hud.notice" class="panel-section">
          <div class="section-desc">{{ hud.notice }}</div>
        </div>
        <div v-if="hud.ended" class="panel-section">
          <h3 class="section-title">本局结束</h3>
          <div class="section-desc">{{ hud.endReason }}</div>
          <div class="section-desc">存活 {{ hud.elapsed }} 秒，最高质量 {{ hud.peakMass }}，行星 {{ hud.planetCount }}，卫星峰值 {{ hud.peakMoonCount }}。</div>
          <button class="btn primary" @click="restart">再来一局</button>
        </div>
      </aside>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { STELLAR_CONFIG, stellarTargetViewScale } from '../../stellar/stellarConfig'
import { StellarWorld } from '../../stellar/StellarWorld'
import { renderStellar } from '../../stellar/stellarRenderer'

const emit = defineEmits<{ close: [] }>()
const canvasRef = ref<HTMLCanvasElement | null>(null)
const hud = reactive({
  mass: '0',
  energy: '0',
  speed: '0',
  boundCount: 0,
  planetCount: 0,
  moonCount: 0,
  peakMoonCount: 0,
  notice: '',
  absorbedCount: 0,
  nearbyFreeCount: 0,
  npcCount: 0,
  mode: 'preserve' as 'absorb' | 'preserve',
  ended: false,
  endReason: '',
  elapsed: '0',
  peakMass: '0',
})

let world = new StellarWorld(Date.now() % 100000)
let animationId = 0
let previousTime = 0
let hudElapsed = 0
let viewScale = 1

function syncHud(): void {
  hud.mass = world.star.mass.toFixed(1)
  hud.energy = world.star.energy.toFixed(1)
  hud.speed = Math.hypot(world.star.vx, world.star.vy).toFixed(1)
  hud.boundCount = world.boundCount
  hud.planetCount = world.planetCount
  hud.moonCount = world.moonCount
  hud.peakMoonCount = world.peakMoonCount
  hud.notice = world.notice
  hud.absorbedCount = world.absorbedCount
  hud.nearbyFreeCount = world.nearbyFreeCount
  hud.npcCount = world.npcStars.length
  hud.mode = world.mode
  hud.ended = world.ended
  hud.endReason = world.endReason
  hud.elapsed = world.elapsed.toFixed(1)
  hud.peakMass = world.peakMass.toFixed(1)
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
  .stellar-view-content {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 280px;
    gap: 14px;
    min-height: 0;
    flex: 1;
  }
  .content-canvas {
    width: 100%;
    height: 100%;
    border: 1px solid #334155;
    border-radius: 12px;
    cursor: crosshair;
    touch-action: none;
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
  .stellar-view-content {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-height: 0;
    flex: 1;
  }
  .content-canvas {
    width: 100%;
    height: 58vh;
    border: 1px solid #334155;
    border-radius: 10px;
    touch-action: none;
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
