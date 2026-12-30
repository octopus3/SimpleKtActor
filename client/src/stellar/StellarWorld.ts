import {
  STELLAR_CONFIG as config,
  STELLAR_MATERIAL_GAIN,
  classifyStellarPlanet,
  stellarBodyRadius,
  stellarCircularSpeed,
  stellarComposition,
  stellarStarRadius,
  type StellarAccretionMode,
  type StellarBodyKind,
  type StellarComposition,
  type StellarMaterial,
} from './stellarConfig'

export interface StellarBody {
  id: number
  kind: StellarBodyKind
  material: StellarMaterial
  mass: number
  radius: number
  x: number
  y: number
  vx: number
  vy: number
  relX: number
  relY: number
  relVx: number
  relVy: number
  bound: boolean
  orbitTime: number
  composition: StellarComposition
  planetType: string
  trail: { x: number; y: number }[]
}

export interface StellarStar {
  x: number
  y: number
  vx: number
  vy: number
  mass: number
  radius: number
  energy: number
  activity: number
}

const MATERIALS: StellarMaterial[] = ['rock', 'ice', 'gas', 'metal']

function hashSeed(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

/** 恒星沙盒模拟：绑定天体在恒星坐标系中积分，恒星移动时整组轨道一起带走。 */
export class StellarWorld {
  readonly star: StellarStar
  readonly bodies: StellarBody[] = []
  mode: StellarAccretionMode = 'preserve'
  elapsed = 0
  ended = false
  endReason = ''
  absorbedCount = 0
  peakMass: number
  targetX = 0
  targetY = 0
  thrusting = false
  braking = false
  private nextId = 1
  private accumulator = 0
  private refreshElapsed = 0
  private planetElapsed = 0
  private readonly random: () => number

  constructor(seed = 1) {
    this.random = hashSeed(seed)
    const mass = config.starMass
    this.star = {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      mass,
      radius: stellarStarRadius(mass),
      energy: config.starEnergy,
      activity: 50,
    }
    this.peakMass = mass
    this.seedSystem()
  }

  get planetCount(): number {
    return this.bodies.filter((body) => body.kind === 'planet').length
  }

  get boundCount(): number {
    return this.bodies.filter((body) => body.bound).length
  }

  get nearbyFreeCount(): number {
    return this.bodies.filter((body) => !body.bound && this.distanceToStar(body) <= config.nearbyRadius).length
  }

  update(frameTime: number): void {
    if (this.ended) {
      return
    }
    this.accumulator += Math.min(frameTime, config.maxFrameTime)
    while (this.accumulator >= config.fixedStep) {
      this.step(config.fixedStep)
      this.accumulator -= config.fixedStep
    }
  }

  private seedSystem(): void {
    for (let index = 0; index < config.seedOrbitCount; index++) {
      const angle = (index / config.seedOrbitCount) * Math.PI * 2 + this.random() * 0.2
      const radius = 170 + (index % 4) * 78
      const material = MATERIALS[index % MATERIALS.length]
      const mass = index % 5 === 0 ? 34 : 8 + (index % 7)
      this.spawnBound(Math.cos(angle) * radius, Math.sin(angle) * radius, mass, material, index % 2 === 0 ? 1 : -1)
    }
    for (let index = 0; index < config.seedDriftCount; index++) {
      const angle = this.random() * Math.PI * 2
      const distance = 280 + this.random() * 980
      const material = MATERIALS[Math.floor(this.random() * MATERIALS.length)]
      const mass = 4 + this.random() * 12
      const speed = 8 + this.random() * 22
      this.bodies.push(this.createBody({
        kind: 'asteroid',
        material,
        mass,
        x: Math.cos(angle) * distance,
        y: Math.sin(angle) * distance,
        vx: -Math.sin(angle) * speed,
        vy: Math.cos(angle) * speed,
        bound: false,
      }))
    }
    this.spawnFreePlanet()
    this.spawnFreePlanet()
  }

  private spawnBound(relX: number, relY: number, mass: number, material: StellarMaterial, direction: number): void {
    const radius = Math.hypot(relX, relY)
    const speed = stellarCircularSpeed(this.star.mass, radius) * direction
    const relVx = (-relY / radius) * speed
    const relVy = (relX / radius) * speed
    const body = this.createBody({
      kind: mass >= config.planetMass ? 'planet' : 'asteroid',
      material,
      mass,
      x: this.star.x + relX,
      y: this.star.y + relY,
      vx: this.star.vx + relVx,
      vy: this.star.vy + relVy,
      bound: true,
    })
    body.relX = relX
    body.relY = relY
    body.relVx = relVx
    body.relVy = relVy
    if (body.kind === 'planet') {
      body.planetType = classifyStellarPlanet(body.composition, body.mass, radius)
    }
    this.bodies.push(body)
  }

  private createBody(options: {
    kind: StellarBodyKind
    material: StellarMaterial
    mass: number
    x: number
    y: number
    vx: number
    vy: number
    bound: boolean
  }): StellarBody {
    return {
      id: this.nextId++,
      kind: options.kind,
      material: options.material,
      mass: options.mass,
      radius: stellarBodyRadius(options.mass),
      x: options.x,
      y: options.y,
      vx: options.vx,
      vy: options.vy,
      relX: options.x - this.star.x,
      relY: options.y - this.star.y,
      relVx: options.vx - this.star.vx,
      relVy: options.vy - this.star.vy,
      bound: options.bound,
      orbitTime: 0,
      composition: stellarComposition(options.material),
      planetType: '',
      trail: [],
    }
  }

  private step(dt: number): void {
    this.elapsed += dt
    this.integrateStar(dt)
    this.integrateBound(dt)
    this.integrateFree(dt)
    this.resolveCollisions()
    this.resolveAccretion(dt)
    this.syncBoundWorld()
    this.refreshResources(dt)
    this.updateEnergy(dt)
    this.peakMass = Math.max(this.peakMass, this.star.mass)
    if (this.star.energy <= 0) {
      this.ended = true
      this.endReason = this.star.mass >= config.collapseMass
        ? '恒星燃料耗尽，核心引力坍缩为黑洞'
        : '恒星能量耗尽，最终熄灭'
    }
  }

  private integrateStar(dt: number): void {
    const star = this.star
    if (this.thrusting && star.energy > 0) {
      const dx = this.targetX - star.x
      const dy = this.targetY - star.y
      const length = Math.hypot(dx, dy) || 1
      star.vx += (dx / length) * config.playerThrust * dt
      star.vy += (dy / length) * config.playerThrust * dt
    }
    if (this.braking) {
      const speed = Math.hypot(star.vx, star.vy)
      if (speed > 0.1) {
        const brake = Math.min(speed, config.playerBrake * dt)
        star.vx -= (star.vx / speed) * brake
        star.vy -= (star.vy / speed) * brake
      }
    }
    const speed = Math.hypot(star.vx, star.vy)
    if (speed > config.maxPlayerSpeed) {
      star.vx = star.vx / speed * config.maxPlayerSpeed
      star.vy = star.vy / speed * config.maxPlayerSpeed
    }
    star.x += star.vx * dt
    star.y += star.vy * dt
  }

  private integrateBound(dt: number): void {
    for (const body of this.bodies) {
      if (!body.bound) {
        continue
      }
      const acceleration = this.gravityAcceleration(-body.relX, -body.relY, this.star.mass)
      body.relVx += acceleration.x * dt
      body.relVy += acceleration.y * dt
      body.relX += body.relVx * dt
      body.relY += body.relVy * dt
      body.orbitTime += dt
      body.x = this.star.x + body.relX
      body.y = this.star.y + body.relY
      this.rememberTrail(body)
    }
  }

  private integrateFree(dt: number): void {
    for (const body of this.bodies) {
      if (body.bound) {
        continue
      }
      let ax = 0
      let ay = 0
      const starPull = this.gravityAcceleration(this.star.x - body.x, this.star.y - body.y, this.star.mass)
      const starDistance = Math.hypot(this.star.x - body.x, this.star.y - body.y)
      if (starDistance <= config.gravityRange + this.star.radius) {
        ax += starPull.x
        ay += starPull.y
      }
      for (const planet of this.bodies) {
        if (planet.kind !== 'planet' || planet === body) {
          continue
        }
        const pull = this.gravityAcceleration(planet.x - body.x, planet.y - body.y, planet.mass * 0.35)
        ax += pull.x
        ay += pull.y
      }
      const accel = Math.hypot(ax, ay)
      if (accel > config.maxAcceleration) {
        ax = ax / accel * config.maxAcceleration
        ay = ay / accel * config.maxAcceleration
      }
      body.vx += ax * dt
      body.vy += ay * dt
      body.x += body.vx * dt
      body.y += body.vy * dt
    }
  }

  private gravityAcceleration(dx: number, dy: number, mass: number): { x: number; y: number } {
    const r2 = dx * dx + dy * dy + config.softening
    const distance = Math.sqrt(r2)
    const force = config.gravityConstant * mass / (r2 * distance)
    let ax = dx * force
    let ay = dy * force
    const accel = Math.hypot(ax, ay)
    if (accel > config.maxAcceleration) {
      ax = ax / accel * config.maxAcceleration
      ay = ay / accel * config.maxAcceleration
    }
    return { x: ax, y: ay }
  }

  private syncBoundWorld(): void {
    for (const body of this.bodies) {
      if (!body.bound) {
        continue
      }
      body.x = this.star.x + body.relX
      body.y = this.star.y + body.relY
      body.vx = this.star.vx + body.relVx
      body.vy = this.star.vy + body.relVy
    }
  }

  private resolveCollisions(): void {
    for (let left = 0; left < this.bodies.length; left++) {
      const first = this.bodies[left]
      for (let right = left + 1; right < this.bodies.length; right++) {
        const second = this.bodies[right]
        const distance = Math.hypot(first.x - second.x, first.y - second.y)
        if (distance > first.radius + second.radius) {
          continue
        }
        const keeper = first.kind === 'planet' || first.mass >= second.mass ? first : second
        const eaten = keeper === first ? second : first
        this.mergeBodies(keeper, eaten)
        this.bodies.splice(this.bodies.indexOf(eaten), 1)
        right--
      }
    }
  }

  private mergeBodies(keeper: StellarBody, eaten: StellarBody): void {
    const total = keeper.mass + eaten.mass
    keeper.vx = (keeper.vx * keeper.mass + eaten.vx * eaten.mass) / total
    keeper.vy = (keeper.vy * keeper.mass + eaten.vy * eaten.mass) / total
    keeper.relVx = keeper.vx - this.star.vx
    keeper.relVy = keeper.vy - this.star.vy
    for (const key of Object.keys(keeper.composition) as (keyof StellarComposition)[]) {
      keeper.composition[key] = (keeper.composition[key] * keeper.mass + eaten.composition[key] * eaten.mass) / total
    }
    keeper.mass = total
    keeper.radius = stellarBodyRadius(total)
    if (keeper.bound && keeper.mass >= config.planetMass) {
      keeper.kind = 'planet'
      keeper.planetType = classifyStellarPlanet(keeper.composition, keeper.mass, Math.hypot(keeper.relX, keeper.relY))
    }
  }

  private resolveAccretion(dt: number): void {
    for (let index = this.bodies.length - 1; index >= 0; index--) {
      const body = this.bodies[index]
      const distance = Math.hypot(body.x - this.star.x, body.y - this.star.y)
      const touch = this.star.radius + body.radius + config.surfacePadding
      const absorbRange = this.star.radius + body.radius + config.accretionRange
      const shouldAbsorb = distance < touch || (this.mode === 'absorb' && distance < absorbRange)
      if (shouldAbsorb) {
        this.absorbBody(body)
        this.bodies.splice(index, 1)
        continue
      }
      if (!body.bound && this.canBind(body)) {
        this.bindBody(body)
      } else if (body.bound && (distance > config.gravityRange || this.relativeEnergy(body) > 0)) {
        body.bound = false
        body.orbitTime = 0
      } else if (!body.bound) {
        body.orbitTime = 0
      }
    }
  }

  private canBind(body: StellarBody): boolean {
    if (this.mode !== 'preserve') {
      return false
    }
    const relX = body.x - this.star.x
    const relY = body.y - this.star.y
    const radius = Math.hypot(relX, relY)
    if (radius < this.star.radius + body.radius + config.accretionRange || radius > config.captureRange) {
      return false
    }
    const relVx = body.vx - this.star.vx
    const relVy = body.vy - this.star.vy
    const energy = 0.5 * (relVx * relVx + relVy * relVy) - config.gravityConstant * this.star.mass / Math.sqrt(radius * radius + config.softening)
    if (energy >= 0) {
      return false
    }
    const angular = relX * relVy - relY * relVx
    if (Math.abs(angular) < radius * stellarCircularSpeed(this.star.mass, radius) * 0.35) {
      return false
    }
    return true
  }

  private bindBody(body: StellarBody): void {
    body.bound = true
    body.relX = body.x - this.star.x
    body.relY = body.y - this.star.y
    body.relVx = body.vx - this.star.vx
    body.relVy = body.vy - this.star.vy
    body.orbitTime = 0
    if (body.mass >= config.planetMass) {
      body.kind = 'planet'
      body.planetType = classifyStellarPlanet(body.composition, body.mass, Math.hypot(body.relX, body.relY))
    }
  }

  private relativeEnergy(body: StellarBody): number {
    const radius = Math.hypot(body.relX, body.relY)
    return 0.5 * (body.relVx * body.relVx + body.relVy * body.relVy)
      - config.gravityConstant * this.star.mass / Math.sqrt(radius * radius + config.softening)
  }

  private absorbBody(body: StellarBody): void {
    this.star.mass += body.mass
    this.star.radius = stellarStarRadius(this.star.mass)
    this.star.energy = Math.min(100, this.star.energy + (STELLAR_MATERIAL_GAIN[body.material] ?? 2))
    this.absorbedCount++
  }

  private refreshResources(dt: number): void {
    this.cullDistantBodies()
    this.refreshElapsed += dt
    this.planetElapsed += dt
    if (this.refreshElapsed >= config.refreshInterval) {
      this.refreshElapsed = 0
      let missing = config.nearbyFreeTarget - this.nearbyFreeCount
      const freeCount = this.bodies.filter((body) => !body.bound).length
      missing = Math.min(missing, config.maxFreeBodies - freeCount, 8)
      for (let index = 0; index < missing; index++) {
        this.spawnDrift()
      }
    }
    if (this.planetElapsed >= config.planetSpawnInterval) {
      this.planetElapsed = 0
      const nearbyPlanets = this.bodies.filter((body) => (
        !body.bound && body.mass >= config.planetMass && this.distanceToStar(body) <= config.nearbyRadius
      )).length
      if (nearbyPlanets < config.nearbyPlanetTarget) {
        this.spawnFreePlanet()
      }
    }
  }

  private spawnDrift(): void {
    const angle = this.spawnAngle()
    const distance = config.spawnMinRadius + this.random() * (config.spawnMaxRadius - config.spawnMinRadius)
    const material = MATERIALS[Math.floor(this.random() * MATERIALS.length)]
    const mass = 4 + this.random() * 14
    const radius = distance
    const circular = stellarCircularSpeed(this.star.mass, radius)
    const tangent = (this.random() < 0.5 ? -1 : 1) * circular * (0.45 + this.random() * 0.5)
    const inward = (this.random() - 0.5) * 16
    this.bodies.push(this.createBody({
      kind: 'asteroid',
      material,
      mass,
      x: this.star.x + Math.cos(angle) * distance,
      y: this.star.y + Math.sin(angle) * distance,
      vx: this.star.vx + Math.cos(angle) * inward - Math.sin(angle) * tangent,
      vy: this.star.vy + Math.sin(angle) * inward + Math.cos(angle) * tangent,
      bound: false,
    }))
  }

  private spawnFreePlanet(): void {
    const angle = this.spawnAngle()
    const distance = 380 + this.random() * 220
    const material = MATERIALS[Math.floor(this.random() * MATERIALS.length)]
    const mass = config.planetMass + 8 + this.random() * 28
    const direction = this.random() < 0.5 ? -1 : 1
    const speed = stellarCircularSpeed(this.star.mass, distance) * direction * (0.86 + this.random() * 0.16)
    this.bodies.push(this.createBody({
      kind: 'asteroid',
      material,
      mass,
      x: this.star.x + Math.cos(angle) * distance,
      y: this.star.y + Math.sin(angle) * distance,
      vx: this.star.vx - Math.sin(angle) * speed,
      vy: this.star.vy + Math.cos(angle) * speed,
      bound: false,
    }))
  }

  private spawnAngle(): number {
    const speed = Math.hypot(this.star.vx, this.star.vy)
    if (speed < 24) {
      return this.random() * Math.PI * 2
    }
    const heading = Math.atan2(this.star.vy, this.star.vx)
    return heading + (this.random() - 0.5) * 1.8
  }

  private cullDistantBodies(): void {
    for (let index = this.bodies.length - 1; index >= 0; index--) {
      const body = this.bodies[index]
      if (!body.bound && this.distanceToStar(body) > config.despawnRadius) {
        this.bodies.splice(index, 1)
      }
    }
  }

  private distanceToStar(body: StellarBody): number {
    return Math.hypot(body.x - this.star.x, body.y - this.star.y)
  }

  private updateEnergy(dt: number): void {
    const speed = Math.hypot(this.star.vx, this.star.vy)
    const thrustCost = this.thrusting ? config.thrustDrain : 0
    const drain = config.baseDrain + this.star.mass * config.massDrain + thrustCost + speed * 0.0005
    this.star.energy = Math.max(0, this.star.energy - drain * dt)
    this.star.activity = Math.max(5, Math.min(100, 35 + this.star.mass * 0.04))
  }

  private rememberTrail(body: StellarBody): void {
    body.trail.push({ x: body.x, y: body.y })
    if (body.trail.length > 48) {
      body.trail.shift()
    }
  }
}
