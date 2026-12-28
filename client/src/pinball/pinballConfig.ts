export type PinballObstacleKind = 'bumper' | 'splitter' | 'speed' | 'portal' | 'bomb' | 'blackHole' | 'whiteHole' | 'multiplier'
export type PinballStageKind = 'pinball' | 'brick'

export interface PinballModifiers {
  split: boolean
  giant: boolean
  rainbow: boolean
}

export interface PinballObstacle {
  id: string
  kind: PinballObstacleKind
  x: number
  y: number
  radius: number
  solid: boolean
}

export const PINBALL_CONFIG = {
  width: 480,
  height: 640,
  fixedStep: 1 / 120,
  maxFrameTime: 0.1,
  gravity: 210,
  brickGravity: 70,
  launchX: 240,
  launchY: 548,
  launchSpeed: 620,
  launchInterval: 0.2,
  minLaunchAngle: -Math.PI + 0.35,
  maxLaunchAngle: -0.35,
  ballRadius: 8,
  giantScale: 1.8,
  rainbowMultiplier: 2,
  obstacleMultiplier: 1.5,
  maxBallMultiplier: 6,
  splitCount: 2,
  maxSplitDepth: 2,
  maxBalls: 50,
  maxSpeed: 850,
  triggerCooldown: 0.35,
  portalCooldown: 0.8,
  comboResetTime: 4.5,
  rescueCount: 2,
  rescueY: 610,
  rescueSpeed: 560,
  shakeCount: 4,
  shakeCooldown: 2.2,
  shakeImpulse: 720,
  paddleWidth: 118,
  paddleHeight: 14,
  paddleY: 568,
  paddleKick: 560,
  brickCols: 8,
  brickWidth: 50,
  brickHeight: 18,
  brickGap: 6,
  brickStartY: 46,
  bonusBallStepRatio: 0.5,
  maxBonusBalls: 12,
  blackHoleRange: 115,
  blackHoleForce: 900,
  bombRange: 120,
  bombForce: 380,
  bombRespawnTime: 3,
} as const

export const PINBALL_OBSTACLE_INFO: Record<PinballObstacleKind, { label: string; score: number; desc: string }> = {
  bumper: { label: '碰', score: 10, desc: '碰撞得分并弹开' },
  splitter: { label: '分', score: 25, desc: '弹球分裂为两个' },
  speed: { label: '速', score: 25, desc: '弹球加速' },
  portal: { label: '传', score: 25, desc: '传送到右上方出口' },
  bomb: { label: '爆', score: 50, desc: '爆炸推开周围弹球' },
  blackHole: { label: '黑', score: 25, desc: '吸引弹球并送往白洞' },
  whiteHole: { label: '白', score: 0, desc: '向上喷出弹球' },
  multiplier: { label: '倍', score: 25, desc: '提高弹球得分倍率' },
}

export const PINBALL_FIXED_OBSTACLES: PinballObstacle[] = [
  { id: 'white-hole', kind: 'whiteHole', x: 240, y: 65, radius: 20, solid: false },
  { id: 'portal-in', kind: 'portal', x: 65, y: 175, radius: 22, solid: false },
  { id: 'splitter', kind: 'splitter', x: 240, y: 180, radius: 23, solid: false },
  { id: 'bumper-top-left', kind: 'bumper', x: 150, y: 255, radius: 20, solid: true },
  { id: 'bumper-top-right', kind: 'bumper', x: 330, y: 255, radius: 20, solid: true },
  { id: 'black-hole', kind: 'blackHole', x: 410, y: 350, radius: 17, solid: false },
  { id: 'speed', kind: 'speed', x: 75, y: 365, radius: 23, solid: false },
  { id: 'bomb', kind: 'bomb', x: 240, y: 355, radius: 21, solid: true },
  { id: 'bumper-bottom-left', kind: 'bumper', x: 145, y: 455, radius: 20, solid: true },
  { id: 'bumper-bottom-right', kind: 'bumper', x: 335, y: 455, radius: 20, solid: true },
  { id: 'bumper-middle', kind: 'bumper', x: 240, y: 270, radius: 16, solid: true },
  { id: 'bumper-lower-left', kind: 'bumper', x: 190, y: 505, radius: 15, solid: true },
  { id: 'bumper-lower-right', kind: 'bumper', x: 290, y: 505, radius: 15, solid: true },
]

export const PINBALL_PORTAL_EXIT = { x: 405, y: 120, radius: 22 }

export const PINBALL_SLOTS = [
  { x: 335, y: 155 },
  { x: 65, y: 465 },
  // 以下槽位通过「新增部署位置」依次解锁
  { x: 140, y: 110 },
  { x: 420, y: 245 },
  { x: 160, y: 350 },
  { x: 420, y: 455 },
]

// 底部两侧的斜挡板，把部分弹球反弹回场地
export const PINBALL_DEFLECTORS = [
  { x1: 0, y1: 500, x2: 108, y2: 532 },
  { x1: 480, y1: 500, x2: 372, y2: 532 },
]

export const PINBALL_BRICK_COLORS = ['#fb7185', '#fb923c', '#facc15', '#4ade80', '#38bdf8', '#a78bfa', '#f472b6']

// 主线第 3/6/8/10 关为打砖块，无尽模式每 3 关插入一关
export function pinballStageKind(round: number, totalRounds = 10): PinballStageKind {
  if (round > totalRounds) {
    return (round - totalRounds) % 3 === 0 ? 'brick' : 'pinball'
  }
  return round === 3 || round === 6 || round === 8 || round === 10 ? 'brick' : 'pinball'
}

export function pinballStageLabel(kind: PinballStageKind): string {
  return kind === 'brick' ? '打砖块' : '弹球机关'
}

export const PINBALL_BONUS_BALLS: PinballModifiers[] = [
  { split: false, giant: false, rainbow: false },
  { split: true, giant: false, rainbow: false },
  { split: false, giant: true, rainbow: false },
  { split: false, giant: false, rainbow: true },
]

export const PINBALL_OBSTACLE_COLORS: Record<PinballObstacleKind, string> = {
  bumper: '#38bdf8',
  splitter: '#4ade80',
  speed: '#facc15',
  portal: '#c084fc',
  bomb: '#fb7185',
  blackHole: '#a78bfa',
  whiteHole: '#e0f2fe',
  multiplier: '#fbbf24',
}

// 与服务端 PinballObstacleType 枚举值一致
export const PINBALL_DEPLOYABLE: Record<number, PinballObstacleKind> = {
  1: 'bumper',
  2: 'multiplier',
  3: 'splitter',
}

export function pinballComboMultiplier(combo: number): number {
  if (combo >= 16) {
    return 4
  }
  if (combo >= 11) {
    return 3
  }
  if (combo >= 7) {
    return 2
  }
  if (combo >= 4) {
    return 1.5
  }
  return 1
}

export function pinballBallKey(modifiers: PinballModifiers): string {
  return `${modifiers.split ? 1 : 0}${modifiers.giant ? 1 : 0}${modifiers.rainbow ? 1 : 0}`
}

export function pinballBallLabel(modifiers: PinballModifiers): string {
  const labels: string[] = []
  if (modifiers.split) {
    labels.push('分裂')
  }
  if (modifiers.giant) {
    labels.push('巨型')
  }
  if (modifiers.rainbow) {
    labels.push('彩球')
  }
  return labels.length ? labels.join('+') : '普通'
}
