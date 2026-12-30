import brickBackground from '../assets/game/pinball/pinball-brick-playfield.webp'
import pinballBackground from '../assets/game/pinball/pinball-neon-playfield.webp'
import giantBall from '../assets/game/pinball/sprites/balls/ball-giant.png'
import normalBall from '../assets/game/pinball/sprites/balls/ball-normal.png'
import rainbowBall from '../assets/game/pinball/sprites/balls/ball-rainbow.png'
import splitBall from '../assets/game/pinball/sprites/balls/ball-split.png'
import blackHole from '../assets/game/pinball/sprites/obstacles/black-hole.png'
import bomb from '../assets/game/pinball/sprites/obstacles/bomb.png'
import bumperLevelFive from '../assets/game/pinball/sprites/obstacles/bumper-level-five.png'
import bumperLevelFour from '../assets/game/pinball/sprites/obstacles/bumper-level-four.png'
import bumperLevelOne from '../assets/game/pinball/sprites/obstacles/bumper-level-one.png'
import bumperLevelThree from '../assets/game/pinball/sprites/obstacles/bumper-level-three.png'
import bumperLevelTwo from '../assets/game/pinball/sprites/obstacles/bumper-level-two.png'
import multiplier from '../assets/game/pinball/sprites/obstacles/multiplier.png'
import portalExit from '../assets/game/pinball/sprites/obstacles/portal-exit.png'
import portal from '../assets/game/pinball/sprites/obstacles/portal.png'
import speed from '../assets/game/pinball/sprites/obstacles/speed.png'
import splitter from '../assets/game/pinball/sprites/obstacles/splitter.png'
import whiteHole from '../assets/game/pinball/sprites/obstacles/white-hole.png'
import type { PinballModifiers, PinballObstacleKind, PinballStageKind } from './pinballConfig'

export const PINBALL_BACKGROUNDS: Record<PinballStageKind, string> = {
  brick: brickBackground,
  pinball: pinballBackground,
}

export const PINBALL_PORTAL_EXIT_SPRITE = portalExit

const BUMPER_SPRITES = [bumperLevelOne, bumperLevelTwo, bumperLevelThree, bumperLevelFour, bumperLevelFive]
const OBSTACLE_SPRITES: Record<Exclude<PinballObstacleKind, 'bumper'>, string> = {
  blackHole,
  bomb,
  multiplier,
  portal,
  speed,
  splitter,
  whiteHole,
}

export function pinballBallSprite(ball?: PinballModifiers): string {
  if (ball?.rainbow) {
    return rainbowBall
  }
  if (ball?.giant) {
    return giantBall
  }
  if (ball?.split) {
    return splitBall
  }
  return normalBall
}

export function pinballObstacleSprite(kind: PinballObstacleKind, level = 1): string {
  if (kind === 'bumper') {
    const levelIndex = Math.max(0, Math.min(BUMPER_SPRITES.length - 1, level - 1))
    return BUMPER_SPRITES[levelIndex] ?? bumperLevelOne
  }
  return OBSTACLE_SPRITES[kind]
}
