export type StellarMaterial = 'rock' | 'ice' | 'gas' | 'metal'
export type StellarBodyKind = 'asteroid' | 'planet'
export type StellarAccretionMode = 'absorb' | 'preserve'

export interface StellarComposition {
  water: number
  sulfur: number
  metal: number
  carbon: number
  gas: number
}

export const STELLAR_CONFIG = {
  fixedStep: 1 / 60,
  maxFrameTime: 0.1,
  gravityConstant: 1450,
  softening: 90,
  maxAcceleration: 260,
  playerThrust: 175,
  playerBrake: 260,
  maxPlayerSpeed: 300,
  gravityRange: 950,
  captureRange: 620,
  accretionRange: 42,
  surfacePadding: 6,
  starMass: 120,
  starEnergy: 100,
  baseDrain: 0.42,
  massDrain: 0.0018,
  thrustDrain: 1.2,
  collapseMass: 720,
  planetMass: 32,
  boundOrbitSeconds: 4,
  seedOrbitCount: 16,
  seedDriftCount: 72,
  nearbyRadius: 1300,
  nearbyFreeTarget: 78,
  spawnMinRadius: 240,
  spawnMaxRadius: 1180,
  despawnRadius: 2300,
  maxFreeBodies: 130,
  refreshInterval: 0.28,
  planetSpawnInterval: 5.5,
  nearbyPlanetTarget: 2,
  starScreenMinRadiusRatio: 0.034,
  starScreenMaxRadiusRatio: 0.085,
  glowScreenRadiusRatio: 0.2,
  systemScreenRadiusRatio: 0.47,
  cameraFocusStarMultiple: 8,
  cameraMinFrameRadius: 210,
  cameraNearOrbitMultiple: 16,
  cameraNearOrbitRadius: 280,
  minViewScale: 0.18,
  maxViewScale: 1.15,
  viewScaleLerp: 2.2,
} as const

/** 按恒星半径和附近轨道做相对缩放：保留可玩视场，并在恒星变大时限制屏幕占比。 */
export function stellarTargetViewScale(starRadius: number, systemRadius: number, width: number, height: number): number {
  const shortSide = Math.max(1, Math.min(width, height))
  const safeStarRadius = Math.max(1, starRadius)
  const minStarScale = (shortSide * STELLAR_CONFIG.starScreenMinRadiusRatio) / safeStarRadius
  const maxStarScale = (shortSide * STELLAR_CONFIG.starScreenMaxRadiusRatio) / safeStarRadius
  const glowScale = (shortSide * STELLAR_CONFIG.glowScreenRadiusRatio) / (safeStarRadius * 2.6)
  const frameRadius = Math.max(
    STELLAR_CONFIG.cameraMinFrameRadius,
    safeStarRadius * STELLAR_CONFIG.cameraFocusStarMultiple,
    systemRadius,
  )
  const systemScale = (shortSide * STELLAR_CONFIG.systemScreenRadiusRatio) / Math.max(1, frameRadius)
  const framedStarScale = Math.max(systemScale, Math.min(minStarScale, systemScale * 1.12))
  const viewScale = Math.min(STELLAR_CONFIG.maxViewScale, maxStarScale, glowScale, framedStarScale)
  return Math.min(
    STELLAR_CONFIG.maxViewScale,
    Math.max(STELLAR_CONFIG.minViewScale, viewScale),
  )
}

export const STELLAR_MATERIAL_GAIN: Record<StellarMaterial, number> = {
  rock: 2.2,
  ice: 5.5,
  gas: 15,
  metal: 3.2,
}

export const STELLAR_MATERIAL_COLOR: Record<StellarMaterial, string> = {
  rock: '#9ba5b8',
  ice: '#79d7e8',
  gas: '#d6b36e',
  metal: '#c58b70',
}

export const STELLAR_PLANET_COLOR: Record<string, string> = {
  海洋星球: '#398fd2',
  冰封星球: '#9de5f2',
  熔岩星球: '#e66b39',
  硫化星球: '#d6bd4f',
  气态巨行星: '#c69a6a',
  岩质行星: '#9a8c83',
}

export function stellarStarRadius(mass: number): number {
  return Math.max(13, Math.sqrt(mass) * 1.45)
}

export function stellarBodyRadius(mass: number): number {
  return Math.max(3, Math.sqrt(mass) * 1.8)
}

export function stellarComposition(material: StellarMaterial): StellarComposition {
  if (material === 'ice') {
    return { water: 75, sulfur: 2, metal: 2, carbon: 8, gas: 3 }
  }
  if (material === 'gas') {
    return { water: 8, sulfur: 3, metal: 0, carbon: 5, gas: 85 }
  }
  if (material === 'metal') {
    return { water: 0, sulfur: 4, metal: 78, carbon: 2, gas: 0 }
  }
  return { water: 5, sulfur: 8, metal: 18, carbon: 8, gas: 0 }
}

export function classifyStellarPlanet(composition: StellarComposition, mass: number, starDistance: number): string {
  if (composition.gas > 48 && mass > 90) {
    return '气态巨行星'
  }
  if (starDistance < 260 && composition.metal + composition.sulfur > 22) {
    return '熔岩星球'
  }
  if (composition.sulfur > 28) {
    return '硫化星球'
  }
  if (starDistance > 900 && composition.water > 25) {
    return '冰封星球'
  }
  if (composition.water > 48 && starDistance >= 260 && starDistance <= 900) {
    return '海洋星球'
  }
  return '岩质行星'
}

export function stellarCircularSpeed(starMass: number, radius: number): number {
  const safeRadius = Math.max(1, radius)
  const softened = safeRadius * safeRadius + STELLAR_CONFIG.softening
  const acceleration = STELLAR_CONFIG.gravityConstant * starMass / softened
  return Math.sqrt(acceleration * safeRadius)
}
