import {
  STELLAR_CONFIG as config,
  STELLAR_NPC_STAR_COLOR,
  STELLAR_NPC_STAR_MASSES,
  classifyStellarPlanet,
  stellarAbsorbEnergy,
  stellarBodyRadius,
  stellarCircularSpeed,
  stellarComposition,
  stellarMoonCircularSpeed,
  stellarPlanetMassCap,
  stellarStarRadius,
  type StellarAccretionMode,
  type StellarBodyKind,
  type StellarComposition,
  type StellarHostKind,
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
  hostKind: StellarHostKind
  hostId: number
  orbitTime: number
  composition: StellarComposition
  planetType: string
  trail: { x: number; y: number }[]
}

export interface StellarEffect {
  kind: 'capture' | 'absorb' | 'moon' | 'evolve' | 'merge'
  x: number
  y: number
  age: number
  life: number
  color: string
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
  readonly effects: StellarEffect[] = []
  mode: StellarAccretionMode = 'preserve'
  elapsed = 0
  ended = false
  endReason = ''
  absorbedCount = 0
  notice = ''
  noticeLife = 0
  peakMass: number
  peakMoonCount = 0
  private readonly milestones = new Set<string>()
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
    this.recordMilestones(true)
  }

  get planetCount(): number {
    return this.bodies.filter((body) => body.kind === 'planet' && body.hostKind === 'star' && body.bound).length
  }

  get boundCount(): number {
    return this.bodies.filter((body) => body.bound && body.hostKind === 'star').length
  }

  get moonCount(): number {
    return this.bodies.filter((body) => body.kind === 'moon' && body.bound && body.hostKind === 'planet').length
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
      this.spawnBound(this.star, 'star', 0, Math.cos(angle) * radius, Math.sin(angle) * radius, 36 + index * 8, material, 1)
    }
    const hostPlanet = this.bodies.find((body) => body.kind === 'planet' && body.hostKind === 'star')
    if (hostPlanet) {
      this.spawnMoon(hostPlanet, hostPlanet.radius + 16, 5.5, 'rock', 1)
      this.peakMoonCount = this.moonCount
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
        'npc',
        npcStar.id,
        Math.cos(planetAngle) * orbitRadius,
        Math.sin(planetAngle) * orbitRadius,
        34 + this.random() * 22,
        material,
        planetIndex % 2 === 0 ? 1 : -1,
      )
    }
  }

  private spawnMoon(
    planet: StellarBody,
    orbitRadius: number,
    mass: number,
    material: StellarMaterial,
    direction: number,
  ): void {
    const angle = this.random() * Math.PI * 2
    const relX = Math.cos(angle) * orbitRadius
    const relY = Math.sin(angle) * orbitRadius
    const speed = stellarMoonCircularSpeed(planet.mass, orbitRadius) * direction
    const moon = this.createBody({
      kind: 'moon',
      material,
      mass,
      x: planet.x + relX,
      y: planet.y + relY,
      vx: planet.vx + (-relY / orbitRadius) * speed,
      vy: planet.vy + (relX / orbitRadius) * speed,
      bound: true,
      hostKind: 'planet',
      hostId: planet.id,
    })
    moon.relX = relX
    moon.relY = relY
    moon.relVx = (-relY / orbitRadius) * speed
    moon.relVy = (relX / orbitRadius) * speed
    this.bodies.push(moon)
  }

  private spawnBound(
    host: { x: number; y: number; vx: number; vy: number; mass: number },
    hostKind: StellarHostKind,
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
      hostKind,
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
    hostKind: StellarHostKind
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
      hostKind: options.hostKind,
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
    this.resolveMoonCapture()
    this.resolveAccretion()
    this.clampAllPlanets()
    this.syncBoundWorld()
    this.refreshResources(dt)
    this.updateEnergy(dt)
    this.updateEffects(dt)
    this.peakMass = Math.max(this.peakMass, this.star.mass)
    this.peakMoonCount = Math.max(this.peakMoonCount, this.moonCount)
    this.recordMilestones()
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
      if (!body.bound || body.hostKind === 'planet') {
        continue
      }
      this.integrateBoundBody(body, dt, false)
    }
    for (const body of this.bodies) {
      if (!body.bound || body.hostKind !== 'planet') {
        continue
      }
      this.integrateBoundBody(body, dt, true)
    }
  }

  private integrateBoundBody(body: StellarBody, dt: number, moonOrbit: boolean): void {
    const host = this.hostOf(body)
    if (!host) {
      this.releaseBody(body)
      return
    }
    const acceleration = moonOrbit
      ? this.moonAcceleration(-body.relX, -body.relY, host.mass)
      : this.gravityAcceleration(-body.relX, -body.relY, host.mass)
    body.relVx += acceleration.x * dt
    body.relVy += acceleration.y * dt
    body.relX += body.relVx * dt
    body.relY += body.relVy * dt
    if (body.hostKind === 'star') {
      this.settleBoundOrbit(body, host.mass, config.orbitSettleBlend, false)
      this.tryEvolvePlanet(body)
    }
    if (moonOrbit) {
      this.settleBoundOrbit(body, host.mass, config.moonSettleBlend, true)
      const radius = Math.hypot(body.relX, body.relY)
      const hostBody = this.bodies.find((item) => item.id === body.hostId)
      if (!hostBody || radius > this.moonCaptureRadius(hostBody) * 1.45) {
        this.releaseBody(body)
        return
      }
    }
    body.orbitTime += dt
    body.x = host.x + body.relX
    body.y = host.y + body.relY
    this.rememberTrail(body)
  }

  private moonAcceleration(dx: number, dy: number, mass: number): { x: number; y: number } {
    const r2 = dx * dx + dy * dy + config.moonSoftening
    const distance = Math.sqrt(r2)
    const force = config.gravityConstant * mass / (r2 * distance)
    return { x: dx * force, y: dy * force }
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
        if (this.tryCaptureMoonOnContact(keeper, eaten)) {
          continue
        }
        this.mergeBodies(keeper, eaten)
        this.bodies.splice(this.bodies.indexOf(eaten), 1)
        this.releaseMoonsOf(eaten.id)
        right--
      }
    }
    for (let npcIndex = this.npcStars.length - 1; npcIndex >= 0; npcIndex--) {
      const npcStar = this.npcStars[npcIndex]
      for (let bodyIndex = this.bodies.length - 1; bodyIndex >= 0; bodyIndex--) {
        const body = this.bodies[bodyIndex]
        if (body.hostKind === 'npc' && body.hostId === npcStar.id) {
          continue
        }
        const distance = Math.hypot(body.x - npcStar.x, body.y - npcStar.y)
        if (distance > npcStar.radius + body.radius + config.surfacePadding) {
          continue
        }
        npcStar.mass += body.mass
        npcStar.radius = stellarStarRadius(npcStar.mass)
        this.releaseMoonsOf(body.id)
        this.bodies.splice(bodyIndex, 1)
        this.pushEffect('absorb', body.x, body.y, '#fb7185')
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
    if (first.hostKind === 'star' && first.bound && !(second.hostKind === 'star' && second.bound)) {
      return first
    }
    if (second.hostKind === 'star' && second.bound && !(first.hostKind === 'star' && first.bound)) {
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
    this.clampPlanetMass(keeper)
    keeper.radius = stellarBodyRadius(keeper.mass)
    this.pushEffect('merge', keeper.x, keeper.y, '#fde68a')
    if (keeper.bound && keeper.kind !== 'moon' && keeper.mass >= config.planetMass) {
      keeper.kind = 'planet'
      const host = this.hostOf(keeper)
      keeper.planetType = classifyStellarPlanet(
        keeper.composition,
        keeper.mass,
        Math.hypot(keeper.relX, keeper.relY),
      )
      if (host && keeper.hostKind === 'star') {
        this.settleBoundOrbit(keeper, host.mass, config.captureSettleBlend, false)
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
    this.pushEffect('absorb', npcStar.x, npcStar.y, '#fbbf24')
    this.pushNotice('吞噬了一颗外围恒星')
    for (const body of this.bodies) {
      if (body.hostKind !== 'npc' || body.hostId !== npcStar.id) {
        continue
      }
      this.releaseBody(body)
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
      const foreignBound = body.bound && body.hostKind !== 'star'
      const shouldAbsorb = distance < touch || (!foreignBound && this.mode === 'absorb' && distance < absorbRange)
      if (shouldAbsorb) {
        this.absorbBody(body)
        this.releaseMoonsOf(body.id)
        this.bodies.splice(index, 1)
        continue
      }
      if (foreignBound) {
        continue
      }
      if (!body.bound && this.canBind(body)) {
        this.bindBody(body)
      } else if (body.bound && body.hostKind === 'star' && (distance > config.gravityRange || this.relativeEnergy(body) > 0)) {
        this.releaseBody(body)
      } else if (!body.bound) {
        body.orbitTime = 0
      }
    }
  }

  private canBind(body: StellarBody): boolean {
    if (this.mode !== 'preserve') {
      return false
    }
    if (this.findMoonHost(body)) {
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
    body.hostKind = 'star'
    body.hostId = 0
    body.relX = body.x - this.star.x
    body.relY = body.y - this.star.y
    body.relVx = body.vx - this.star.vx
    body.relVy = body.vy - this.star.vy
    body.orbitTime = 0
    this.settleBoundOrbit(body, this.star.mass, config.captureSettleBlend, false)
    this.pushEffect('capture', body.x, body.y, '#7dd3fc')
    this.pushNotice(body.mass >= config.planetMass ? '捕获了一颗行星' : '捕获了一颗环绕天体')
    if (body.mass >= config.planetMass) {
      body.kind = 'planet'
      this.clampPlanetMass(body)
      body.planetType = classifyStellarPlanet(body.composition, body.mass, Math.hypot(body.relX, body.relY))
    }
  }

  private tryEvolvePlanet(body: StellarBody): void {
    if (body.kind === 'planet' || body.kind === 'moon' || body.orbitTime < config.boundOrbitSeconds || body.mass < config.planetMass) {
      return
    }
    body.kind = 'planet'
    this.clampPlanetMass(body)
    body.planetType = classifyStellarPlanet(body.composition, body.mass, Math.hypot(body.relX, body.relY))
    this.pushEffect('evolve', body.x, body.y, '#93c5fd')
    this.pushNotice('一颗环绕天体演化成了行星')
  }

  private settleBoundOrbit(body: StellarBody, hostMass: number, blend: number, moonOrbit: boolean): void {
    const radius = Math.hypot(body.relX, body.relY)
    if (radius < 1) {
      return
    }
    const circular = moonOrbit ? stellarMoonCircularSpeed(hostMass, radius) : stellarCircularSpeed(hostMass, radius)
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
    this.pushEffect('absorb', body.x, body.y, body.kind === 'planet' ? '#fb923c' : '#fde68a')
    if (body.kind === 'planet' || body.kind === 'moon') {
      this.pushNotice('吸收了一颗行星，能量回升')
    }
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
      hostKind: 'star',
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
    if (body.hostKind === 'npc') {
      return
    }
    body.trail.push({ x: body.x, y: body.y })
    if (body.trail.length > 48) {
      body.trail.shift()
    }
  }

  private resolveMoonCapture(): void {
    for (const body of this.bodies) {
      if (body.bound || body.kind === 'planet' || body.kind === 'moon') {
        continue
      }
      const planet = this.findMoonHost(body)
      if (!planet) {
        continue
      }
      this.bindMoon(body, planet)
    }
  }

  private findMoonHost(body: StellarBody): StellarBody | null {
    let bestPlanet: StellarBody | null = null
    let bestDistance = Number.POSITIVE_INFINITY
    for (const planet of this.bodies) {
      if (planet.kind !== 'planet' || planet.mass < config.moonHostMass) {
        continue
      }
      if (this.moonCountOf(planet.id) >= config.moonMaxCount) {
        continue
      }
      const distance = Math.hypot(body.x - planet.x, body.y - planet.y)
      if (distance < planet.radius + body.radius + 2 || distance > this.moonCaptureRadius(planet)) {
        continue
      }
      const relVx = body.vx - planet.vx
      const relVy = body.vy - planet.vy
      const energy = 0.5 * (relVx * relVx + relVy * relVy)
        - config.gravityConstant * planet.mass / Math.sqrt(distance * distance + config.moonSoftening)
      if (energy >= 18) {
        continue
      }
      if (distance < bestDistance) {
        bestDistance = distance
        bestPlanet = planet
      }
    }
    return bestPlanet
  }

  private tryCaptureMoonOnContact(keeper: StellarBody, eaten: StellarBody): boolean {
    if (keeper.kind !== 'planet' || eaten.kind === 'planet' || eaten.kind === 'moon') {
      return false
    }
    if (keeper.mass < config.moonHostMass || this.moonCountOf(keeper.id) >= config.moonMaxCount) {
      return false
    }
    this.bindMoon(eaten, keeper)
    return true
  }

  private bindMoon(body: StellarBody, planet: StellarBody): void {
    const relX = body.x - planet.x
    const relY = body.y - planet.y
    const radius = Math.max(planet.radius + body.radius + 6, Math.hypot(relX, relY))
    const angle = Math.atan2(relY, relX)
    body.kind = 'moon'
    body.bound = true
    body.hostKind = 'planet'
    body.hostId = planet.id
    body.relX = Math.cos(angle) * radius
    body.relY = Math.sin(angle) * radius
    body.relVx = body.vx - planet.vx
    body.relVy = body.vy - planet.vy
    body.orbitTime = 0
    body.x = planet.x + body.relX
    body.y = planet.y + body.relY
    this.settleBoundOrbit(body, planet.mass, 0.72, true)
    this.pushEffect('moon', body.x, body.y, '#c4b5fd')
    this.pushNotice('行星捕获了一颗卫星')
  }

  private moonCaptureRadius(planet: StellarBody): number {
    return planet.radius * config.moonCaptureScale + config.moonCapturePadding
  }

  private moonCountOf(planetId: number): number {
    return this.bodies.filter((body) => body.kind === 'moon' && body.hostKind === 'planet' && body.hostId === planetId).length
  }

  private clampAllPlanets(): void {
    for (const body of this.bodies) {
      if (body.kind === 'planet') {
        this.clampPlanetMass(body)
      }
    }
  }

  private clampPlanetMass(body: StellarBody): void {
    if (body.kind !== 'planet') {
      return
    }
    const hostMass = body.hostKind === 'npc'
      ? (this.npcStars.find((npcStar) => npcStar.id === body.hostId)?.mass ?? this.star.mass)
      : this.star.mass
    const massCap = stellarPlanetMassCap(hostMass)
    if (body.mass <= massCap) {
      return
    }
    body.mass = massCap
    body.radius = stellarBodyRadius(body.mass)
  }

  private releaseBody(body: StellarBody): void {
    const host = this.hostOf(body)
    body.bound = false
    body.hostKind = 'star'
    body.hostId = 0
    body.orbitTime = 0
    if (body.kind === 'moon') {
      body.kind = body.mass >= config.planetMass ? 'planet' : 'asteroid'
    }
    if (host) {
      body.vx = host.vx + body.relVx
      body.vy = host.vy + body.relVy
    }
  }

  private releaseMoonsOf(planetId: number): void {
    for (const body of this.bodies) {
      if (body.hostKind === 'planet' && body.hostId === planetId) {
        this.releaseBody(body)
      }
    }
  }

  private updateEffects(dt: number): void {
    for (let index = this.effects.length - 1; index >= 0; index--) {
      this.effects[index].age += dt
      if (this.effects[index].age >= this.effects[index].life) {
        this.effects.splice(index, 1)
      }
    }
    if (this.noticeLife > 0) {
      this.noticeLife = Math.max(0, this.noticeLife - dt)
      if (this.noticeLife === 0) {
        this.notice = ''
      }
    }
  }

  private pushEffect(kind: StellarEffect['kind'], x: number, y: number, color: string): void {
    this.effects.push({
      kind,
      x,
      y,
      age: 0,
      life: config.effectLife,
      color,
    })
  }

  private pushNotice(text: string): void {
    this.notice = text
    this.noticeLife = 2.2
  }

  private recordMilestones(silent = false): void {
    if (this.planetCount >= 1) {
      this.unlockMilestone('诞生第一颗行星', silent)
    }
    if (this.moonCount >= 1) {
      this.unlockMilestone('形成第一颗卫星', silent)
    }
    if (this.planetCount >= 5) {
      this.unlockMilestone('拥有五颗行星的星系', silent)
    }
    if (this.star.mass >= 200) {
      this.unlockMilestone('成为成熟恒星', silent)
    }
  }

  private unlockMilestone(text: string, silent = false): void {
    if (this.milestones.has(text)) {
      return
    }
    this.milestones.add(text)
    if (silent) {
      return
    }
    this.pushNotice(text)
    this.pushEffect('evolve', this.star.x, this.star.y, '#fde68a')
  }

  private hostOf(body: StellarBody): { x: number; y: number; vx: number; vy: number; mass: number } | null {
    if (body.hostKind === 'star') {
      return this.star
    }
    if (body.hostKind === 'npc') {
      return this.npcStars.find((npcStar) => npcStar.id === body.hostId) ?? null
    }
    return this.bodies.find((planet) => planet.id === body.hostId) ?? null
  }

  private hostVelocityX(body: StellarBody): number {
    return this.hostOf(body)?.vx ?? this.star.vx
  }

  private hostVelocityY(body: StellarBody): number {
    return this.hostOf(body)?.vy ?? this.star.vy
  }
}
