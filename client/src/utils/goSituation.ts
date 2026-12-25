// 围棋形势判断（纯前端 Bouzy 膨胀-腐蚀算法）：
// 1. 先按原始局面判定明显死棋（气少、块小且气上被对方压制）；
// 2. 去掉死子后，只被一方活子完全包围的空区域整片归该方；
// 3. 其余开放空点采用经典 Bouzy 形态学（先膨胀、再腐蚀）：
//    - 靠边角或被多子合围的区域会保留为实空；
//    - 单子朝中腹开放的辐射触角会在腐蚀阶段收缩消除，避免孤子四周出现大面积虚标；
// 4. 按中国规则估算双方目数（活子 + 地，黑贴 7.5 目计入白方）。

const EMPTY = 0
const BLACK = 1
const WHITE = 2

// Bouzy 膨胀与腐蚀轮数（5 轮膨胀 + 13 轮腐蚀，兼顾边角拆二与抑制单子辐射）
const BOUZY_DILATIONS = 5
const BOUZY_EROSIONS = 13
// 棋子初始势力值（足够大以在腐蚀阶段保持稳固）
const STONE_BASE_VALUE = 128

// 死子判定参数（大块棋不轻易判死）
const DEAD_INFLUENCE_RADIUS = 3
const DEAD_MAX_LIBERTIES = 4
const DEAD_MAX_STONES = 6
const DEAD_INFLUENCE_THRESHOLD = 2

// 黑贴目，计入白方得分
const KOMI = 7.5

export interface GoSituation {
  // 每个点的归属：1 黑、-1 白、0 未定
  ownership: number[]
  // 估算为死子的棋子索引
  deadStones: number[]
  // 黑方估算目数（活子 + 地）
  blackScore: number
  // 白方估算目数（活子 + 地 + 贴目）
  whiteScore: number
}

interface GoChain {
  color: number
  stones: number[]
  liberties: Set<number>
}

function listNeighbors(index: number, boardSize: number): number[] {
  const x = index % boardSize
  const y = Math.floor(index / boardSize)
  const neighborList: number[] = []
  if (x > 0) {
    neighborList.push(index - 1)
  }
  if (x < boardSize - 1) {
    neighborList.push(index + 1)
  }
  if (y > 0) {
    neighborList.push(index - boardSize)
  }
  if (y < boardSize - 1) {
    neighborList.push(index + boardSize)
  }
  return neighborList
}

// 收集所有相连的同色棋块及其气
function collectChains(cells: number[], boardSize: number): GoChain[] {
  const visited = new Uint8Array(cells.length)
  const chainList: GoChain[] = []
  for (let start = 0; start < cells.length; start++) {
    const color = cells[start]
    if (color === EMPTY || visited[start]) {
      continue
    }
    const chain: GoChain = { color, stones: [], liberties: new Set() }
    const stack = [start]
    visited[start] = 1
    while (stack.length > 0) {
      const current = stack.pop()!
      chain.stones.push(current)
      for (const neighbor of listNeighbors(current, boardSize)) {
        if (cells[neighbor] === EMPTY) {
          chain.liberties.add(neighbor)
        } else if (cells[neighbor] === color && !visited[neighbor]) {
          visited[neighbor] = 1
          stack.push(neighbor)
        }
      }
    }
    chainList.push(chain)
  }
  return chainList
}

// 仅用于死子初判的局部压制力（黑正白负）
function computeLocalPressure(cells: number[], boardSize: number): number[] {
  const pressure = new Array<number>(cells.length).fill(0)
  const visitMark = new Int32Array(cells.length).fill(-1)
  for (let stoneIndex = 0; stoneIndex < cells.length; stoneIndex++) {
    const stone = cells[stoneIndex]
    if (stone === EMPTY) {
      continue
    }
    const sign = stone === BLACK ? 1 : -1
    visitMark[stoneIndex] = stoneIndex
    let frontier = [stoneIndex]
    for (let distance = 1; distance <= DEAD_INFLUENCE_RADIUS && frontier.length > 0; distance++) {
      const nextFrontier: number[] = []
      for (const current of frontier) {
        for (const neighbor of listNeighbors(current, boardSize)) {
          if (cells[neighbor] !== EMPTY || visitMark[neighbor] === stoneIndex) {
            continue
          }
          visitMark[neighbor] = stoneIndex
          pressure[neighbor] += sign * (DEAD_INFLUENCE_RADIUS + 1 - distance)
          nextFrontier.push(neighbor)
        }
      }
      frontier = nextFrontier
    }
  }
  return pressure
}

// 气少、棋块小且气上被对方明显压制的棋块判为死棋
function isChainDead(chain: GoChain, pressure: number[]): boolean {
  if (chain.liberties.size > DEAD_MAX_LIBERTIES || chain.stones.length > DEAD_MAX_STONES) {
    return false
  }
  const sign = chain.color === BLACK ? 1 : -1
  let libertyPressureSum = 0
  for (const liberty of chain.liberties) {
    libertyPressureSum += sign * pressure[liberty]
  }
  return libertyPressureSum / chain.liberties.size <= -DEAD_INFLUENCE_THRESHOLD
}

// Bouzy 形态学：膨胀阶段向外扩张势力，腐蚀阶段消除孤子辐射，只保留边角与围合实空
function computeBouzyField(cells: number[], boardSize: number): Int16Array {
  const pointCount = cells.length
  let field = new Int16Array(pointCount)
  for (let i = 0; i < pointCount; i++) {
    if (cells[i] === BLACK) {
      field[i] = STONE_BASE_VALUE
    } else if (cells[i] === WHITE) {
      field[i] = -STONE_BASE_VALUE
    }
  }

  // 膨胀：仅当某点周围只存在单方势力时向该方扩张
  for (let round = 0; round < BOUZY_DILATIONS; round++) {
    const next = new Int16Array(field)
    for (let i = 0; i < pointCount; i++) {
      const current = field[i]
      let blackNeighbors = 0
      let whiteNeighbors = 0
      for (const neighbor of listNeighbors(i, boardSize)) {
        if (field[neighbor] > 0) {
          blackNeighbors++
        } else if (field[neighbor] < 0) {
          whiteNeighbors++
        }
      }
      if (current >= 0 && whiteNeighbors === 0 && blackNeighbors > 0) {
        next[i] = current + blackNeighbors
      } else if (current <= 0 && blackNeighbors === 0 && whiteNeighbors > 0) {
        next[i] = current - whiteNeighbors
      }
    }
    field = next
  }

  // 腐蚀：周围每有一个非己方点就扣减 1，直至归零（棋盘边线不扣减，天然成墙）
  for (let round = 0; round < BOUZY_EROSIONS; round++) {
    const next = new Int16Array(field)
    for (let i = 0; i < pointCount; i++) {
      const current = field[i]
      if (current === 0) {
        continue
      }
      let erodeCount = 0
      for (const neighbor of listNeighbors(i, boardSize)) {
        if ((current > 0 && field[neighbor] <= 0) || (current < 0 && field[neighbor] >= 0)) {
          erodeCount++
        }
      }
      if (current > 0) {
        next[i] = Math.max(0, current - erodeCount)
      } else {
        next[i] = Math.min(0, current + erodeCount)
      }
    }
    field = next
  }

  return field
}

export function estimateGoSituation(cells: number[], boardSize: number): GoSituation {
  const pointCount = boardSize * boardSize
  const ownership = new Array<number>(pointCount).fill(0)
  if (cells.length !== pointCount) {
    return { ownership, deadStones: [], blackScore: 0, whiteScore: KOMI }
  }

  // 第一轮：按原始局面判定死棋
  const localPressure = computeLocalPressure(cells, boardSize)
  const deadStones: number[] = []
  for (const chain of collectChains(cells, boardSize)) {
    if (isChainDead(chain, localPressure)) {
      deadStones.push(...chain.stones)
    }
  }

  // 第二轮：提掉死子后用 Bouzy 算法计算归属
  const aliveCells = [...cells]
  for (const deadIndex of deadStones) {
    aliveCells[deadIndex] = EMPTY
  }
  const bouzyField = computeBouzyField(aliveCells, boardSize)

  const regionVisited = new Uint8Array(pointCount)
  for (let start = 0; start < pointCount; start++) {
    if (aliveCells[start] !== EMPTY) {
      ownership[start] = aliveCells[start] === BLACK ? 1 : -1
      continue
    }
    if (regionVisited[start]) {
      continue
    }
    // 收集连通空区域及其边界颜色
    const regionPointList: number[] = []
    let touchesBlack = false
    let touchesWhite = false
    const stack = [start]
    regionVisited[start] = 1
    while (stack.length > 0) {
      const current = stack.pop()!
      regionPointList.push(current)
      for (const neighbor of listNeighbors(current, boardSize)) {
        const neighborStone = aliveCells[neighbor]
        if (neighborStone === BLACK) {
          touchesBlack = true
        } else if (neighborStone === WHITE) {
          touchesWhite = true
        } else if (!regionVisited[neighbor]) {
          regionVisited[neighbor] = 1
          stack.push(neighbor)
        }
      }
    }
    for (const point of regionPointList) {
      if (touchesBlack && !touchesWhite) {
        ownership[point] = 1
      } else if (touchesWhite && !touchesBlack) {
        ownership[point] = -1
      } else if (bouzyField[point] > 0) {
        ownership[point] = 1
      } else if (bouzyField[point] < 0) {
        ownership[point] = -1
      }
    }
  }

  // 死子所在点一律归对方
  for (const deadIndex of deadStones) {
    ownership[deadIndex] = cells[deadIndex] === BLACK ? -1 : 1
  }

  let blackScore = 0
  let whiteScore = KOMI
  for (const owner of ownership) {
    if (owner === 1) {
      blackScore++
    } else if (owner === -1) {
      whiteScore++
    }
  }
  return { ownership, deadStones, blackScore, whiteScore }
}
