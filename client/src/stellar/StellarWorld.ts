import {
  STELLAR_CONFIG as config,
  STELLAR_NPC_STAR_COLOR,
  STELLAR_NPC_STAR_MASSES,
  classifyStellarPlanet,
  stellarAbsorbEnergy,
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
  hostId: number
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

export interface StellarNpcStar {
  id: number
  x: number
  y: number
  vx: number
  vy: number
  mass: number
  radius: number
  color: string
}

const MATERIALS: StellarMaterial[] = ['rock', 'ice', 'gas', 'metal']

function hashSeed(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

/** 恒星沙盒模拟：玩家星系、外围恒星系统和外来陨石共同演化。 */
export class StellarWorld {
  readonly star: StellarStar
  readonly bodies: StellarBody[] = []
  readonly npcStars: StellarNpcStar[] = []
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
  private nextNpcId = 1
  private accumulator = 0
  private refreshElapsed = 0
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
    this.seedPlayerSystem()
    this.seedIncomingBodies()
    this.seedNpcSystems()
  }

  get planetCount(): number {
    return this.bodies.filter((body) => body.kind === 'planet' && body.hostId === 0 && body.bound).length
  }

  get boundCount(): number {
    return this.bodies.filter((body) => body.bound && body.hostId === 0).length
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

  private seedPlayerSystem(): void {
    for (let index = 0; index < config.seedPlanetCount; index++) {
      const angle = (index / config.seedPlanetCount) * Math.PI * 2 + 0.35
      const radius = 176 + index * 78
      const material = MATERIALS[index % MATERIALS.length]
      this.spawnBound(this.star, 0, Math.cos(angle) * radius, Math.sin(angle) * radius, 36 + index * 8, material, 1)
    }
  }

  private seedIncomingBodies(): void {
    for (let index = 0; index < 6; index++) {
      this.spawnInboundBody(index % 5 === 0)
    }
  }

  private seedNpcSystems(): void {
    for (let index = 0; index < config.npcSystemCount; index++) {
      this.spawnNpcSystem(index)
    }
  }

  private spawnNpcSystem(presetIndex: number): void {
    const angle = (presetIndex / config.npcSystemCount) * Math.PI * 2 + this.random() * 0.4
    const distance = config.npcSpawnMinRadius + this.random() * (config.npcSpawnMaxRadius - config.npcSpawnMinRadius)
    const mass = STELLAR_NPC_STAR_MASSES[presetIndex % STELLAR_NPC_STAR_MASSES.length] * (0.92 + this.random() * 0.16)
    const npcStar: StellarNpcStar = {
      id: this.nextNpcId++,
      x: this.star.x + Math.cos(angle) * distance,
      y: this.star.y + Math.sin(angle) * distance,
      vx: (this.random() - 0.5) * 8,
      vy: (this.random() - 0.5) * 8,
      mass,
      radius: stellarStarRadius(mass),
      color: STELLAR_NPC_STAR_COLOR[presetIndex % STELLAR_NPC_STAR_COLOR.length],
    }
    this.npcStars.push(npcStar)
    const planetCount = config.npcPlanetMinCount + Math.floor(this.random() * (config.npcPlanetMaxCount - config.npcPlanetMinCount + 1))
    for (let planetIndex = 0; planetIndex < planetCount; planetIndex++) {
      const planetAngle = (planetIndex / planetCount) * Math.PI * 2 + this.random() * 0.3
      const orbitRadius = npcStar.radius + 78 + planetIndex * 46
      const material = MATERIALS[Math.floor(this.random() * MATERIALS.length)]
      this.spawnBound(
        npcStar,
        npcStar.id,
        Math.cos(planetAngle) * orbitRadius,
        Math.sin(planetAngle) * orbitRadius,
        34 + this.random() * 22,
        material,
        planetIndex % 2 === 0 ? 1 : -1,
      )
    }
  }

  private spawnBound(
    host: { x: number; y: number; vx: number; vy: number; mass: number },
    hostId: number,
    relX: number,
    relY: number,
    mass: number,
    material: StellarMaterial,
    direction: number,
  ): void {
    const radius = Math.hypot(relX, relY)
    const speed = stellarCircularSpeed(host.mass, radius) * direction
    const relVx = (-relY / radius) * speed
    const relVy = (relX / radius) * speed
    const body = this.createBody({
      kind: mass >= config.planetMass ? 'planet' : 'asteroid',
      material,
      mass,
      x: host.x + relX,
      y: host.y + relY,
      vx: host.vx + relVx,
      vy: host.vy + relVy,
      bound: true,
      hostId,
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
    hostId: number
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
      hostId: options.hostId,
      orbitTime: 0,
      composition: stellarComposition(options.material),
      planetType: '',
      trail: [],
    }
  }

  private step(dt: number): void {
    this.elapsed += dt
    this.integrateStar(dt)
    this.integrateNpcStars(dt)
    this.integrateBound(dt)
    this.integrateFree(dt)
    this.resolveCollisions()
    this.resolveStarEncounters()
    this.resolveAccretion()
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
    for (const npcStar of this.npcStars) {
      const pull = this.gravityAcceleration(npcStar.x - star.x, npcStar.y - star.y, npcStar.mass * 0.18)
      star.vx += pull.x * dt
      star.vy += pull.y * dt
    }
    const speed = Math.hypot(star.vx, star.vy)
    if (speed > config.maxPlayerSpeed) {
      star.vx = star.vx / speed * config.maxPlayerSpeed
      star.vy = star.vy / speed * config.maxPlayerSpeed
    }
    star.x += star.vx * dt
    star.y += star.vy * dt
  }

  private integrateNpcStars(dt: number): void {
    for (const npcStar of this.npcStars) {
      const pull = this.gravityAcceleration(this.star.x - npcStar.x, this.star.y - npcStar.y, this.star.mass * 0.12)
      npcStar.vx += pull.x * dt
      npcStar.vy += pull.y * dt
      npcStar.vx *= 0.998
      npcStar.vy *= 0.998
      npcStar.x += npcStar.vx * dt
      npcStar.y += npcStar.vy * dt
    }
  }

  private integrateBound(dt: number): void {
    for (const body of this.bodies) {
      if (!body.bound) {
        continue
      }
      const host = this.hostOf(body)
      if (!host) {
        body.bound = false
        body.hostId = 0
        continue
      }
      const acceleration = this.gravityAcceleration(-body.relX, -body.relY, host.mass)
      body.relVx += acceleration.x * dt
      body.relVy += acceleration.y * dt
      body.relX += body.relVx * dt
      body.relY += body.relVy * dt
      if (body.hostId === 0) {
        this.settleBoundOrbit(body, host.mass, config.orbitSettleBlend)
        this.tryEvolvePlanet(body)
      }
      body.orbitTime += dt
      body.x = host.x + body.relX
      body.y = host.y + body.relY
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
      const starDistance = Math.hypot(this.star.x - body.x, this.star.y - body.y)
      if (starDistance <= config.gravityRange + this.star.radius) {
        const starPull = this.gravityAcceleration(this.star.x - body.x, this.star.y - body.y, this.star.mass)
        ax += starPull.x
        ay += starPull.y
      }
      for (const npcStar of this.npcStars) {
        const npcDistance = Math.hypot(npcStar.x - body.x, npcStar.y - body.y)
        if (npcDistance <= config.gravityRange + npcStar.radius) {
          const npcPull = this.gravityAcceleration(npcStar.x - body.x, npcStar.y - body.y, npcStar.mass)
          ax += npcPull.x
          ay += npcPull.y
        }
      }
      for (const planet of this.bodies) {
        if (planet.kind !== 'planet' || planet === body) {
          continue
        }
        const pull = this.gravityAcceleration(planet.x - body.x, planet.y - body.y, planet.mass * 0.22)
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
      const host = this.hostOf(body)
      if (!host) {
        continue
      }
      body.x = host.x + body.relX
      body.y = host.y + body.relY
      body.vx = host.vx + body.relVx
      body.vy = host.vy + body.relVy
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
        const keeper = this.pickCollisionKeeper(first, second)
        const eaten = keeper === first ? second : first
        this.mergeBodies(keeper, eaten)
        this.bodies.splice(this.bodies.indexOf(eaten), 1)
        right--
      }
    }
    for (let npcIndex = this.npcStars.length - 1; npcIndex >= 0; npcIndex--) {
      const npcStar = this.npcStars[npcIndex]
      for (let bodyIndex = this.bodies.length - 1; bodyIndex >= 0; bodyIndex--) {
        const body = this.bodies[bodyIndex]
        if (body.hostId === npcStar.id) {
          continue
        }
        const distance = Math.hypot(body.x - npcStar.x, body.y - npcStar.y)
        if (distance > npcStar.radius + body.radius + config.surfacePadding) {
          continue
        }
        npcStar.mass += body.mass
        npcStar.radius = stellarStarRadius(npcStar.mass)
        this.bodies.splice(bodyIndex, 1)
      }
    }
  }

  private pickCollisionKeeper(first: StellarBody, second: StellarBody): StellarBody {
    if (first.kind === 'planet' && second.kind !== 'planet') {
      return first
    }
    if (second.kind === 'planet' && first.kind !== 'planet') {
      return second
    }
    if (first.hostId === 0 && first.bound && !(second.hostId === 0 && second.bound)) {
      return first
    }
    if (second.hostId === 0 && second.bound && !(first.hostId === 0 && first.bound)) {
      return second
    }
    return first.mass >= second.mass ? first : second
  }

  private mergeBodies(keeper: StellarBody, eaten: StellarBody): void {
    const total = keeper.mass + eaten.mass
    const keepOrbit = keeper.bound && keeper.kind === 'planet' && eaten.kind !== 'planet'
    if (!keepOrbit) {
      keeper.vx = (keeper.vx * keeper.mass + eaten.vx * eaten.mass) / total
      keeper.vy = (keeper.vy * keeper.mass + eaten.vy * eaten.mass) / total
      keeper.relVx = keeper.vx - this.hostVelocityX(keeper)
      keeper.relVy = keeper.vy - this.hostVelocityY(keeper)
    }
    for (const key of Object.keys(keeper.composition) as (keyof StellarComposition)[]) {
      keeper.composition[key] = (keeper.composition[key] * keeper.mass + eaten.composition[key] * eaten.mass) / total
    }
    keeper.mass = total
    keeper.radius = stellarBodyRadius(total)
    if (keeper.bound && keeper.mass >= config.planetMass) {
      keeper.kind = 'planet'
      const host = this.hostOf(keeper)
      keeper.planetType = classifyStellarPlanet(
        keeper.composition,
        keeper.mass,
        Math.hypot(keeper.relX, keeper.relY),
      )
      if (host && keeper.hostId === 0) {
        this.settleBoundOrbit(keeper, host.mass, config.captureSettleBlend)
      }
    }
  }

  private resolveStarEncounters(): void {
    for (let index = this.npcStars.length - 1; index >= 0; index--) {
      const npcStar = this.npcStars[index]
      const distance = Math.hypot(npcStar.x - this.star.x, npcStar.y - this.star.y)
      if (distance > this.star.radius + npcStar.radius + config.starAbsorbPadding) {
        continue
      }
      if (this.star.mass >= npcStar.mass) {
        this.absorbNpcStar(npcStar)
        this.npcStars.splice(index, 1)
      } else {
        this.ended = true
        this.endReason = '被更大质量的恒星吞噬，成为对方星系的一部分'
        return
      }
    }
    while (this.npcStars.length < config.npcSystemCount) {
      this.spawnNpcSystem(this.npcStars.length + Math.floor(this.random() * 4))
    }
  }

  private absorbNpcStar(npcStar: StellarNpcStar): void {
    this.star.mass += npcStar.mass
    this.star.radius = stellarStarRadius(this.star.mass)
    this.star.energy = Math.min(100, this.star.energy + stellarAbsorbEnergy('star', 'gas', npcStar.mass))
    this.absorbedCount++
    for (const body of this.bodies) {
      if (body.hostId !== npcStar.id) {
        continue
      }
      body.bound = false
      body.hostId = 0
      body.orbitTime = 0
      body.vx = npcStar.vx + body.relVx
      body.vy = npcStar.vy + body.relVy
    }
  }

  private resolveAccretion(): void {
    for (let index = this.bodies.length - 1; index >= 0; index--) {
      const body = this.bodies[index]
      const distance = Math.hypot(body.x - this.star.x, body.y - this.star.y)
      const touch = this.star.radius + body.radius + config.surfacePadding
      const absorbRange = this.star.radius + body.radius + config.accretionRange
      const foreignBound = body.bound && body.hostId !== 0
      const shouldAbsorb = distance < touch || (!foreignBound && this.mode === 'absorb' && distance < absorbRange)
      if (shouldAbsorb) {
        this.absorbBody(body)
        this.bodies.splice(index, 1)
        continue
      }
      if (foreignBound) {
        continue
      }
      if (!body.bound && this.canBind(body)) {
        this.bindBody(body)
      } else if (body.bound && body.hostId === 0 && (distance > config.gravityRange || this.relativeEnergy(body) > 0)) {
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
    if (Math.abs(angular) < radius * stellarCircularSpeed(this.star.mass, radius) * 0.28) {
      return false
    }
    return true
  }

  private bindBody(body: StellarBody): void {
    body.bound = true
    body.hostId = 0
    body.relX = body.x - this.star.x
    body.relY = body.y - this.star.y
    body.relVx = body.vx - this.star.vx
    body.relVy = body.vy - this.star.vy
    body.orbitTime = 0
    this.settleBoundOrbit(body, this.star.mass, config.captureSettleBlend)
    if (body.mass >= config.planetMass) {
      body.kind = 'planet'
      body.planetType = classifyStellarPlanet(body.composition, body.mass, Math.hypot(body.relX, body.relY))
    }
  }

  private tryEvolvePlanet(body: StellarBody): void {
    if (body.kind === 'planet' || body.orbitTime < config.boundOrbitSeconds || body.mass < config.planetMass) {
      return
    }
    body.kind = 'planet'
    body.planetType = classifyStellarPlanet(body.composition, body.mass, Math.hypot(body.relX, body.relY))
  }

  private settleBoundOrbit(body: StellarBody, hostMass: number, blend: number): void {
    const radius = Math.hypot(body.relX, body.relY)
    if (radius < 1) {
      return
    }
    const circular = stellarCircularSpeed(hostMass, radius)
    const angular = body.relX * body.relVy - body.relY * body.relVx
    const direction = angular >= 0 ? 1 : -1
    const targetVx = (-body.relY / radius) * circular * direction
    const targetVy = (body.relX / radius) * circular * direction
    body.relVx = body.relVx * (1 - blend) + targetVx * blend
    body.relVy = body.relVy * (1 - blend) + targetVy * blend
  }

  private relativeEnergy(body: StellarBody): number {
    const radius = Math.hypot(body.relX, body.relY)
    return 0.5 * (body.relVx * body.relVx + body.relVy * body.relVy)
      - config.gravityConstant * this.star.mass / Math.sqrt(radius * radius + config.softening)
  }

  private absorbBody(body: StellarBody): void {
    this.star.mass += body.mass
    this.star.radius = stellarStarRadius(this.star.mass)
    this.star.energy = Math.min(100, this.star.energy + stellarAbsorbEnergy(body.kind, body.material, body.mass))
    this.absorbedCount++
  }

  private refreshResources(dt: number): void {
    this.cullDistantBodies()
    this.refreshElapsed += dt
    if (this.refreshElapsed < config.refreshInterval) {
      return
    }
    this.refreshElapsed = 0
    const freeCount = this.bodies.filter((body) => !body.bound).length
    if (this.nearbyFreeCount >= config.nearbyFreeTarget || freeCount >= config.maxFreeBodies) {
      return
    }
    this.spawnInboundBody(this.random() < config.inboundPlanetChance)
  }

  private spawnInboundBody(asPlanet: boolean): void {
    const angle = this.spawnAngle()
    const distance = config.inboundSpawnMinRadius + this.random() * (config.inboundSpawnMaxRadius - config.inboundSpawnMinRadius)
    const material = MATERIALS[Math.floor(this.random() * MATERIALS.length)]
    const mass = asPlanet ? config.planetMass + 6 + this.random() * 24 : 4 + this.random() * 12
    const inboundSpeed = config.inboundSpeedMin + this.random() * (config.inboundSpeedMax - config.inboundSpeedMin)
    const tangent = (this.random() - 0.5) * 22
    const dirX = Math.cos(angle)
    const dirY = Math.sin(angle)
    this.bodies.push(this.createBody({
      kind: asPlanet ? 'planet' : 'asteroid',
      material,
      mass,
      x: this.star.x + dirX * distance,
      y: this.star.y + dirY * distance,
      vx: this.star.vx - dirX * inboundSpeed - dirY * tangent,
      vy: this.star.vy - dirY * inboundSpeed + dirX * tangent,
      bound: false,
      hostId: 0,
    }))
    const spawned = this.bodies[this.bodies.length - 1]
    if (spawned.kind === 'planet') {
      spawned.planetType = classifyStellarPlanet(spawned.composition, spawned.mass, distance)
    }
  }

  private spawnAngle(): number {
    const speed = Math.hypot(this.star.vx, this.star.vy)
    if (speed < 24) {
      return this.random() * Math.PI * 2
    }
    const heading = Math.atan2(this.star.vy, this.star.vx)
    return heading + (this.random() - 0.5) * 2.2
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
    const drain = config.baseDrain + this.star.mass * config.massDrain + thrustCost + speed * 0.00025
    this.star.energy = Math.max(0, this.star.energy - drain * dt)
    this.star.activity = Math.max(5, Math.min(100, 35 + this.star.mass * 0.04))
  }

  private rememberTrail(body: StellarBody): void {
    if (body.hostId !== 0) {
      return
    }
    body.trail.push({ x: body.x, y: body.y })
    if (body.trail.length > 48) {
      body.trail.shift()
    }
  }

  private hostOf(body: StellarBody): { x: number; y: number; vx: number; vy: number; mass: number } | null {
    if (body.hostId === 0) {
      return this.star
    }
    return this.npcStars.find((npcStar) => npcStar.id === body.hostId) ?? null
  }

  private hostVelocityX(body: StellarBody): number {
    return this.hostOf(body)?.vx ?? this.star.vx
  }

  private hostVelocityY(body: StellarBody): number {
    return this.hostOf(body)?.vy ?? this.star.vy
  }
}
