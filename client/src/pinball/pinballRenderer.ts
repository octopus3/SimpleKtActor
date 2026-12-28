import {
  PINBALL_CONFIG as config,
  PINBALL_DEFLECTORS,
  PINBALL_OBSTACLE_COLORS,
  PINBALL_OBSTACLE_INFO,
  PINBALL_PORTAL_EXIT,
  PINBALL_SLOTS,
  pinballBallKey,
  pinballComboMultiplier,
  type PinballObstacle,
} from './pinballConfig'
import type { PinballEntity, PinballWorld } from './PinballWorld'

function circle(context: CanvasRenderingContext2D, x: number, y: number, radius: number): void {
  context.beginPath()
  context.arc(x, y, Math.max(0, radius), 0, Math.PI * 2)
}

function label(context: CanvasRenderingContext2D, text: string, x: number, y: number, color = '#f8fafc'): void {
  context.fillStyle = color
  context.font = 'bold 13px sans-serif'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillText(text, x, y)
}

function ballColor(ball: PinballEntity, time: number): string {
  if (ball.modifiers.rainbow) {
    return `hsl(${(time * 180 + ball.id * 40) % 360}, 95%, 68%)`
  }
  if (ball.modifiers.giant) {
    return '#fdba74'
  }
  if (ball.modifiers.split) {
    return '#86efac'
  }
  return '#bae6fd'
}

function glow(context: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string, alpha: number): void {
  const previousAlpha = context.globalAlpha
  context.fillStyle = color
  context.globalAlpha = previousAlpha * alpha * 0.35
  circle(context, x, y, radius * 1.45)
  context.fill()
  context.globalAlpha = previousAlpha * alpha * 0.65
  circle(context, x, y, radius * 1.18)
  context.fill()
  context.globalAlpha = previousAlpha
}

/** 使用程序绘制的几何图形、粒子和光效渲染弹球场地。 */
export function renderPinball(
  context: CanvasRenderingContext2D,
  obstacles: PinballObstacle[],
  world: PinballWorld | null,
  editable: boolean,
  slotCount: number,
): void {
  const time = world?.elapsed ?? 0
  context.save()
  context.fillStyle = '#0b1026'
  context.fillRect(0, 0, config.width, config.height)
  context.beginPath()
  context.rect(0, 0, config.width, config.height)
  context.clip()

  if (world && world.screenShake > 0) {
    const intensity = world.screenShake
    context.translate(Math.sin(time * 91) * intensity, Math.cos(time * 73) * intensity)
  }

  const background = context.createLinearGradient(0, 0, 0, config.height)
  background.addColorStop(0, '#172554')
  background.addColorStop(0.55, '#111936')
  background.addColorStop(1, '#1e1035')
  context.fillStyle = background
  context.fillRect(-10, -10, config.width + 20, config.height + 20)

  // 背景星点
  context.fillStyle = '#c7d2fe'
  for (let index = 0; index < 42; index++) {
    const x = (index * 137.5 + 19) % config.width
    const y = (index * 83.7 + 31) % (config.height - 40)
    context.globalAlpha = 0.15 + 0.2 * (0.5 + 0.5 * Math.sin(time * 1.8 + index))
    context.fillRect(x, y, index % 3 === 0 ? 2 : 1, index % 3 === 0 ? 2 : 1)
  }
  context.globalAlpha = 1

  context.fillStyle = '#080612'
  context.fillRect(0, config.height - 28, config.width, 28)
  label(context, '坑洞', config.width / 2, config.height - 14, '#a5a3c7')

  const hasRescue = !world || world.balls.some((ball) => ball.rescuesLeft > 0) || world.inventory.length > 0
  const flash = world?.rescueFlash ?? 0
  context.strokeStyle = '#22d3ee'
  context.globalAlpha = hasRescue ? 0.3 + flash * 0.7 : 0.12
  context.lineWidth = 2 + flash * 4
  context.setLineDash(flash > 0 ? [] : [10, 6])
  context.beginPath()
  context.moveTo(4, config.rescueY)
  context.lineTo(config.width - 4, config.rescueY)
  context.stroke()
  context.setLineDash([])
  context.globalAlpha = 1

  context.strokeStyle = 'rgba(129, 140, 248, 0.25)'
  context.lineWidth = 10
  context.strokeRect(2, 2, config.width - 4, config.height - 4)
  context.strokeStyle = '#818cf8'
  context.lineWidth = 3
  context.beginPath()
  context.moveTo(2, config.height)
  context.lineTo(2, 2)
  context.lineTo(config.width - 2, 2)
  context.lineTo(config.width - 2, config.height)
  context.stroke()

  context.lineCap = 'round'
  for (const segment of PINBALL_DEFLECTORS) {
    context.beginPath()
    context.moveTo(segment.x1, segment.y1)
    context.lineTo(segment.x2, segment.y2)
    context.strokeStyle = 'rgba(56, 189, 248, 0.25)'
    context.lineWidth = 14
    context.stroke()
    context.strokeStyle = '#38bdf8'
    context.lineWidth = 6
    context.stroke()
  }
  context.lineCap = 'butt'
  context.lineWidth = 2

  PINBALL_SLOTS.slice(0, slotCount).forEach((slot, index) => {
    context.setLineDash([4, 4])
    context.strokeStyle = editable ? '#e0e7ff' : '#475569'
    circle(context, slot.x, slot.y, 29)
    context.stroke()
    context.setLineDash([])
    if (!obstacles.some((obstacle) => obstacle.id === `slot-${index}`)) {
      label(context, `槽${index + 1}`, slot.x, slot.y, '#cbd5e1')
    }
  })

  context.save()
  context.translate(PINBALL_PORTAL_EXIT.x, PINBALL_PORTAL_EXIT.y)
  context.rotate(time * 1.5)
  context.setLineDash([5, 4])
  context.strokeStyle = '#c084fc'
  circle(context, 0, 0, PINBALL_PORTAL_EXIT.radius)
  context.stroke()
  context.restore()
  label(context, '出口', PINBALL_PORTAL_EXIT.x, PINBALL_PORTAL_EXIT.y, '#e9d5ff')

  for (const obstacle of obstacles) {
    if (obstacle.kind === 'blackHole') {
      context.strokeStyle = '#a78bfa'
      context.globalAlpha = editable ? 0.4 : 0.16
      context.setLineDash([3, 5])
      circle(context, obstacle.x, obstacle.y, config.blackHoleRange)
      context.stroke()
      if (world && !world.finished) {
        const progress = (time * 0.7) % 1
        context.globalAlpha = 0.3 * progress
        circle(context, obstacle.x, obstacle.y, obstacle.radius + (config.blackHoleRange - obstacle.radius) * (1 - progress))
        context.stroke()
      }
    }
  }
  context.globalAlpha = 1
  context.setLineDash([])

  const obstacleId2HitMap = new Map<string, number>()
  if (world) {
    for (const effect of world.effects) {
      if (effect.obstacleId && effect.duration) {
        const hit = Math.max(0, 1 - (effect.duration - effect.remaining) / 0.22)
        obstacleId2HitMap.set(effect.obstacleId, Math.max(hit, obstacleId2HitMap.get(effect.obstacleId) ?? 0))
      }
    }
  }

  for (const obstacle of obstacles) {
    const disabled = world?.bombId2CooldownMap.has(obstacle.id) ?? false
    const color = PINBALL_OBSTACLE_COLORS[obstacle.kind]
    const hit = obstacleId2HitMap.get(obstacle.id) ?? 0
    const radius = obstacle.radius * (1 + hit * 0.22)
    context.globalAlpha = disabled ? 0.3 : 1
    glow(context, obstacle.x, obstacle.y, radius, color, 0.25 + hit * 0.65)
    context.strokeStyle = color
    context.lineWidth = 2

    if (obstacle.solid) {
      const fill = context.createRadialGradient(
        obstacle.x - radius * 0.3, obstacle.y - radius * 0.3, 1,
        obstacle.x, obstacle.y, radius,
      )
      fill.addColorStop(0, '#ffffff')
      fill.addColorStop(0.35, color)
      fill.addColorStop(1, obstacle.kind === 'bomb' ? '#9f1239' : '#0369a1')
      context.fillStyle = fill
      circle(context, obstacle.x, obstacle.y, radius)
      context.fill()
      context.stroke()
      label(context, PINBALL_OBSTACLE_INFO[obstacle.kind].label, obstacle.x, obstacle.y,
        obstacle.kind === 'bomb' ? '#ffffff' : '#082f49')
    } else {
      context.fillStyle = obstacle.kind === 'blackHole' ? '#020617' : '#1e1b4b'
      circle(context, obstacle.x, obstacle.y, radius)
      context.fill()
      context.stroke()
      context.save()
      context.translate(obstacle.x, obstacle.y)
      context.rotate(time * (obstacle.kind === 'blackHole' ? -2 : 1.2))
      context.setLineDash([6, 5])
      circle(context, 0, 0, radius - 4)
      context.stroke()
      context.restore()
      label(context, PINBALL_OBSTACLE_INFO[obstacle.kind].label, obstacle.x, obstacle.y, color)
    }
    context.globalAlpha = 1
  }

  const angle = world?.aimAngle ?? -Math.PI / 2
  if (world && !world.finished && world.inventory.length > 0) {
    context.strokeStyle = '#e0f2fe'
    context.lineWidth = 3
    context.lineCap = 'round'
    context.setLineDash([2, 9])
    context.lineDashOffset = -time * 30
    context.beginPath()
    context.moveTo(config.launchX, config.launchY)
    context.lineTo(config.launchX + Math.cos(angle) * 110, config.launchY + Math.sin(angle) * 110)
    context.stroke()
    context.setLineDash([])
    context.lineDashOffset = 0
    context.lineCap = 'butt'
    context.lineWidth = 2
  }

  context.save()
  context.translate(config.launchX, config.launchY)
  context.rotate(angle)
  context.fillStyle = '#818cf8'
  context.fillRect(-8, -7, 30, 14)
  context.restore()
  const selectedBall = world?.inventory.find((ball) => pinballBallKey(ball) === world?.selectedBallKey)
  let launcherColor = '#c7d2fe'
  if (selectedBall) {
    if (selectedBall.rainbow) {
      launcherColor = `hsl(${(time * 180) % 360}, 95%, 68%)`
    } else if (selectedBall.giant) {
      launcherColor = '#fdba74'
    } else if (selectedBall.split) {
      launcherColor = '#86efac'
    } else {
      launcherColor = '#bae6fd'
    }
  }
  context.fillStyle = launcherColor
  circle(context, config.launchX, config.launchY, 11)
  context.fill()

  if (!world) {
    context.restore()
    return
  }

  context.save()
  context.globalCompositeOperation = 'lighter'
  for (const ball of world.balls) {
    const color = ballColor(ball, time)
    context.fillStyle = color
    for (let index = 0; index < ball.trail.length; index++) {
      const point = ball.trail[index]
      const progress = (index + 1) / (ball.trail.length + 1)
      context.globalAlpha = progress * 0.35
      circle(context, point.x, point.y, ball.radius * (0.25 + progress * 0.7))
      context.fill()
    }
  }

  for (const particle of world.particles) {
    const progress = Math.max(0, particle.remaining / particle.duration)
    context.globalAlpha = progress
    context.strokeStyle = particle.color
    context.lineWidth = particle.size * (0.5 + progress * 0.5)
    context.lineCap = 'round'
    context.beginPath()
    context.moveTo(particle.x, particle.y)
    context.lineTo(particle.x - particle.vx * 0.025, particle.y - particle.vy * 0.025)
    context.stroke()
  }

  for (const effect of world.effects) {
    const progress = effect.duration ? Math.max(0, Math.min(1, 1 - effect.remaining / effect.duration)) : 0.5
    const color = effect.color ?? '#f8fafc'
    context.strokeStyle = color
    if (effect.radius > 0) {
      const ringProgress = Math.min(1, progress * (effect.text ? 2 : 1))
      context.globalAlpha = (1 - ringProgress) * 0.85
      context.lineWidth = 1 + 3 * (1 - ringProgress)
      circle(context, effect.x, effect.y, effect.radius * (0.25 + 0.75 * ringProgress))
      context.stroke()
      if (effect.radius >= config.bombRange) {
        context.globalAlpha = (1 - progress) * 0.25
        context.fillStyle = color
        context.fill()
      }
    }
    if (effect.endX !== undefined && effect.endY !== undefined) {
      context.globalAlpha = (1 - progress) * 0.7
      context.lineWidth = 3
      context.setLineDash([8, 5])
      context.beginPath()
      context.moveTo(effect.x, effect.y)
      context.lineTo(effect.endX, effect.endY)
      context.stroke()
      context.setLineDash([])
    }
  }
  context.restore()

  for (const ball of world.balls) {
    const color = ballColor(ball, time)
    glow(context, ball.x, ball.y, ball.radius, color, 0.55)
    context.fillStyle = color
    context.strokeStyle = '#ffffff'
    context.lineWidth = 1.5
    circle(context, ball.x, ball.y, ball.radius)
    context.fill()
    context.stroke()
    if (ball.rescuesLeft > 0) {
      context.strokeStyle = 'rgba(103, 232, 249, 0.55)'
      context.lineWidth = 1
      context.beginPath()
      context.arc(ball.x, ball.y, ball.radius + 3, 0, Math.PI * 2 * ball.rescuesLeft / config.rescueCount)
      context.stroke()
    }
    const mark = ball.modifiers.rainbow ? '彩' : ball.modifiers.split ? '分' : ''
    if (mark) {
      context.fillStyle = '#0f172a'
      context.font = 'bold 10px sans-serif'
      context.textAlign = 'center'
      context.textBaseline = 'middle'
      context.fillText(mark, ball.x, ball.y)
    }
  }

  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.lineJoin = 'round'
  for (const effect of world.effects) {
    if (!effect.text) {
      continue
    }
    const elapsed = effect.duration ? effect.duration - effect.remaining : 0
    const pop = 1 + Math.max(0, 1 - elapsed / 0.15) * 0.35
    context.globalAlpha = Math.min(1, effect.remaining * 2.5)
    context.font = `bold ${Math.round(15 * pop)}px sans-serif`
    context.strokeStyle = 'rgba(8, 10, 30, 0.9)'
    context.lineWidth = 3
    const x = Math.max(24, Math.min(config.width - 24, effect.x))
    const y = Math.max(12, effect.y - elapsed * 38)
    context.strokeText(effect.text, x, y)
    context.fillStyle = effect.color ?? '#f8fafc'
    context.fillText(effect.text, x, y)
  }
  context.globalAlpha = 1

  if (!world.finished && world.combo >= 4) {
    const comboColor = world.combo >= 16 ? '#fde047' : '#e0e7ff'
    context.font = 'bold 16px sans-serif'
    context.textAlign = 'left'
    context.fillStyle = comboColor
    context.fillText(`${world.combo} COMBO  ×${pinballComboMultiplier(world.combo)}`, 12, 20)
  }

  if (world.bannerTime > 0) {
    const age = 1.2 - world.bannerTime
    const scale = age < 0.15 ? 0.7 + (age / 0.15) * 0.45 : 1.15 - Math.min(1, (age - 0.15) / 0.2) * 0.15
    context.save()
    context.globalAlpha = Math.min(1, world.bannerTime * 3)
    context.translate(config.width / 2, config.height * 0.43)
    context.scale(scale, scale)
    context.font = 'bold 38px sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.lineJoin = 'round'
    context.strokeStyle = '#3b0764'
    context.lineWidth = 6
    context.strokeText(world.bannerText, 0, 0)
    context.fillStyle = '#fde047'
    context.fillText(world.bannerText, 0, 0)
    context.restore()
  }
  context.restore()
}
