import {
  PINBALL_CONFIG as config,
  PINBALL_DEFLECTORS,
  PINBALL_OBSTACLE_INFO,
  PINBALL_PORTAL_EXIT,
  PINBALL_SLOTS,
  type PinballObstacle,
} from './pinballConfig'
import type { PinballWorld } from './PinballWorld'

function circle(context: CanvasRenderingContext2D, x: number, y: number, radius: number): void {
  context.beginPath()
  context.arc(x, y, radius, 0, Math.PI * 2)
}

function label(context: CanvasRenderingContext2D, text: string, x: number, y: number, color = '#f8fafc'): void {
  context.fillStyle = color
  context.font = 'bold 13px sans-serif'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillText(text, x, y)
}

/** 使用基础几何图形绘制白盒弹球场地。 */
export function renderPinball(
  context: CanvasRenderingContext2D,
  obstacles: PinballObstacle[],
  world: PinballWorld | null,
  editable: boolean,
  slotCount: number,
): void {
  context.fillStyle = '#1e293b'
  context.fillRect(0, 0, config.width, config.height)

  context.fillStyle = '#0f172a'
  context.fillRect(0, config.height - 28, config.width, 28)
  label(context, '坑洞', config.width / 2, config.height - 14, '#94a3b8')

  context.strokeStyle = '#cbd5e1'
  context.lineWidth = 4
  context.beginPath()
  context.moveTo(2, config.height)
  context.lineTo(2, 2)
  context.lineTo(config.width - 2, 2)
  context.lineTo(config.width - 2, config.height)
  context.stroke()

  context.lineWidth = 6
  for (const segment of PINBALL_DEFLECTORS) {
    context.beginPath()
    context.moveTo(segment.x1, segment.y1)
    context.lineTo(segment.x2, segment.y2)
    context.stroke()
  }
  context.lineWidth = 2

  PINBALL_SLOTS.slice(0, slotCount).forEach((slot, index) => {
    context.setLineDash([4, 4])
    context.strokeStyle = editable ? '#f8fafc' : '#64748b'
    circle(context, slot.x, slot.y, 29)
    context.stroke()
    context.setLineDash([])
    if (!obstacles.some((obstacle) => obstacle.id === `slot-${index}`)) {
      label(context, `槽${index + 1}`, slot.x, slot.y, '#cbd5e1')
    }
  })

  context.setLineDash([3, 5])
  context.strokeStyle = '#94a3b8'
  circle(context, PINBALL_PORTAL_EXIT.x, PINBALL_PORTAL_EXIT.y, PINBALL_PORTAL_EXIT.radius)
  context.stroke()
  label(context, '出口', PINBALL_PORTAL_EXIT.x, PINBALL_PORTAL_EXIT.y, '#cbd5e1')

  for (const obstacle of obstacles) {
    if (obstacle.kind === 'blackHole' && editable) {
      context.strokeStyle = '#64748b'
      circle(context, obstacle.x, obstacle.y, config.blackHoleRange)
      context.stroke()
    }
  }
  context.setLineDash([])

  for (const obstacle of obstacles) {
    const disabled = world?.bombId2CooldownMap.has(obstacle.id) ?? false
    context.globalAlpha = disabled ? 0.3 : 1
    context.strokeStyle = '#e2e8f0'
    if (obstacle.solid) {
      context.fillStyle = obstacle.kind === 'bomb' ? '#64748b' : '#e2e8f0'
      circle(context, obstacle.x, obstacle.y, obstacle.radius)
      context.fill()
      context.stroke()
      label(context, PINBALL_OBSTACLE_INFO[obstacle.kind].label, obstacle.x, obstacle.y,
        obstacle.kind === 'bomb' ? '#f8fafc' : '#0f172a')
    } else {
      context.fillStyle = obstacle.kind === 'blackHole' ? '#020617' : '#334155'
      context.fillRect(obstacle.x - obstacle.radius, obstacle.y - obstacle.radius, obstacle.radius * 2, obstacle.radius * 2)
      context.strokeRect(obstacle.x - obstacle.radius, obstacle.y - obstacle.radius, obstacle.radius * 2, obstacle.radius * 2)
      label(context, PINBALL_OBSTACLE_INFO[obstacle.kind].label, obstacle.x, obstacle.y)
    }
    context.globalAlpha = 1
  }

  const angle = world?.aimAngle ?? -Math.PI / 2
  if (world && !world.finished && world.inventory.length > 0) {
    context.setLineDash([6, 6])
    context.strokeStyle = '#f8fafc'
    context.beginPath()
    context.moveTo(config.launchX, config.launchY)
    context.lineTo(config.launchX + Math.cos(angle) * 110, config.launchY + Math.sin(angle) * 110)
    context.stroke()
    context.setLineDash([])
  }

  context.save()
  context.translate(config.launchX, config.launchY)
  context.rotate(angle)
  context.fillStyle = '#94a3b8'
  context.fillRect(-8, -7, 30, 14)
  context.restore()
  context.fillStyle = '#cbd5e1'
  circle(context, config.launchX, config.launchY, 11)
  context.fill()

  if (!world) {
    return
  }
  for (const ball of world.balls) {
    context.fillStyle = '#ffffff'
    context.strokeStyle = '#0f172a'
    context.lineWidth = 2
    circle(context, ball.x, ball.y, ball.radius)
    context.fill()
    context.stroke()
    const mark = ball.modifiers.rainbow ? '彩' : ball.modifiers.split ? '分' : ''
    if (mark) {
      context.fillStyle = '#0f172a'
      context.font = 'bold 10px sans-serif'
      context.textAlign = 'center'
      context.textBaseline = 'middle'
      context.fillText(mark, ball.x, ball.y)
    }
  }
  for (const effect of world.effects) {
    context.globalAlpha = Math.min(1, effect.remaining * 2)
    if (effect.radius > 0) {
      context.strokeStyle = '#f8fafc'
      circle(context, effect.x, effect.y, effect.radius)
      context.stroke()
    }
    if (effect.text) {
      label(context, effect.text, effect.x, effect.y)
    }
    context.globalAlpha = 1
  }
}
