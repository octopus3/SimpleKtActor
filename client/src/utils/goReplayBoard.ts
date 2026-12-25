import { proto } from '../proto/game_proto'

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

const BLACK = proto.GoPieceColor.GoBlack
const WHITE = proto.GoPieceColor.GoWhite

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
      if (cells[neighbor] === proto.GoPieceColor.GoEmpty) {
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
 * 按围棋规则从空盘逐手推演，返回第 0 手（空盘）到最后一手的全部局面。
 * 服务端已校验禁着点与打劫，这里只需处理提子。
 */
export function buildGoReplayFrames(boardSize: number, moves: GoReplayMove[]): GoReplayFrame[] {
  const frames: GoReplayFrame[] = []
  let cells = Array(boardSize * boardSize).fill(proto.GoPieceColor.GoEmpty)
  let blackCaptured = 0
  let whiteCaptured = 0
  frames.push({ cells, blackCaptured, whiteCaptured })

  for (const move of moves) {
    const color = move.color === WHITE ? WHITE : BLACK
    const x = move.x ?? -1
    const y = move.y ?? -1
    if (!move.isPass && x >= 0 && y >= 0 && x < boardSize && y < boardSize) {
      cells = cells.slice()
      const placedIndex = y * boardSize + x
      cells[placedIndex] = color
      const opponentColor = color === BLACK ? WHITE : BLACK
      let capturedCount = 0
      for (const neighbor of neighborIndexList(placedIndex, boardSize)) {
        if (cells[neighbor] !== opponentColor) continue
        const group = collectGroup(cells, neighbor, boardSize)
        if (group.hasLiberty) continue
        for (const stone of group.stones) {
          cells[stone] = proto.GoPieceColor.GoEmpty
        }
        capturedCount += group.stones.length
      }
      if (color === BLACK) {
        blackCaptured += capturedCount
      } else {
        whiteCaptured += capturedCount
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
