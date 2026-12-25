import { proto } from '../proto/game_proto'
import type { ProtoView } from '../net/protoView'

export interface GoReplayMove {
  x?: number | null
  y?: number | null
  color?: number | null
  isPass?: boolean | null
}

export interface GoReplayFrame {
  cells: number[]
  blackCaptured: number
  whiteCaptured: number
}

export interface GoTrialApplyResult {
  cells: number[]
  capturedCount: number
}

const BLACK = proto.GoPieceColor.GoBlack
const WHITE = proto.GoPieceColor.GoWhite
const EMPTY = proto.GoPieceColor.GoEmpty

function neighborIndexList(index: number, boardSize: number): number[] {
  const x = index % boardSize
  const y = Math.floor(index / boardSize)
  const result: number[] = []
  if (x > 0) result.push(index - 1)
  if (x < boardSize - 1) result.push(index + 1)
  if (y > 0) result.push(index - boardSize)
  if (y < boardSize - 1) result.push(index + boardSize)
  return result
}

// 收集与起点同色相连的整块棋，并判断是否还有气
function collectGroup(cells: number[], startIndex: number, boardSize: number): { stones: number[]; hasLiberty: boolean } {
  const color = cells[startIndex]
  const stones: number[] = []
  const visited = new Set<number>([startIndex])
  const pending = [startIndex]
  let hasLiberty = false
  while (pending.length) {
    const current = pending.pop()!
    stones.push(current)
    for (const neighbor of neighborIndexList(current, boardSize)) {
      if (cells[neighbor] === EMPTY) {
        hasLiberty = true
      } else if (cells[neighbor] === color && !visited.has(neighbor)) {
        visited.add(neighbor)
        pending.push(neighbor)
      }
    }
  }
  return { stones, hasLiberty }
}

/**
 * 在指定盘面上尝试落一子，返回落子并提子后的新盘面。
 * 若落点非空或属于禁自杀点，返回 null。
 */
export function applyGoStone(
  cells: number[],
  boardSize: number,
  x: number,
  y: number,
  color: number,
  allowSuicide = false,
): GoTrialApplyResult | null {
  if (x < 0 || y < 0 || x >= boardSize || y >= boardSize) return null
  const placedIndex = y * boardSize + x
  if (cells[placedIndex] !== EMPTY) return null

  const nextCells = cells.slice()
  nextCells[placedIndex] = color
  const opponentColor = color === BLACK ? WHITE : BLACK
  let capturedCount = 0

  for (const neighbor of neighborIndexList(placedIndex, boardSize)) {
    if (nextCells[neighbor] !== opponentColor) continue
    const group = collectGroup(nextCells, neighbor, boardSize)
    if (group.hasLiberty) continue
    for (const stone of group.stones) {
      nextCells[stone] = EMPTY
    }
    capturedCount += group.stones.length
  }

  if (!allowSuicide && capturedCount === 0) {
    const selfGroup = collectGroup(nextCells, placedIndex, boardSize)
    if (!selfGroup.hasLiberty) return null
  }

  return { cells: nextCells, capturedCount }
}

/**
 * 按围棋规则从空盘逐手推演，返回第 0 手（空盘）到最后一手的全部局面。
 * 服务端已校验禁着点与打劫，这里只需处理提子。
 */
export function buildGoReplayFrames(boardSize: number, moves: GoReplayMove[]): GoReplayFrame[] {
  const frames: GoReplayFrame[] = []
  let cells = Array(boardSize * boardSize).fill(EMPTY)
  let blackCaptured = 0
  let whiteCaptured = 0
  frames.push({ cells, blackCaptured, whiteCaptured })

  for (const move of moves) {
    const color = move.color === WHITE ? WHITE : BLACK
    const x = move.x ?? -1
    const y = move.y ?? -1
    if (!move.isPass) {
      const applied = applyGoStone(cells, boardSize, x, y, color, true)
      if (applied) {
        cells = applied.cells
        if (color === BLACK) {
          blackCaptured += applied.capturedCount
        } else {
          whiteCaptured += applied.capturedCount
        }
      }
    }
    frames.push({ cells, blackCaptured, whiteCaptured })
  }
  return frames
}

/** 将坐标转换为棋盘标注（列跳过 I，行号自下而上）。 */
export function goMoveLabel(x: number, y: number, boardSize: number): string {
  return 'ABCDEFGHJKLMNOPQRST'.charAt(x) + String(boardSize - y)
}

function escapeSgfText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/]/g, '\\]')
}

function formatSgfDate(endedAt?: number | string | null): string {
  const timestamp = Number(endedAt || 0)
  if (!timestamp) return ''
  const date = new Date(timestamp)
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const year = parts.find((p) => p.type === 'year')?.value || ''
  const month = parts.find((p) => p.type === 'month')?.value || ''
  const day = parts.find((p) => p.type === 'day')?.value || ''
  return year && month && day ? `${year}-${month}-${day}` : ''
}

function formatSgfResult(summary: ProtoView<proto.IGoReplaySummary>): string {
  const winnerPrefix = summary.winnerColor === BLACK ? 'B' : summary.winnerColor === WHITE ? 'W' : ''
  if (summary.reason === proto.GoFinishReason.GoFinishDraw) return '0'
  if (summary.reason === proto.GoFinishReason.GoFinishResign) return winnerPrefix ? `${winnerPrefix}+R` : ''
  if (summary.reason === proto.GoFinishReason.GoFinishCount) {
    if (!winnerPrefix) return '0'
    const margin = (Math.abs((summary.blackScore ?? 0) - (summary.whiteScore ?? 0)) / 10).toFixed(1)
    return `${winnerPrefix}+${margin}`
  }
  return winnerPrefix ? `${winnerPrefix}+` : ''
}

function toSgfCoord(x: number, y: number): string {
  return String.fromCharCode(97 + x) + String.fromCharCode(97 + y)
}

/** 生成标准 SGF 棋谱文本（FF[4]，中国规则，贴目 7.5）。 */
export function buildGoSgf(
  summary: ProtoView<proto.IGoReplaySummary>,
  replay: ProtoView<proto.IGoReplayPlayResp>,
): string {
  const boardSize = replay.boardSize || summary.boardSize || 19
  const blackSeat = summary.players?.find((seat) => seat.color === BLACK)
  const whiteSeat = summary.players?.find((seat) => seat.color === WHITE)
  const blackName = escapeSgfText(blackSeat?.nickname || '黑方')
  const whiteName = escapeSgfText(whiteSeat?.nickname || '白方')
  const dateText = formatSgfDate(summary.endedAt)
  const resultText = formatSgfResult(summary)

  const headerParts = [
    'FF[4]',
    'GM[1]',
    'CA[UTF-8]',
    'AP[SimpleKtActor:1.0]',
    `SZ[${boardSize}]`,
    'RU[Chinese]',
    'KM[7.5]',
    `PB[${blackName}]`,
    `PW[${whiteName}]`,
  ]
  if (dateText) headerParts.push(`DT[${dateText}]`)
  if (resultText) headerParts.push(`RE[${resultText}]`)

  const moveNodes = (replay.moves || []).map((move) => {
    const tag = move.color === WHITE ? 'W' : 'B'
    if (move.isPass || (move.x ?? -1) < 0 || (move.y ?? -1) < 0) {
      return `;${tag}[]`
    }
    return `;${tag}[${toSgfCoord(move.x ?? 0, move.y ?? 0)}]`
  })

  return `(;${headerParts.join('')}${moveNodes.join('')})\n`
}
