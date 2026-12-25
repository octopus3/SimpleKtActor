// 围棋形势判断（纯前端估算）：
// 1. 势力只沿空点向外传播并随距离衰减，棋子会阻挡传播，避免势力穿墙；
// 2. 死子按整块棋判断：气少、棋块小且气所在位置被对方势力压制的棋块才判为死棋；
// 3. 去掉死子后，只被一方活子包围的空区域整片归该方，其余空点按势力强弱归属；
// 4. 按中国规则估算双方目数（活子 + 地，白方加贴目）。

const EMPTY = 0
const BLACK = 1
const WHITE = 2

// 势力沿空点传播的最大步数
const INFLUENCE_RADIUS = 4
// 空点势力绝对值达到该值才计为某方的地
const TERRITORY_THRESHOLD = 3
// 判为死棋的最多气数与最多棋子数（大块棋不轻易判死）
const DEAD_MAX_LIBERTIES = 4
const DEAD_MAX_STONES = 6
// 棋块的气上平均被对方势力压制超过该值才判为死棋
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

// 每颗棋子沿空点做广度优先传播势力（黑正白负），第 d 步贡献 INFLUENCE_RADIUS + 1 - d
function computeInfluence(cells: number[], boardSize: number): number[] {
  const influence = new Array<number>(cells.length).fill(0)
  const visitMark = new Int32Array(cells.length).fill(-1)
  for (let stoneIndex = 0; stoneIndex < cells.length; stoneIndex++) {
    const stone = cells[stoneIndex]
    if (stone === EMPTY) {
      continue
    }
    const sign = stone === BLACK ? 1 : -1
    visitMark[stoneIndex] = stoneIndex
    let frontier = [stoneIndex]
    for (let distance = 1; distance <= INFLUENCE_RADIUS && frontier.length > 0; distance++) {
      const nextFrontier: number[] = []
      for (const current of frontier) {
        for (const neighbor of listNeighbors(current, boardSize)) {
          if (cells[neighbor] !== EMPTY || visitMark[neighbor] === stoneIndex) {
            continue
          }
          visitMark[neighbor] = stoneIndex
          influence[neighbor] += sign * (INFLUENCE_RADIUS + 1 - distance)
          nextFrontier.push(neighbor)
        }
      }
      frontier = nextFrontier
    }
  }
  return influence
}

// 气少、棋块小且气上被对方势力明显压制的棋块判为死棋
function isChainDead(chain: GoChain, influence: number[]): boolean {
  if (chain.liberties.size > DEAD_MAX_LIBERTIES || chain.stones.length > DEAD_MAX_STONES) {
    return false
  }
  const sign = chain.color === BLACK ? 1 : -1
  let libertyInfluenceSum = 0
  for (const liberty of chain.liberties) {
    libertyInfluenceSum += sign * influence[liberty]
  }
  return libertyInfluenceSum / chain.liberties.size <= -DEAD_INFLUENCE_THRESHOLD
}

export function estimateGoSituation(cells: number[], boardSize: number): GoSituation {
  const pointCount = boardSize * boardSize
  const ownership = new Array<number>(pointCount).fill(0)
  if (cells.length !== pointCount) {
    return { ownership, deadStones: [], blackScore: 0, whiteScore: KOMI }
  }

  // 第一轮：按原始局面判定死棋
  const rawInfluence = computeInfluence(cells, boardSize)
  const deadStones: number[] = []
  for (const chain of collectChains(cells, boardSize)) {
    if (isChainDead(chain, rawInfluence)) {
      deadStones.push(...chain.stones)
    }
  }

  // 第二轮：提掉死子后重新计算势力与地
  const aliveCells = [...cells]
  for (const deadIndex of deadStones) {
    aliveCells[deadIndex] = EMPTY
  }
  const aliveInfluence = computeInfluence(aliveCells, boardSize)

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
      } else if (aliveInfluence[point] >= TERRITORY_THRESHOLD) {
        ownership[point] = 1
      } else if (aliveInfluence[point] <= -TERRITORY_THRESHOLD) {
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
