import { STELLAR_MATERIAL_COLOR, STELLAR_PLANET_COLOR, stellarOrbitControl } from './stellarConfig'
import type { StellarWorld } from './StellarWorld'

export function renderStellar(
  context: CanvasRenderingContext2D,
  world: StellarWorld,
  width: number,
  height: number,
  viewScale: number,
): void {
  context.fillStyle = '#050814'
  context.fillRect(0, 0, width, height)

  context.fillStyle = '#9db8e8'
  for (let index = 0; index < 180; index++) {
    const x = ((index * 137.5 + world.star.x * 0.02) % (width + 80)) - 40
    const y = ((index * 89.3 + world.star.y * 0.02) % (height + 80)) - 40
    context.globalAlpha = 0.25 + (index % 5) * 0.08
    context.fillRect(x, y, index % 4 === 0 ? 2 : 1, index % 4 === 0 ? 2 : 1)
  }
  context.globalAlpha = 1

  context.save()
  context.translate(width / 2, height / 2)
  context.scale(viewScale, viewScale)
  context.translate(-world.star.x, -world.star.y)

  context.strokeStyle = 'rgba(125, 211, 252, 0.18)'
  context.lineWidth = 1.2 / viewScale
  context.beginPath()
  context.arc(world.star.x, world.star.y, world.captureRange, 0, Math.PI * 2)
  context.stroke()

  for (const body of world.bodies) {
    if (!body.bound || body.orbitRadius <= 0) {
      continue
    }
    if (body.hostKind === 'star') {
      const control = stellarOrbitControl(body.orbitRadius, world.star.radius, world.captureRange)
      const alpha = (body.kind === 'planet' ? 0.22 : 0.12) + control * 0.22
      context.strokeStyle = body.kind === 'planet'
        ? `rgba(125, 211, 252, ${alpha.toFixed(3)})`
        : `rgba(148, 163, 184, ${alpha.toFixed(3)})`
      context.lineWidth = (0.8 + control * 0.6) / viewScale
      context.beginPath()
      context.arc(world.star.x, world.star.y, body.orbitRadius, 0, Math.PI * 2)
      context.stroke()
    } else if (body.hostKind === 'planet') {
      const hostPlanet = world.bodies.find((item) => item.id === body.hostId)
      if (!hostPlanet) {
        continue
      }
      context.strokeStyle = 'rgba(196, 181, 253, 0.42)'
      context.lineWidth = 1 / viewScale
      context.beginPath()
      context.arc(hostPlanet.x, hostPlanet.y, body.orbitRadius, 0, Math.PI * 2)
      context.stroke()
    }
  }

  for (const body of world.bodies) {
    if (!body.bound || body.trail.length < 2) {
      continue
    }
    context.strokeStyle = body.kind === 'planet'
      ? 'rgba(147, 197, 253, 0.35)'
      : body.kind === 'moon'
        ? 'rgba(196, 181, 253, 0.4)'
        : 'rgba(148, 163, 184, 0.22)'
    context.lineWidth = 1 / viewScale
    context.beginPath()
    context.moveTo(body.trail[0].x, body.trail[0].y)
    for (const point of body.trail) {
      context.lineTo(point.x, point.y)
    }
    context.stroke()
  }

  for (const body of world.bodies) {
    const color = body.kind === 'planet'
      ? (STELLAR_PLANET_COLOR[body.planetType] ?? '#9a8c83')
      : body.kind === 'moon'
        ? '#ddd6fe'
        : STELLAR_MATERIAL_COLOR[body.material]
    context.fillStyle = color
    context.beginPath()
    context.arc(body.x, body.y, body.radius, 0, Math.PI * 2)
    context.fill()
  }

  for (const npcStar of world.npcStars) {
    const glow = context.createRadialGradient(npcStar.x, npcStar.y, npcStar.radius * 0.2, npcStar.x, npcStar.y, npcStar.radius * 2.8)
    glow.addColorStop(0, npcStar.color)
    glow.addColorStop(0.4, npcStar.color)
    glow.addColorStop(1, 'rgba(15, 23, 42, 0)')
    context.globalAlpha = 0.9
    context.fillStyle = glow
    context.beginPath()
    context.arc(npcStar.x, npcStar.y, npcStar.radius * 2.8, 0, Math.PI * 2)
    context.fill()
    context.globalAlpha = 1
    context.fillStyle = npcStar.color
    context.beginPath()
    context.arc(npcStar.x, npcStar.y, npcStar.radius, 0, Math.PI * 2)
    context.fill()
  }

  const glow = context.createRadialGradient(world.star.x, world.star.y, world.star.radius * 0.2, world.star.x, world.star.y, world.star.radius * 2.6)
  glow.addColorStop(0, 'rgba(255, 236, 179, 0.95)')
  glow.addColorStop(0.45, 'rgba(251, 191, 36, 0.55)')
  glow.addColorStop(1, 'rgba(251, 146, 60, 0)')
  context.fillStyle = glow
  context.beginPath()
  context.arc(world.star.x, world.star.y, world.star.radius * 2.6, 0, Math.PI * 2)
  context.fill()
  context.fillStyle = '#ffe7a3'
  context.beginPath()
  context.arc(world.star.x, world.star.y, world.star.radius, 0, Math.PI * 2)
  context.fill()

  for (const effect of world.effects) {
    const progress = Math.min(1, effect.age / effect.life)
    const ringRadius = 10 + progress * (effect.kind === 'absorb' ? 46 : 34)
    context.globalAlpha = 1 - progress
    context.strokeStyle = effect.color
    context.lineWidth = (effect.kind === 'capture' || effect.kind === 'moon' ? 2.4 : 3.2) / viewScale
    context.beginPath()
    context.arc(effect.x, effect.y, ringRadius, 0, Math.PI * 2)
    context.stroke()
    if (effect.kind === 'absorb' || effect.kind === 'evolve') {
      context.beginPath()
      context.arc(effect.x, effect.y, ringRadius * 0.55, 0, Math.PI * 2)
      context.stroke()
    }
    for (let spark = 0; spark < 6; spark++) {
      const angle = spark * Math.PI / 3 + progress * 1.8
      const sparkDistance = ringRadius * (0.35 + progress * 0.7)
      context.fillStyle = effect.color
      context.fillRect(
        effect.x + Math.cos(angle) * sparkDistance,
        effect.y + Math.sin(angle) * sparkDistance,
        2 / viewScale,
        2 / viewScale,
      )
    }
  }
  context.globalAlpha = 1

  for (const floatText of world.floatTexts) {
    const progress = Math.min(1, floatText.age / floatText.life)
    context.globalAlpha = 1 - progress
    context.fillStyle = floatText.color
    context.font = `${Math.max(12, 16 / viewScale)}px sans-serif`
    context.textAlign = 'center'
    context.fillText(floatText.text, floatText.x, floatText.y)
  }
  context.globalAlpha = 1
  context.restore()
}
