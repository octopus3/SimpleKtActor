import {
  PINBALL_CONFIG as config,
  PINBALL_DEFLECTORS,
  PINBALL_DEPLOYABLE,
  PINBALL_FIXED_OBSTACLES,
  PINBALL_OBSTACLE_COLORS,
  PINBALL_OBSTACLE_INFO,
  PINBALL_PORTAL_EXIT,
  PINBALL_SLOTS,
  pinballBallKey,
  pinballComboMultiplier,
  type PinballModifiers,
  type PinballObstacle,
} from './pinballConfig'

export interface PinballEntity {
  id: number
  parentId?: number
  x: number
  y: number
  vx: number
  vy: number
  radius: number
  mass: number
  multiplier: number
  modifiers: PinballModifiers
  splitDepth: number
  alive: boolean
  portalCooldown: number
  obstacleId2CooldownMap: Map<string, number>
  rescuesLeft: number
  deflectorCooldown: number
  trail: { x: number; y: number }[]
}

export interface PinballEffect {
  x: number
  y: number
  text: string
  radius: number
  remaining: number
  duration?: number
  color?: string
  obstacleId?: string
  endX?: number
  endY?: number
}

export interface PinballParticle {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  color: string
  remaining: number
  duration: number
}

export interface PinballPlacementState {
  slot: number
  obstacle: number
}

export function buildPinballObstacles(placements: PinballPlacementState[]): PinballObstacle[] {
  const obstacles = [...PINBALL_FIXED_OBSTACLES]
  for (const placement of placements) {
    const slot = PINBALL_SLOTS[placement.slot]
    const kind = PINBALL_DEPLOYABLE[placement.obstacle]
    if (slot && kind) {
      obstacles.push({
        id: `slot-${placement.slot}`,
        kind,
        x: slot.x,
        y: slot.y,
        radius: 21,
        solid: kind === 'bumper',
      })
    }
  }
  return obstacles
}

/** 单回合弹球物理世界，使用固定时间步长，不依赖 Vue 或渲染。 */
export class PinballWorld {
  balls: PinballEntity[] = []
  effects: PinballEffect[] = []
  particles: PinballParticle[] = []
  elapsed = 0
  screenShake = 0
  rescueFlash = 0
  bannerText = ''
  bannerTime = 0
  inventory: PinballModifiers[]
  selectedBallKey: string
  obstacles: PinballObstacle[]
  score = 0
  combo = 0
  triggerCount = 0
  shakeCount: number = config.shakeCount
  shakeCooldown = 0
  finished = false
  aimAngle = -Math.PI / 2
  bombId2CooldownMap = new Map<string, number>()

  private comboTime = 0
  private launchCooldown = 0
  private accumulator = 0
  private nextBallId = 1
  private randomState: number
  private pendingSplits: PinballEntity[] = []

  constructor(
    inventory: PinballModifiers[],
    placements: PinballPlacementState[],
    seed: number,
  ) {
    this.inventory = inventory.map((ball) => ({ ...ball }))
    this.obstacles = buildPinballObstacles(placements)
    this.randomState = seed >>> 0
    this.selectedBallKey = this.inventory.length ? pinballBallKey(this.inventory[0]) : ''
  }

  private random(): number {
    // Mulberry32，使用服务端下发的种子
    this.randomState = (this.randomState + 0x6d2b79f5) >>> 0
    let value = this.randomState
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }

  aimAt(x: number, y: number): void {
    const angle = Math.atan2(Math.min(y, config.launchY - 1) - config.launchY, x - config.launchX)
    this.aimAngle = Math.max(config.minLaunchAngle, Math.min(config.maxLaunchAngle, angle))
  }

  selectBall(key: string): boolean {
    if (this.finished || !this.inventory.some((ball) => pinballBallKey(ball) === key)) {
      return false
    }
    this.selectedBallKey = key
    return true
  }

  launch(): boolean {
    if (this.finished || this.inventory.length === 0 || this.launchCooldown > 0 || this.balls.length >= config.maxBalls) {
      return false
    }
    const index = this.inventory.findIndex((ball) => pinballBallKey(ball) === this.selectedBallKey)
    if (index < 0) {
      return false
    }
    const modifiers = this.inventory.splice(index, 1)[0]
    // 当前类型用完后等待玩家重新选择，避免误发其他类型的球
    if (!this.inventory.some((ball) => pinballBallKey(ball) === this.selectedBallKey)) {
      this.selectedBallKey = ''
    }
    const ball = this.createBall(config.launchX, config.launchY, modifiers)
    ball.vx = Math.cos(this.aimAngle) * config.launchSpeed
    ball.vy = Math.sin(this.aimAngle) * config.launchSpeed
    this.balls.push(ball)
    this.launchCooldown = config.launchInterval
    this.burst(ball.x, ball.y, '#7dd3fc', 10, 180)
    this.ring(ball.x, ball.y, 28, '#7dd3fc')
    return true
  }

  shake(): boolean {
    if (this.finished || this.balls.length === 0 || this.shakeCount <= 0 || this.shakeCooldown > 0) {
      return false
    }
    for (const ball of this.balls) {
      ball.vx += (this.random() - 0.5) * config.shakeImpulse
      ball.vy -= config.shakeImpulse * (0.7 + this.random() * 0.5)
      this.limitSpeed(ball)
      this.burst(ball.x, ball.y, '#e0f2fe', 4, 150)
    }
    this.screenShake = Math.max(this.screenShake, 5)
    this.ring(config.width / 2, config.height / 2, 220, '#7dd3fc', 0.6)
    this.shakeCount--
    this.shakeCooldown = config.shakeCooldown
    return true
  }

  update(deltaSeconds: number): void {
    if (this.finished) {
      return
    }
    this.accumulator += Math.min(Math.max(deltaSeconds, 0), config.maxFrameTime)
    while (this.accumulator >= config.fixedStep && !this.finished) {
      this.step(config.fixedStep)
      this.accumulator -= config.fixedStep
    }
  }

  finish(): void {
    this.finished = true
    this.balls = []
    this.inventory = []
    this.pendingSplits = []
  }

  private createBall(x: number, y: number, modifiers: PinballModifiers): PinballEntity {
    const scale = modifiers.giant ? config.giantScale : 1
    return {
      id: this.nextBallId++,
      x,
      y,
      vx: 0,
      vy: 0,
      radius: config.ballRadius * scale,
      mass: scale * scale,
      multiplier: modifiers.rainbow ? config.rainbowMultiplier : 1,
      modifiers: { ...modifiers },
      splitDepth: 0,
      alive: true,
      portalCooldown: 0,
      obstacleId2CooldownMap: new Map(),
      rescuesLeft: config.rescueCount,
      deflectorCooldown: 0,
      trail: [],
    }
  }

  private step(dt: number): void {
    this.elapsed += dt
    this.screenShake = Math.max(0, this.screenShake - dt * 22)
    this.rescueFlash = Math.max(0, this.rescueFlash - dt * 2.5)
    this.bannerTime = Math.max(0, this.bannerTime - dt)
    for (const particle of this.particles) {
      particle.remaining -= dt
      particle.vy += 180 * dt
      particle.x += particle.vx * dt
      particle.y += particle.vy * dt
    }
    this.particles = this.particles.filter((particle) => particle.remaining > 0)
    this.launchCooldown = Math.max(0, this.launchCooldown - dt)
    this.shakeCooldown = Math.max(0, this.shakeCooldown - dt)
    this.comboTime -= dt
    if (this.comboTime <= 0) {
      this.combo = 0
    }
    for (const [bombId, cooldown] of this.bombId2CooldownMap) {
      if (cooldown - dt <= 0) {
        this.bombId2CooldownMap.delete(bombId)
      } else {
        this.bombId2CooldownMap.set(bombId, cooldown - dt)
      }
    }
    for (const effect of this.effects) {
      effect.remaining -= dt
    }
    this.effects = this.effects.filter((effect) => effect.remaining > 0)

    for (const ball of this.balls) {
      ball.portalCooldown = Math.max(0, ball.portalCooldown - dt)
      ball.deflectorCooldown = Math.max(0, ball.deflectorCooldown - dt)
      for (const [obstacleId, cooldown] of ball.obstacleId2CooldownMap) {
        if (cooldown - dt <= 0) {
          ball.obstacleId2CooldownMap.delete(obstacleId)
        } else {
          ball.obstacleId2CooldownMap.set(obstacleId, cooldown - dt)
        }
      }
      ball.vy += config.gravity * dt
      for (const obstacle of this.obstacles) {
        if (obstacle.kind !== 'blackHole') {
          continue
        }
        const dx = obstacle.x - ball.x
        const dy = obstacle.y - ball.y
        const distance = Math.hypot(dx, dy)
        if (distance > 0.001 && distance < config.blackHoleRange) {
          const force = config.blackHoleForce * (1 - distance / config.blackHoleRange)
          ball.vx += (dx / distance) * force * dt
          ball.vy += (dy / distance) * force * dt
        }
      }
      this.limitSpeed(ball)
      ball.x += ball.vx * dt
      ball.y += ball.vy * dt
      this.collideWalls(ball)
    }
    // 每两个物理步记录一次拖尾
    if (Math.round(this.elapsed / dt) % 2 === 0) {
      for (const ball of this.balls) {
        ball.trail.push({ x: ball.x, y: ball.y })
        if (ball.trail.length > 12) {
          ball.trail.shift()
        }
      }
    }

    this.collideBalls()

    for (const ball of this.balls) {
      if (!ball.alive) {
        continue
      }
      for (const obstacle of this.obstacles) {
        if (!ball.alive) {
          break
        }
        this.collideObstacle(ball, obstacle)
      }
    }

    // 父球移除与子球生成在同一步完成，避免误判回合结束
    for (const parent of this.pendingSplits) {
      this.splitBall(parent)
    }
    this.pendingSplits = []
    this.balls = this.balls.filter((ball) => ball.alive)

    if (this.inventory.length === 0 && this.balls.length === 0) {
      this.finish()
    }
  }

  private collideWalls(ball: PinballEntity): void {
    if (ball.x < ball.radius) {
      ball.x = ball.radius
      ball.vx = Math.abs(ball.vx)
    } else if (ball.x > config.width - ball.radius) {
      ball.x = config.width - ball.radius
      ball.vx = -Math.abs(ball.vx)
    }
    if (ball.y < ball.radius) {
      ball.y = ball.radius
      ball.vy = Math.abs(ball.vy)
    }
    // 每个球有限次数的底部救援，耗尽后才会落入坑洞
    if (ball.rescuesLeft > 0 && ball.vy > 0 && ball.y + ball.radius >= config.rescueY) {
      ball.rescuesLeft--
      ball.y = config.rescueY - ball.radius
      const inward = (config.width / 2 - ball.x) / (config.width / 2)
      ball.vx = inward * 180 + (this.random() - 0.5) * 260
      ball.vy = -config.rescueSpeed * (0.9 + this.random() * 0.2)
      this.rescueFlash = 1
      this.ring(ball.x, config.rescueY, 65, '#22d3ee', 0.5)
      this.burst(ball.x, config.rescueY, '#67e8f9', 16, 300)
      this.pushEffect({
        x: ball.x,
        y: config.rescueY - 18,
        text: ball.rescuesLeft > 0 ? `救援 ×${ball.rescuesLeft}` : '最后救援',
        radius: 0,
        remaining: 0.9,
        duration: 0.9,
        color: '#67e8f9',
      })
      return
    }
    if (ball.y - ball.radius > config.height) {
      ball.alive = false
      this.burst(ball.x, config.height - 12, '#94a3b8', 10, 160)
      return
    }
    for (const segment of PINBALL_DEFLECTORS) {
      const sx = segment.x2 - segment.x1
      const sy = segment.y2 - segment.y1
      const lengthSquared = sx * sx + sy * sy
      const projection = Math.max(0, Math.min(1, ((ball.x - segment.x1) * sx + (ball.y - segment.y1) * sy) / lengthSquared))
      const closestX = segment.x1 + sx * projection
      const closestY = segment.y1 + sy * projection
      const dx = ball.x - closestX
      const dy = ball.y - closestY
      const distance = Math.hypot(dx, dy)
      if (distance < ball.radius) {
        const nx = distance > 0.001 ? dx / distance : 0
        const ny = distance > 0.001 ? dy / distance : -1
        ball.x = closestX + nx * ball.radius
        ball.y = closestY + ny * ball.radius
        const normalSpeed = ball.vx * nx + ball.vy * ny
        if (normalSpeed < 0) {
          ball.vx -= 2 * normalSpeed * nx
          ball.vy -= 2 * normalSpeed * ny
          if (ny < 0 && ball.deflectorCooldown <= 0) {
            // 挡板主动把球弹回场地中央上方
            const inward = ball.x < config.width / 2 ? 1 : -1
            ball.vx = inward * (100 + this.random() * 180)
            ball.vy = -Math.max(340, Math.min(430, Math.abs(ball.vy)))
            ball.deflectorCooldown = 0.25
            this.ring(closestX, closestY, 35, '#38bdf8', 0.35)
            this.burst(closestX, closestY, '#38bdf8', 8, 200)
          }
        }
      }
    }
  }

  private collideBalls(): void {
    for (let firstIndex = 0; firstIndex < this.balls.length; firstIndex++) {
      const first = this.balls[firstIndex]
      if (!first.alive) {
        continue
      }
      for (let secondIndex = firstIndex + 1; secondIndex < this.balls.length; secondIndex++) {
        const second = this.balls[secondIndex]
        if (!second.alive) {
          continue
        }
        const dx = second.x - first.x
        const dy = second.y - first.y
        const minDistance = first.radius + second.radius
        const distanceSquared = dx * dx + dy * dy
        if (distanceSquared >= minDistance * minDistance) {
          continue
        }
        const distance = Math.sqrt(distanceSquared)
        const nx = distance > 0.001 ? dx / distance : 1
        const ny = distance > 0.001 ? dy / distance : 0
        const inverseFirst = 1 / first.mass
        const inverseSecond = 1 / second.mass
        const inverseTotal = inverseFirst + inverseSecond
        const overlap = minDistance - distance
        first.x -= (nx * overlap * inverseFirst) / inverseTotal
        first.y -= (ny * overlap * inverseFirst) / inverseTotal
        second.x += (nx * overlap * inverseSecond) / inverseTotal
        second.y += (ny * overlap * inverseSecond) / inverseTotal
        const relativeSpeed = (second.vx - first.vx) * nx + (second.vy - first.vy) * ny
        if (relativeSpeed < 0) {
          const impulse = (-2 * relativeSpeed) / inverseTotal
          first.vx -= impulse * inverseFirst * nx
          first.vy -= impulse * inverseFirst * ny
          second.vx += impulse * inverseSecond * nx
          second.vy += impulse * inverseSecond * ny
        }
      }
    }
  }

  private collideObstacle(ball: PinballEntity, obstacle: PinballObstacle): void {
    if (obstacle.kind === 'whiteHole' || this.bombId2CooldownMap.has(obstacle.id)) {
      return
    }
    const dx = ball.x - obstacle.x
    const dy = ball.y - obstacle.y
    const distance = Math.hypot(dx, dy)
    const hitDistance = obstacle.solid ? ball.radius + obstacle.radius : obstacle.radius + ball.radius * 0.5
    if (distance >= hitDistance) {
      return
    }
    if (obstacle.solid) {
      const nx = distance > 0.001 ? dx / distance : 0
      const ny = distance > 0.001 ? dy / distance : -1
      ball.x = obstacle.x + nx * hitDistance
      ball.y = obstacle.y + ny * hitDistance
      const normalSpeed = ball.vx * nx + ball.vy * ny
      if (normalSpeed < 0) {
        ball.vx -= 2 * normalSpeed * nx
        ball.vy -= 2 * normalSpeed * ny
      }
      if (obstacle.kind === 'bumper' && !ball.obstacleId2CooldownMap.has(obstacle.id)) {
        // 碰撞体主动向上补一点冲量，延长弹球停留时间
        ball.vx += nx * 100
        ball.vy += ny * 100 - 100
        ball.vy -= 40
      }
    }
    if (ball.obstacleId2CooldownMap.has(obstacle.id)) {
      return
    }
    if (obstacle.kind === 'portal' && ball.portalCooldown > 0) {
      return
    }
    ball.obstacleId2CooldownMap.set(obstacle.id, config.triggerCooldown)
    this.triggerCount++
    this.addScore(ball, obstacle)

    switch (obstacle.kind) {
      case 'bumper': {
        if (ball.modifiers.split && ball.splitDepth === 0) {
          this.queueSplit(ball)
        }
        break
      }
      case 'splitter': {
        this.queueSplit(ball)
        break
      }
      case 'speed': {
        const speed = Math.hypot(ball.vx, ball.vy)
        if (speed > 0.001) {
          const nextSpeed = Math.min(config.maxSpeed, Math.max(speed * 1.35, 500))
          ball.vx = (ball.vx / speed) * nextSpeed
          ball.vy = (ball.vy / speed) * nextSpeed
        }
        ball.vy = -Math.abs(ball.vy)
        break
      }
      case 'multiplier': {
        ball.multiplier = Math.min(config.maxBallMultiplier, ball.multiplier * config.obstacleMultiplier)
        break
      }
      case 'portal': {
        const speed = Math.max(300, Math.hypot(ball.vx, ball.vy))
        ball.x = PINBALL_PORTAL_EXIT.x
        ball.y = PINBALL_PORTAL_EXIT.y + PINBALL_PORTAL_EXIT.radius + ball.radius
        ball.vx = -speed * 0.35
        ball.vy = speed * Math.sqrt(1 - 0.35 * 0.35)
        ball.portalCooldown = config.portalCooldown
        this.teleportEffect(ball, obstacle.x, obstacle.y, '#c084fc')
        break
      }
      case 'blackHole': {
        const whiteHole = this.obstacles.find((candidate) => candidate.kind === 'whiteHole')
        if (whiteHole) {
          ball.x = whiteHole.x
          ball.y = whiteHole.y + whiteHole.radius + ball.radius
          ball.vx = (this.random() - 0.5) * 500
          ball.vy = -300
          ball.portalCooldown = config.portalCooldown
          this.teleportEffect(ball, obstacle.x, obstacle.y, '#a78bfa')
        }
        break
      }
      case 'bomb': {
        this.explode(obstacle)
        break
      }
    }
    this.limitSpeed(ball)
  }

  private addScore(ball: PinballEntity, obstacle: PinballObstacle): void {
    this.combo++
    this.comboTime = config.comboResetTime
    const points = Math.round(
      PINBALL_OBSTACLE_INFO[obstacle.kind].score * ball.multiplier * pinballComboMultiplier(this.combo),
    )
    // 不限时回合可能持续很久，限制得分以避免超出服务端结算范围
    this.score = Math.min(1_000_000_000, this.score + points)
    const color = PINBALL_OBSTACLE_COLORS[obstacle.kind]
    this.pushEffect({
      x: obstacle.x,
      y: obstacle.y - obstacle.radius,
      text: `+${points}`,
      radius: obstacle.radius + 22,
      remaining: 0.8,
      duration: 0.8,
      color,
      obstacleId: obstacle.id,
    })
    this.burst(ball.x, ball.y, color, obstacle.kind === 'bumper' ? 7 : 11, 230)
    if (this.combo === 10 || this.combo === 20 || this.combo === 30 || (this.combo >= 50 && this.combo % 25 === 0)) {
      this.bannerText = `${this.combo} 连击！`
      this.bannerTime = 1.2
      this.screenShake = Math.max(this.screenShake, 3)
    }
  }

  private pushEffect(effect: PinballEffect): void {
    this.effects.push(effect)
    if (this.effects.length > 100) {
      this.effects.shift()
    }
  }

  private ring(x: number, y: number, radius: number, color: string, duration = 0.4): void {
    this.pushEffect({ x, y, text: '', radius, remaining: duration, duration, color })
  }

  // 纯视觉粒子使用独立随机数，不影响弹球物理
  private burst(x: number, y: number, color: string, count: number, speed: number): void {
    for (let index = 0; index < count; index++) {
      const angle = Math.random() * Math.PI * 2
      const velocity = speed * (0.35 + Math.random() * 0.65)
      const duration = 0.3 + Math.random() * 0.4
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * velocity,
        vy: Math.sin(angle) * velocity,
        size: 1.5 + Math.random() * 2.5,
        color,
        remaining: duration,
        duration,
      })
    }
    if (this.particles.length > 500) {
      this.particles.splice(0, this.particles.length - 500)
    }
  }

  private teleportEffect(ball: PinballEntity, fromX: number, fromY: number, color: string): void {
    ball.trail = []
    this.pushEffect({
      x: fromX,
      y: fromY,
      endX: ball.x,
      endY: ball.y,
      text: '',
      radius: 40,
      remaining: 0.45,
      duration: 0.45,
      color,
    })
    this.ring(ball.x, ball.y, 45, color)
    this.burst(ball.x, ball.y, color, 12, 220)
  }

  private explode(bomb: PinballObstacle): void {
    this.bombId2CooldownMap.set(bomb.id, config.bombRespawnTime)
    this.ring(bomb.x, bomb.y, config.bombRange, '#fb923c', 0.55)
    this.ring(bomb.x, bomb.y, config.bombRange * 0.65, '#fde047', 0.4)
    this.burst(bomb.x, bomb.y, '#fb923c', 28, 420)
    this.burst(bomb.x, bomb.y, '#fde047', 16, 280)
    this.screenShake = Math.max(this.screenShake, 7)
    for (const ball of this.balls) {
      if (!ball.alive) {
        continue
      }
      const dx = ball.x - bomb.x
      const dy = ball.y - bomb.y
      const distance = Math.hypot(dx, dy)
      if (distance <= config.bombRange) {
        const nx = distance > 0.001 ? dx / distance : 0
        const ny = distance > 0.001 ? dy / distance : -1
        const strength = config.bombForce * (1 - (distance / config.bombRange) * 0.5)
        ball.vx += nx * strength
        // 爆炸向上推起弹球，避免直接把弹球打入底部坑洞
        ball.vy = -Math.max(320, Math.abs(ny * strength))
        this.limitSpeed(ball)
      }
    }
  }

  private queueSplit(ball: PinballEntity): void {
    if (!this.pendingSplits.includes(ball)) {
      this.pendingSplits.push(ball)
    }
  }

  private splitBall(parent: PinballEntity): void {
    if (!parent.alive || parent.splitDepth >= config.maxSplitDepth) {
      return
    }
    // 替换父球，净增加 splitCount - 1 个弹球
    if (this.balls.length - 1 + config.splitCount > config.maxBalls) {
      return
    }
    parent.alive = false
    this.ring(parent.x, parent.y, 48, '#4ade80', 0.45)
    this.burst(parent.x, parent.y, '#4ade80', 14, 240)
    const speed = Math.max(280, Math.hypot(parent.vx, parent.vy))
    const baseAngle = Math.atan2(parent.vy, parent.vx)
    for (let index = 0; index < config.splitCount; index++) {
      const offset = (index - (config.splitCount - 1) / 2) * 0.7
      // 分裂后的子球尽量向上散开
      const upwardAngle = -Math.PI / 2 + Math.cos(baseAngle) * 0.8
      const angle = upwardAngle + offset
      const child = this.createBall(parent.x, parent.y, parent.modifiers)
      // 分裂子球减少一次救援，避免大量分球长时间滞留
      child.rescuesLeft = Math.max(0, parent.rescuesLeft - 1)
      child.parentId = parent.id
      child.splitDepth = parent.splitDepth + 1
      child.multiplier = parent.multiplier
      child.portalCooldown = parent.portalCooldown
      child.obstacleId2CooldownMap = new Map(parent.obstacleId2CooldownMap)
      child.vx = Math.cos(angle) * speed
      child.vy = Math.sin(angle) * speed
      const separation = parent.radius + 1
      child.x += Math.cos(angle) * separation
      child.y += Math.sin(angle) * separation
      this.balls.push(child)
    }
  }

  private limitSpeed(ball: PinballEntity): void {
    const speed = Math.hypot(ball.vx, ball.vy)
    if (speed > config.maxSpeed) {
      ball.vx = (ball.vx / speed) * config.maxSpeed
      ball.vy = (ball.vy / speed) * config.maxSpeed
    }
  }
}
