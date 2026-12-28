import {
  PINBALL_CONFIG as config,
  PINBALL_DEFLECTORS,
  PINBALL_DEPLOYABLE,
  PINBALL_FIXED_OBSTACLES,
  PINBALL_OBSTACLE_INFO,
  PINBALL_PORTAL_EXIT,
  PINBALL_SLOTS,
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
  remainingLifetime: number
  alive: boolean
  portalCooldown: number
  obstacleId2CooldownMap: Map<string, number>
}

export interface PinballEffect {
  x: number
  y: number
  text: string
  radius: number
  remaining: number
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
  inventory: PinballModifiers[]
  obstacles: PinballObstacle[]
  score = 0
  combo = 0
  triggerCount = 0
  remainingTime: number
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
    roundSeconds: number,
    seed: number,
  ) {
    this.inventory = inventory.map((ball) => ({ ...ball }))
    this.obstacles = buildPinballObstacles(placements)
    this.remainingTime = roundSeconds
    this.randomState = seed >>> 0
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

  launch(): boolean {
    if (this.finished || this.inventory.length === 0 || this.launchCooldown > 0 || this.balls.length >= config.maxBalls) {
      return false
    }
    const modifiers = this.inventory.shift()!
    const ball = this.createBall(config.launchX, config.launchY, modifiers)
    ball.vx = Math.cos(this.aimAngle) * config.launchSpeed
    ball.vy = Math.sin(this.aimAngle) * config.launchSpeed
    this.balls.push(ball)
    this.launchCooldown = config.launchInterval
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
    }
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
      remainingLifetime: Math.min(config.ballLifetime, this.remainingTime),
      alive: true,
      portalCooldown: 0,
      obstacleId2CooldownMap: new Map(),
    }
  }

  private step(dt: number): void {
    this.remainingTime = Math.max(0, this.remainingTime - dt)
    if (this.remainingTime <= 0) {
      this.finish()
      return
    }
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
      ball.remainingLifetime -= dt
      ball.portalCooldown = Math.max(0, ball.portalCooldown - dt)
      for (const [obstacleId, cooldown] of ball.obstacleId2CooldownMap) {
        if (cooldown - dt <= 0) {
          ball.obstacleId2CooldownMap.delete(obstacleId)
        } else {
          ball.obstacleId2CooldownMap.set(obstacleId, cooldown - dt)
        }
      }
      if (ball.remainingLifetime <= 0) {
        ball.alive = false
        continue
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
    if (ball.y - ball.radius > config.height) {
      ball.alive = false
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
        break
      }
      case 'blackHole': {
        const whiteHole = this.obstacles.find((candidate) => candidate.kind === 'whiteHole')
        if (whiteHole) {
          ball.x = whiteHole.x
          ball.y = whiteHole.y + whiteHole.radius + ball.radius
          ball.vx = (this.random() - 0.5) * 500
          ball.vy = -180
          ball.portalCooldown = config.portalCooldown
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
    this.score += points
    this.effects.push({ x: obstacle.x, y: obstacle.y - obstacle.radius, text: `+${points}`, radius: 0, remaining: 0.7 })
  }

  private explode(bomb: PinballObstacle): void {
    this.bombId2CooldownMap.set(bomb.id, config.bombRespawnTime)
    this.effects.push({ x: bomb.x, y: bomb.y, text: '', radius: config.bombRange, remaining: 0.35 })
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
        ball.vy = -Math.max(250, Math.abs(ny * strength))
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
    const speed = Math.max(280, Math.hypot(parent.vx, parent.vy))
    const baseAngle = Math.atan2(parent.vy, parent.vx)
    for (let index = 0; index < config.splitCount; index++) {
      const offset = (index - (config.splitCount - 1) / 2) * 0.7
      const angle = baseAngle + offset
      const child = this.createBall(parent.x, parent.y, parent.modifiers)
      child.parentId = parent.id
      child.splitDepth = parent.splitDepth + 1
      child.multiplier = parent.multiplier
      child.remainingLifetime = Math.min(parent.remainingLifetime, this.remainingTime)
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
