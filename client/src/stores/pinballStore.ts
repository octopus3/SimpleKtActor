import { defineStore } from 'pinia'
import { ref } from 'vue'
import { proto } from '../proto/game_proto'
import { errorCodeText } from '../net/errorText'
import { useGameStore } from './gameStore'
import type { PinballPlacementState } from '../pinball/PinballWorld'

export interface PinballRunState {
  runId: string
  version: number
  phase: number
  round: number
  totalRounds: number
  targetScore: number
  slotCount: number
  maxSlotCount: number
  bestRoundScore: number
  balls: { split: boolean; giant: boolean; rainbow: boolean }[]
  rewardChoices: number[]
  obstacles: number[]
  placements: PinballPlacementState[]
  seed: number
}

export interface PinballRecordState {
  runId: string
  reason: number
  round: number
  score: number
  rewardBeans: number
}

export interface PinballProfileState {
  highestScore: number
  totalGames: number
  winGames: number
  run: PinballRunState | null
  records: PinballRecordState[]
  beansPerRound: number
  winBonusBeans: number
  dailyBeanLimit: number
}

const REQUEST_TIMEOUT_MS = 8000

export const usePinballStore = defineStore('pinball', () => {
  const gameStore = useGameStore()
  const profile = ref<PinballProfileState | null>(null)
  const pending = ref(false)
  const error = ref('')
  // 回合结束后尚未得到服务端确认的结算请求
  const unsettledRound = ref<{ runId: string; version: number; round: number; score: number } | null>(null)
  let timeoutId: number | undefined

  function clearTimeoutTimer(): void {
    if (timeoutId !== undefined) {
      window.clearTimeout(timeoutId)
      timeoutId = undefined
    }
  }

  function send(msgId: proto.MsgId, body: Uint8Array = new Uint8Array()): boolean {
    if (pending.value) {
      return false
    }
    try {
      gameStore.sendProto(msgId, body)
    } catch (exception) {
      error.value = exception instanceof Error ? exception.message : '发送失败，请重试'
      return false
    }
    pending.value = true
    error.value = ''
    timeoutId = window.setTimeout(() => {
      pending.value = false
      timeoutId = undefined
      error.value = '服务器响应超时，请点击刷新重试'
    }, REQUEST_TIMEOUT_MS)
    return true
  }

  function loadInfo(): boolean {
    return send(proto.MsgId.MsgPinballInfoReq, proto.PinballInfoReq.encode({}).finish())
  }

  function startRun(): boolean {
    return send(proto.MsgId.MsgPinballStartReq, proto.PinballStartReq.encode({}).finish())
  }

  function deploy(placements: PinballPlacementState[]): boolean {
    const run = profile.value?.run
    if (!run) {
      return false
    }
    const request = proto.PinballDeployReq.fromObject({ runId: run.runId, version: run.version, placements })
    if (!send(proto.MsgId.MsgPinballDeployReq, proto.PinballDeployReq.encode(request).finish())) {
      return false
    }
    // 先显示新布局避免拖动后闪回，服务端回包会带上最终存档覆盖
    run.placements = placements
    return true
  }

  // 后续接入广告时，在观看广告成功后调用此请求
  function addSlot(obstacle: number): boolean {
    const run = profile.value?.run
    if (!run) {
      return false
    }
    const request = proto.PinballAddSlotReq.fromObject({ runId: run.runId, version: run.version, obstacle })
    return send(proto.MsgId.MsgPinballAddSlotReq, proto.PinballAddSlotReq.encode(request).finish())
  }

  function settleRound(score: number): void {
    const run = profile.value?.run
    if (!run) {
      return
    }
    unsettledRound.value = { runId: run.runId, version: run.version, round: run.round, score }
    retrySettle()
  }

  function retrySettle(): boolean {
    if (!unsettledRound.value) {
      return false
    }
    const request = proto.PinballRoundSettleReq.fromObject(unsettledRound.value)
    return send(proto.MsgId.MsgPinballRoundSettleReq, proto.PinballRoundSettleReq.encode(request).finish())
  }

  function chooseReward(reward: number): boolean {
    const run = profile.value?.run
    if (!run) {
      return false
    }
    const request = proto.PinballRewardReq.fromObject({ runId: run.runId, version: run.version, reward })
    return send(proto.MsgId.MsgPinballRewardReq, proto.PinballRewardReq.encode(request).finish())
  }

  function abandon(): boolean {
    const run = profile.value?.run
    if (!run) {
      return false
    }
    const request = proto.PinballAbandonReq.fromObject({ runId: run.runId, version: run.version })
    return send(proto.MsgId.MsgPinballAbandonReq, proto.PinballAbandonReq.encode(request).finish())
  }

  function applyProfile(source: proto.IPinballProfile): void {
    const run = source.run
    profile.value = {
      highestScore: Number(source.highestScore ?? 0),
      totalGames: source.totalGames ?? 0,
      winGames: source.winGames ?? 0,
      run: run
        ? {
            runId: String(run.runId ?? ''),
            version: run.version ?? 0,
            phase: run.phase ?? 0,
            round: run.round ?? 1,
            totalRounds: run.totalRounds ?? 0,
            targetScore: run.targetScore ?? 0,
            slotCount: run.slotCount ?? 0,
            maxSlotCount: run.maxSlotCount ?? 0,
            bestRoundScore: Number(run.bestRoundScore ?? 0),
            balls: (run.balls ?? []).map((ball) => ({
              split: !!ball.split,
              giant: !!ball.giant,
              rainbow: !!ball.rainbow,
            })),
            rewardChoices: [...(run.rewardChoices ?? [])],
            obstacles: [...(run.obstacles ?? [])],
            placements: (run.placements ?? []).map((placement) => ({
              obstacle: placement.obstacle ?? 0,
              x: placement.x ?? 0,
              y: placement.y ?? 0,
            })),
            seed: run.seed ?? 0,
          }
        : null,
      records: (source.records ?? []).map((record) => ({
        runId: String(record.runId ?? ''),
        reason: record.reason ?? 0,
        round: record.round ?? 0,
        score: Number(record.score ?? 0),
        rewardBeans: record.rewardBeans ?? 0,
      })),
      beansPerRound: source.beansPerRound ?? 0,
      winBonusBeans: source.winBonusBeans ?? 0,
      dailyBeanLimit: source.dailyBeanLimit ?? 0,
    }
  }

  function reset(): void {
    clearTimeoutTimer()
    profile.value = null
    pending.value = false
    error.value = ''
    unsettledRound.value = null
  }

  gameStore.registerResetListener(reset)
  gameStore.registerMessageListener((msgId, body) => {
    let response: proto.IPinballInfoResp
    switch (msgId) {
      case proto.MsgId.MsgPinballInfoResp:
        response = proto.PinballInfoResp.decode(body)
        break
      case proto.MsgId.MsgPinballStartResp:
        response = proto.PinballStartResp.decode(body)
        break
      case proto.MsgId.MsgPinballDeployResp:
        response = proto.PinballDeployResp.decode(body)
        break
      case proto.MsgId.MsgPinballAddSlotResp:
        response = proto.PinballAddSlotResp.decode(body)
        break
      case proto.MsgId.MsgPinballRoundSettleResp:
        response = proto.PinballRoundSettleResp.decode(body)
        break
      case proto.MsgId.MsgPinballRewardResp:
        response = proto.PinballRewardResp.decode(body)
        break
      case proto.MsgId.MsgPinballAbandonResp:
        response = proto.PinballAbandonResp.decode(body)
        break
      default:
        return
    }
    clearTimeoutTimer()
    pending.value = false
    if (response.profile) {
      applyProfile(response.profile)
    }
    const code = response.code ?? proto.ErrorCode.ErrOk
    error.value = code === proto.ErrorCode.ErrOk ? '' : errorCodeText(code)

    const unsettled = unsettledRound.value
    if (unsettled) {
      const currentRun = profile.value?.run
      const stillSameRound = !!currentRun &&
        currentRun.runId === unsettled.runId &&
        currentRun.version === unsettled.version &&
        currentRun.round === unsettled.round
      if (!stillSameRound || msgId === proto.MsgId.MsgPinballRoundSettleResp) {
        unsettledRound.value = null
      }
    }
  })

  return {
    profile,
    pending,
    error,
    unsettledRound,
    loadInfo,
    startRun,
    deploy,
    addSlot,
    settleRound,
    retrySettle,
    chooseReward,
    abandon,
  }
})
