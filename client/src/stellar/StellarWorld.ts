import {
  STELLAR_CONFIG as config,
  STELLAR_NPC_STAR_COLOR,
  STELLAR_NPC_STAR_MASSES,
  classifyStellarPlanet,
  stellarAbsorbEnergy,
  stellarBodyRadius,
  stellarCaptureRange,
  stellarCircularSpeed,
  stellarComposition,
  stellarGravityRange,
  stellarMoonCircularSpeed,
  stellarOrbitControl,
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
  orbitRadius: number
  orbitAngle: number
  orbitDir: number
  interactCooldown: number
  composition: StellarComposition
  planetType: string
  trail: { x: number; y: number }[]
}

export interface StellarFloatText {
  text: string
  x: number
  y: number
  age: number
  life: number
  color: string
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
  readonly floatTexts: StellarFloatText[] = []
  mode: StellarAccretionMode = 'preserve'
  harvestPulseCooldown = 0
  resourceTideCooldown = 0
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
    return this.outerFreeCount
  }

  get outerFreeCount(): number {
    const inner = this.captureRange
    const outer = Math.max(config.nearbyRadius, this.captureRange + config.inboundPadding + config.inboundWidth)
    return this.bodies.filter((body) => {
      if (body.bound) {
        return false
      }
      const distance = this.distanceToStar(body)
      return distance > inner && distance <= outer
    }).length
  }

  get captureRange(): number {
    return stellarCaptureRange(this.star.mass, this.star.radius)
  }

  get gravityRange(): number {
    return stellarGravityRange(this.star.mass, this.star.radius)
  }

  get skillsUnlocked(): boolean {
    return this.star.mass >= config.skillUnlockMass
  }

  get systemWealth(): number {
    let wealth = 0
    for (const body of this.bodies) {
      if (!body.bound) {
        continue
      }
      if (body.hostKind === 'star' || body.hostKind === 'planet') {
        const hostPlanet = body.hostKind === 'planet'
          ? this.bodies.find((item) => item.id === body.hostId)
          : undefined
        if (body.hostKind === 'star' || hostPlanet?.hostKind === 'star') {
          wealth += body.mass
        }
      }
    }
    return wealth
  }

  activateHarvestPulse(): void {
    if (this.ended || !this.skillsUnlocked || this.harvestPulseCooldown > 0) {
      return
    }
    let absorbed = 0
    for (let index = this.bodies.length - 1; index >= 0; index--) {
      const body = this.bodies[index]
      if (body.bound || body.kind === 'planet' || body.kind === 'moon' || this.distanceToStar(body) > Math.max(config.harvestPulseRange, this.captureRange + 80)) {
        continue
      }
      this.absorbBody(body)
      this.bodies.splice(index, 1)
      absorbed++
    }
    this.pushEffect('absorb', this.star.x, this.star.y, '#fde68a')
    this.harvestPulseCooldown = config.harvestPulseCooldown
    this.pushNotice(absorbed > 0 ? `急速吸收了 ${absorbed} 颗陨石` : '附近没有可吸收的陨石')
    this.pushFloatText(absorbed > 0 ? '急速吸收' : '范围内无陨石', this.star.x, this.star.y - this.star.radius - 18, '#fde68a')
  }

  activateResourceTide(): void {
    if (this.ended || !this.skillsUnlocked || this.resourceTideCooldown > 0) {
      return
    }
    for (let index = 0; index < config.resourceTideCount; index++) {
      this.spawnInboundBody(index % 4 === 0)
    }
    this.resourceTideCooldown = config.resourceTideCooldown
    this.pushNotice('外围资源潮汐到来')
    this.pushFloatText('资源潮汐', this.star.x, this.star.y - this.star.radius - 18, '#7dd3fc')
    this.pushEffect('capture', this.star.x, this.star.y, '#7dd3fc')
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
    for (let index = 0; index < 22; index++) {
      if (index % 3 !== 2) {
        this.spawnBeltAsteroid()
      } else {
        this.spawnInboundBody(index % 6 === 0)
      }
    }
  }

  private seedNpcSystems(): void {
    for (let index = 0; index < config.npcSystemCount; index++) {
      this.spawnNpcSystem(index)
    }
  }

  private spawnNpcSystem(presetIndex: number): void {
    const angle = (presetIndex / config.npcSystemCount) * Math.PI * 2 + this.random() * 0.4
    const spawnMinRadius = this.captureRange + config.npcSpawnPadding
    const distance = spawnMinRadius + this.random() * config.npcSpawnWidth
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
    this.lockOrbit(moon)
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
    this.lockOrbit(body)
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
      orbitRadius: 0,
      orbitAngle: 0,
      orbitDir: 1,
      interactCooldown: 0,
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
    this.resolvePlanetHarvest()
    this.resolveAccretion()
    this.clampAllPlanets()
    this.syncBoundWorld()
    this.refreshResources(dt)
    this.updateEnergy(dt)
    this.updateEffects(dt)
    this.tickInteractCooldowns(dt)
    this.harvestPulseCooldown = Math.max(0, this.harvestPulseCooldown - dt)
    this.resourceTideCooldown = Math.max(0, this.resourceTideCooldown - dt)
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
    if (body.orbitRadius <= 0) {
      this.lockOrbit(body)
    }
    const circular = moonOrbit
      ? stellarMoonCircularSpeed(host.mass, body.orbitRadius)
      : stellarCircularSpeed(host.mass, body.orbitRadius)
    body.orbitAngle += body.orbitDir * (circular / Math.max(1, body.orbitRadius)) * dt
    body.relX = Math.cos(body.orbitAngle) * body.orbitRadius
    body.relY = Math.sin(body.orbitAngle) * body.orbitRadius
    body.relVx = -Math.sin(body.orbitAngle) * circular * body.orbitDir
    body.relVy = Math.cos(body.orbitAngle) * circular * body.orbitDir
    if (body.hostKind === 'star') {
      this.tryEvolvePlanet(body)
    }
    if (moonOrbit) {
      const hostBody = this.bodies.find((item) => item.id === body.hostId)
      if (!hostBody) {
        this.releaseBody(body)
        return
      }
      body.orbitRadius = Math.max(body.orbitRadius, hostBody.radius + body.radius + 6)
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
      if (starDistance <= this.gravityRange + this.star.radius) {
        const starPull = this.gravityAcceleration(this.star.x - body.x, this.star.y - body.y, this.star.mass)
        ax += starPull.x
        ay += starPull.y
      }
      for (const npcStar of this.npcStars) {
        const npcDistance = Math.hypot(npcStar.x - body.x, npcStar.y - body.y)
        if (npcDistance <= stellarGravityRange(npcStar.mass, npcStar.radius) + npcStar.radius) {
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
        if (this.sameLockedSystem(first, second)) {
          continue
        }
        if (this.tryKnockBoundOrbit(first, second)) {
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
    if (keeper.kind === 'planet' && eaten.kind === 'planet') {
      this.pushNotice('两颗行星相撞并合并')
      this.pushFloatText('行星合并', keeper.x, keeper.y - keeper.radius - 8, '#fde68a')
    }
    if (keeper.bound && keeper.kind !== 'moon' && keeper.mass >= config.planetMass) {
      keeper.kind = 'planet'
      const host = this.hostOf(keeper)
      keeper.planetType = classifyStellarPlanet(
        keeper.composition,
        keeper.mass,
        Math.hypot(keeper.relX, keeper.relY),
      )
      if (host && (keeper.hostKind === 'star' || keeper.hostKind === 'npc' || keeper.hostKind === 'planet')) {
        this.lockOrbit(keeper)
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
      const ownedBound = body.bound && (body.hostKind === 'star' || body.hostKind === 'planet')
      const npcPlanet = body.bound && body.hostKind === 'npc'
      const hitStar = distance < touch
      const shouldAbsorb = hitStar
        || (!ownedBound && !body.bound && this.mode === 'absorb' && distance < absorbRange)
      if (shouldAbsorb) {
        this.absorbBody(body)
        this.releaseMoonsOf(body.id)
        this.bodies.splice(index, 1)
        continue
      }
      if (ownedBound || npcPlanet) {
        continue
      }
      if (!body.bound && body.interactCooldown <= 0 && this.canBind(body)) {
        this.bindBody(body)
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
    if (this.starBoundCount() >= config.maxStarBoundCount) {
      return false
    }
    const relX = body.x - this.star.x
    const relY = body.y - this.star.y
    const radius = Math.hypot(relX, relY)
    if (radius < this.star.radius + body.radius + config.accretionRange || radius > this.captureRange) {
      return false
    }
    if (this.snapCaptureRadius(radius) > this.captureRange) {
      return false
    }
    const relVx = body.vx - this.star.vx
    const relVy = body.vy - this.star.vy
    const relSpeed = Math.hypot(relVx, relVy)
    const circular = stellarCircularSpeed(this.star.mass, radius)
    if (relSpeed < circular * config.captureSpeedMinRatio || relSpeed > circular * config.captureSpeedMaxRatio) {
      return false
    }
    const angular = relX * relVy - relY * relVx
    const tangentSpeed = Math.abs(angular) / Math.max(1, radius)
    if (tangentSpeed < circular * config.captureTangentMinRatio) {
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
    const minRadius = this.star.radius + body.radius + config.accretionRange + 12
    const currentRadius = Math.hypot(body.relX, body.relY)
    const snappedRadius = Math.max(minRadius, this.snapCaptureRadius(currentRadius))
    const angle = currentRadius > 0.001 ? Math.atan2(body.relY, body.relX) : 0
    body.relX = Math.cos(angle) * snappedRadius
    body.relY = Math.sin(angle) * snappedRadius
    this.lockOrbit(body)
    body.x = this.star.x + body.relX
    body.y = this.star.y + body.relY
    body.interactCooldown = config.interactCooldown
    this.pushEffect('capture', body.x, body.y, '#7dd3fc')
    const captureText = body.mass >= config.planetMass ? '捕获行星' : '捕获环绕天体'
    this.pushNotice(body.mass >= config.planetMass ? '近距捕获了一颗行星' : '近距捕获了一颗环绕天体')
    this.pushFloatText(captureText, body.x, body.y - body.radius - 10, '#7dd3fc')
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
    this.pushFloatText('演化成行星', body.x, body.y - body.radius - 10, '#93c5fd')
  }

  private absorbBody(body: StellarBody): void {
    this.star.mass += body.mass
    this.star.radius = stellarStarRadius(this.star.mass)
    this.star.energy = Math.min(100, this.star.energy + stellarAbsorbEnergy(body.kind, body.material, body.mass))
    this.absorbedCount++
    this.pushEffect('absorb', body.x, body.y, body.kind === 'planet' ? '#fb923c' : '#fde68a')
    this.pushFloatText(body.kind === 'planet' ? '吸收行星' : '吸收物质', body.x, body.y - body.radius - 8, '#fde68a')
    if (body.kind === 'planet' || body.kind === 'moon') {
      this.pushNotice(body.bound ? '行星撞上恒星，已被吸收' : '吸收了一颗外来行星，能量回升')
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
    if (this.outerFreeCount >= config.outerFreeTarget || freeCount >= config.maxFreeBodies) {
      return
    }
    const spawnBudget = Math.min(
      config.refreshBurstCount,
      config.maxFreeBodies - freeCount,
      config.outerFreeTarget - this.outerFreeCount,
    )
    for (let index = 0; index < spawnBudget; index++) {
      if (this.random() < config.beltAsteroidChance) {
        this.spawnBeltAsteroid()
      } else {
        this.spawnInboundBody(this.random() < config.inboundPlanetChance)
      }
    }
  }

  private spawnBeltAsteroid(): void {
    const angle = this.random() * Math.PI * 2
    const spawnMinRadius = this.captureRange + config.resourceBeltPadding
    const distance = spawnMinRadius + this.random() * config.resourceBeltWidth
    const material = MATERIALS[Math.floor(this.random() * MATERIALS.length)]
    const mass = 4 + this.random() * 11
    const circular = stellarCircularSpeed(this.star.mass, distance)
    const tangent = (this.random() < 0.5 ? -1 : 1) * circular * (0.42 + this.random() * 0.28)
    const inward = circular * (0.18 + this.random() * 0.16)
    this.bodies.push(this.createBody({
      kind: 'asteroid',
      material,
      mass,
      x: this.star.x + Math.cos(angle) * distance,
      y: this.star.y + Math.sin(angle) * distance,
      vx: this.star.vx + (-Math.sin(angle)) * tangent - Math.cos(angle) * inward,
      vy: this.star.vy + Math.cos(angle) * tangent - Math.sin(angle) * inward,
      bound: false,
      hostKind: 'star',
      hostId: 0,
    }))
  }

  private spawnInboundBody(asPlanet: boolean): void {
    const angle = this.spawnAngle()
    const spawnMinRadius = this.captureRange + config.inboundPadding
    const distance = spawnMinRadius + this.random() * config.inboundWidth
    const material = MATERIALS[Math.floor(this.random() * MATERIALS.length)]
    const mass = asPlanet ? config.planetMass + 6 + this.random() * 24 : 4 + this.random() * 12
    const circular = stellarCircularSpeed(this.star.mass, distance)
    const inboundSpeed = circular * (0.28 + this.random() * 0.18)
    const tangent = (this.random() - 0.5) * circular * 0.7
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
      if (body.bound || body.kind === 'planet' || body.kind === 'moon' || body.interactCooldown > 0) {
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
    if (keeper.kind !== 'planet' || eaten.kind === 'planet' || eaten.kind === 'moon' || eaten.interactCooldown > 0) {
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
    this.lockOrbit(body)
    body.interactCooldown = config.interactCooldown
    this.pushEffect('moon', body.x, body.y, '#c4b5fd')
    this.pushNotice('行星捕获了一颗卫星')
    this.pushFloatText('捕获卫星', body.x, body.y - body.radius - 8, '#c4b5fd')
  }

  private resolvePlanetHarvest(): void {
    for (const planet of this.bodies) {
      if (planet.kind !== 'planet' || !planet.bound || planet.hostKind !== 'star') {
        continue
      }
      for (let index = this.bodies.length - 1; index >= 0; index--) {
        const body = this.bodies[index]
        if (body.bound || body.kind === 'planet' || body.kind === 'moon' || body === planet) {
          continue
        }
        const distance = Math.hypot(body.x - planet.x, body.y - planet.y)
        if (distance > planet.radius + body.radius + config.planetHarvestPadding) {
          continue
        }
        if (body.interactCooldown <= 0 && planet.mass >= config.moonHostMass && this.moonCountOf(planet.id) < config.moonMaxCount) {
          this.bindMoon(body, planet)
          continue
        }
        this.absorbIntoPlanet(planet, body)
        this.bodies.splice(index, 1)
      }
    }
  }

  private absorbIntoPlanet(planet: StellarBody, eaten: StellarBody): void {
    for (const key of Object.keys(planet.composition) as (keyof StellarComposition)[]) {
      planet.composition[key] = (planet.composition[key] * planet.mass + eaten.composition[key] * eaten.mass) / (planet.mass + eaten.mass)
    }
    planet.mass += eaten.mass
    this.clampPlanetMass(planet)
    planet.radius = stellarBodyRadius(planet.mass)
    planet.planetType = classifyStellarPlanet(planet.composition, planet.mass, Math.hypot(planet.relX, planet.relY))
    this.pushEffect('merge', planet.x, planet.y, '#fde68a')
    this.pushFloatText('行星吸收陨石', planet.x, planet.y - planet.radius - 8, '#fde68a')
  }

  private sameLockedSystem(first: StellarBody, second: StellarBody): boolean {
    if (first.hostKind === 'planet' && first.hostId === second.id) {
      return true
    }
    if (second.hostKind === 'planet' && second.hostId === first.id) {
      return true
    }
    if (first.hostKind === 'planet' && second.hostKind === 'planet' && first.hostId === second.hostId) {
      return true
    }
    return first.bound && second.bound && first.hostKind === 'npc' && second.hostKind === 'npc' && first.hostId === second.hostId
  }

  private tryKnockBoundOrbit(first: StellarBody, second: StellarBody): boolean {
    const firstOwned = first.bound && (first.hostKind === 'star' || first.hostKind === 'planet')
    const secondOwned = second.bound && (second.hostKind === 'star' || second.hostKind === 'planet')
    if (!firstOwned && !secondOwned) {
      return false
    }
    if (firstOwned && secondOwned) {
      if (first.kind === 'planet' && second.kind === 'planet') {
        return false
      }
      const firstControl = this.bodyOrbitControl(first)
      const secondControl = this.bodyOrbitControl(second)
      const weaker = firstControl <= secondControl ? first : second
      this.knockBodyOffOrbit(weaker, first === weaker ? second : first)
      return true
    }
    const bound = firstOwned ? first : second
    const hitter = firstOwned ? second : first
    if (bound.interactCooldown > 0 || hitter.interactCooldown > 0) {
      this.separateBodies(bound, hitter)
      return true
    }
    if (!this.shouldKnockOrbit(bound, hitter)) {
      return false
    }
    this.knockBodyOffOrbit(bound, hitter)
    return true
  }

  private shouldKnockOrbit(bound: StellarBody, hitter: StellarBody): boolean {
    const relSpeed = Math.hypot(bound.vx - hitter.vx, bound.vy - hitter.vy)
    const impact = relSpeed * (hitter.mass / Math.max(8, bound.mass))
    return impact > config.orbitKnockSpeed * this.bodyOrbitControl(bound)
  }

  private bodyOrbitControl(body: StellarBody): number {
    if (body.hostKind === 'planet') {
      const hostPlanet = this.bodies.find((item) => item.id === body.hostId)
      const hostRadius = hostPlanet ? Math.hypot(hostPlanet.relX, hostPlanet.relY) : body.orbitRadius
      return Math.max(config.orbitControlMin, stellarOrbitControl(hostRadius, this.star.radius, this.captureRange) * 0.92)
    }
    return stellarOrbitControl(body.orbitRadius || Math.hypot(body.relX, body.relY), this.star.radius, this.captureRange)
  }

  private knockBodyOffOrbit(bound: StellarBody, hitter: StellarBody): void {
    const dx = bound.x - hitter.x
    const dy = bound.y - hitter.y
    const distance = Math.hypot(dx, dy) || 1
    const push = 28 + hitter.mass * 0.35
    this.releaseMoonsOf(bound.id)
    this.releaseBody(bound)
    bound.vx += (dx / distance) * push
    bound.vy += (dy / distance) * push
    bound.interactCooldown = config.interactCooldown
    hitter.interactCooldown = config.interactCooldown
    this.separateBodies(bound, hitter)
    this.pushEffect('merge', bound.x, bound.y, '#fb7185')
    this.pushNotice('轨道被撞散，天体脱离了控制')
    this.pushFloatText('轨道被撞散', bound.x, bound.y - bound.radius - 8, '#fb7185')
  }

  private separateBodies(first: StellarBody, second: StellarBody): void {
    const dx = first.x - second.x
    const dy = first.y - second.y
    const distance = Math.hypot(dx, dy) || 1
    const overlap = first.radius + second.radius + 4 - distance
    if (overlap <= 0) {
      return
    }
    const pushX = (dx / distance) * (overlap * 0.5 + 2)
    const pushY = (dy / distance) * (overlap * 0.5 + 2)
    first.x += pushX
    first.y += pushY
    second.x -= pushX
    second.y -= pushY
    if (first.bound) {
      first.relX = first.x - (this.hostOf(first)?.x ?? this.star.x)
      first.relY = first.y - (this.hostOf(first)?.y ?? this.star.y)
    }
    if (second.bound) {
      second.relX = second.x - (this.hostOf(second)?.x ?? this.star.x)
      second.relY = second.y - (this.hostOf(second)?.y ?? this.star.y)
    }
  }

  private tickInteractCooldowns(dt: number): void {
    for (const body of this.bodies) {
      if (body.interactCooldown > 0) {
        body.interactCooldown = Math.max(0, body.interactCooldown - dt)
      }
    }
  }

  private starBoundCount(): number {
    return this.bodies.filter((body) => body.bound && body.hostKind === 'star').length
  }

  private snapCaptureRadius(radius: number): number {
    const occupiedOrbits = this.bodies
      .filter((body) => body.bound && body.hostKind === 'star' && body.orbitRadius > 0)
      .map((body) => body.orbitRadius)
      .sort((left, right) => left - right)
    let snapped = radius
    for (const orbitRadius of occupiedOrbits) {
      if (Math.abs(snapped - orbitRadius) < config.minOrbitGap) {
        snapped = orbitRadius + config.minOrbitGap
      }
    }
    return snapped
  }

  private lockOrbit(body: StellarBody): void {
    const radius = Math.max(1, Math.hypot(body.relX, body.relY))
    const angular = body.relX * body.relVy - body.relY * body.relVx
    body.orbitRadius = radius
    body.orbitAngle = Math.atan2(body.relY, body.relX)
    body.orbitDir = angular >= 0 ? 1 : -1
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
    body.orbitRadius = 0
    body.interactCooldown = Math.max(body.interactCooldown, config.interactCooldown)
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
    for (let index = this.floatTexts.length - 1; index >= 0; index--) {
      this.floatTexts[index].age += dt
      this.floatTexts[index].y -= 18 * dt
      if (this.floatTexts[index].age >= this.floatTexts[index].life) {
        this.floatTexts.splice(index, 1)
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

  private pushFloatText(text: string, x: number, y: number, color: string): void {
    this.floatTexts.push({
      text,
      x,
      y,
      age: 0,
      life: config.floatTextLife,
      color,
    })
    if (this.floatTexts.length > 10) {
      this.floatTexts.shift()
    }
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
    if (this.skillsUnlocked) {
      this.unlockMilestone('解锁恒星技能', silent)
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
