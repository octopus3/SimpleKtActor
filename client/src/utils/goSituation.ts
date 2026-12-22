// 围棋形势判断（纯前端估算）：每颗棋子向周围辐射随距离衰减的势力，汇总后判定各点归属，按中国规则估算双方目数

const EMPTY = 0
const BLACK = 1
const WHITE = 2

// 势力辐射半径（曼哈顿距离）
const INFLUENCE_RADIUS = 4
// 空点势力绝对值达到该值才计为某方的地
const TERRITORY_THRESHOLD = 3
// 棋子所在点被对方势力压过该值视为死子
const DEAD_STONE_THRESHOLD = 4
// 白方贴目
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

export function estimateGoSituation(cells: number[], boardSize: number): GoSituation {
  const influence = new Array<number>(cells.length).fill(0)
  for (let index = 0; index < cells.length; index++) {
    const stone = cells[index]
    if (stone === EMPTY) {
      continue
    }
    const sign = stone === BLACK ? 1 : -1
    const stoneX = index % boardSize
    const stoneY = Math.floor(index / boardSize)
    for (let dy = -INFLUENCE_RADIUS; dy <= INFLUENCE_RADIUS; dy++) {
      for (let dx = -INFLUENCE_RADIUS; dx <= INFLUENCE_RADIUS; dx++) {
        const distance = Math.abs(dx) + Math.abs(dy)
        const targetX = stoneX + dx
        const targetY = stoneY + dy
        if (distance > INFLUENCE_RADIUS || targetX < 0 || targetY < 0 || targetX >= boardSize || targetY >= boardSize) {
          continue
        }
        influence[targetY * boardSize + targetX] += sign * (INFLUENCE_RADIUS + 1 - distance)
      }
    }
  }

  const ownership = new Array<number>(cells.length).fill(0)
  const deadStones: number[] = []
  let blackScore = 0
  let whiteScore = KOMI
  for (let index = 0; index < cells.length; index++) {
    const stone = cells[index]
    const pointInfluence = influence[index]
    if (stone === BLACK && pointInfluence <= -DEAD_STONE_THRESHOLD) {
      deadStones.push(index)
      ownership[index] = -1
    } else if (stone === WHITE && pointInfluence >= DEAD_STONE_THRESHOLD) {
      deadStones.push(index)
      ownership[index] = 1
    } else if (stone === BLACK) {
      ownership[index] = 1
    } else if (stone === WHITE) {
      ownership[index] = -1
    } else if (pointInfluence >= TERRITORY_THRESHOLD) {
      ownership[index] = 1
    } else if (pointInfluence <= -TERRITORY_THRESHOLD) {
      ownership[index] = -1
    }
    if (ownership[index] === 1) {
      blackScore++
    } else if (ownership[index] === -1) {
      whiteScore++
    }
  }
  return { ownership, deadStones, blackScore, whiteScore }
}
