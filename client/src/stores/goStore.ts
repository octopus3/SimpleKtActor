import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { proto } from '../proto/game_proto'
import { decodeView, type ProtoView } from '../net/protoView'
import { errorCodeText } from '../net/errorText'
import { globalConfig } from '../config/globalConfig'
import { estimateGoSituation, type GoSituation } from '../utils/goSituation'
import { useGameStore } from './gameStore'

export const useGoStore = defineStore('go', () => {
  const gameStore = useGameStore()

  // ==================== 匹配状态 ====================
  const matching = ref(false)
  const matchQueueSize = ref(0)

  // ==================== 房间与棋盘状态 ====================
  const roomId = ref('')
  const boardSize = ref(19)
  const roomPlayers = ref<ProtoView<proto.IGoRoomPlayerInfo>[]>([])
  const board = ref<number[]>([])
  const currentTurn = ref<number>(proto.GoPieceColor.GoBlack)
  const lastMove = ref<ProtoView<proto.IGoMoveRecord> | null>(null)
  const totalSteps = ref(0)
  const consecutivePasses = ref(0)
  const blackCaptured = ref(0)
  const whiteCaptured = ref(0)
  const roomFinished = ref(false)
  const pendingDrawOfferBy = ref('')
  const incomingDrawOffer = ref<{ fromPlayerId: string; fromNickname: string } | null>(null)
  const pendingUndoOfferBy = ref('')
  const incomingUndoOffer = ref<{ fromPlayerId: string; fromNickname: string } | null>(null)
  const finishData = ref<ProtoView<proto.IGoFinishPush> | null>(null)
  // 服务端正在判定死子（申请数子或双方连续虚着后）
  const countingComputing = ref(false)
  // 待确认的数子结果
  const countingOffer = ref<ProtoView<proto.IGoCountingOfferPush> | null>(null)
  // 有人不同意数子结果时的提示文案
  const countingRejectNotice = ref('')

  // ==================== 形势判断 ====================
  const situationVisible = ref(false)
  const situationLoading = ref(false)
  const situationResult = ref<GoSituation | null>(null)
  // 结果是否来自服务端 KataGo（否则为前端粗略估算）
  const situationFromEngine = ref(false)

  // ==================== 72 小时棋谱回放 ====================
  const replayGames = ref<ProtoView<proto.IGoReplaySummary>[]>([])
  const selectedReplay = ref<ProtoView<proto.IGoReplaySummary> | null>(null)
  const replayPlayResp = ref<ProtoView<proto.IGoReplayPlayResp> | null>(null)
  const replayLoading = ref(false)
  const replayError = ref('')
  let replayVisible = false

  const myRoomPlayer = computed(() => roomPlayers.value.find((p) => p.brief?.playerId === gameStore.myPlayerId) ?? null)
  const isMyTurn = computed(() => !roomFinished.value && !!myRoomPlayer.value && myRoomPlayer.value.color === currentTurn.value)
  const countingInProgress = computed(() => countingComputing.value || !!countingOffer.value)
  const needMyCountingConfirm = computed(() => !!countingOffer.value?.waitingPlayerIds?.includes(gameStore.myPlayerId))

  function send(msgId: proto.MsgId, body?: Uint8Array) {
    gameStore.sendProto(msgId, body)
  }

  function startMatch() {
    send(proto.MsgId.MsgGoMatchStartReq, proto.GoMatchStartReq.encode({}).finish())
  }

  function cancelMatch() {
    send(proto.MsgId.MsgGoMatchCancelReq, proto.GoMatchCancelReq.encode({}).finish())
  }

  function makeMove(x: number, y: number) {
    if (!isMyTurn.value) {
      return
    }
    send(proto.MsgId.MsgGoMoveReq, proto.GoMoveReq.encode({ x, y }).finish())
  }

  function pass() {
    send(proto.MsgId.MsgGoPassReq, proto.GoPassReq.encode({}).finish())
  }

  function resign() {
    send(proto.MsgId.MsgGoResignReq, proto.GoResignReq.encode({}).finish())
  }

  function offerDraw() {
    send(proto.MsgId.MsgGoDrawReq, proto.GoDrawReq.encode({}).finish())
  }

  function respondDraw(accept: boolean) {
    if (accept) {
      send(proto.MsgId.MsgGoDrawAgreeReq, proto.GoDrawAgreeReq.encode({}).finish())
    } else {
      send(proto.MsgId.MsgGoDrawDisagreeReq, proto.GoDrawDisagreeReq.encode({}).finish())
    }
    incomingDrawOffer.value = null
  }

  function requestCounting() {
    send(proto.MsgId.MsgGoCountingReq, proto.GoCountingReq.encode({}).finish())
  }

  function respondCounting(accept: boolean) {
    send(proto.MsgId.MsgGoCountingRespondReq, proto.GoCountingRespondReq.encode({ accept }).finish())
  }

  function dismissCountingReject() {
    countingRejectNotice.value = ''
  }

  function requestSituation() {
    situationVisible.value = true
    situationLoading.value = true
    situationResult.value = null
    send(proto.MsgId.MsgGoSituationReq, proto.GoSituationReq.encode({}).finish())
  }

  // 棋盘任何变化都会让判断结果过期，直接关闭
  function closeSituation() {
    situationVisible.value = false
    situationLoading.value = false
    situationResult.value = null
  }

  function applySituationResp(resp: ProtoView<proto.IGoSituationResp>) {
    if (!situationVisible.value || !situationLoading.value) {
      return
    }
    situationLoading.value = false
    if (resp.code === proto.ErrorCode.GoSituationUnavailable) {
      situationFromEngine.value = false
      situationResult.value = estimateGoSituation(board.value, boardSize.value)
      return
    }
    if (resp.code !== proto.ErrorCode.ErrOk) {
      closeSituation()
      gameStore.showToast(errorCodeText(resp.code), true)
      return
    }
    if ((resp.step ?? 0) !== totalSteps.value) {
      closeSituation()
      return
    }
    situationFromEngine.value = true
    situationResult.value = {
      ownership: resp.ownership ?? [],
      deadStones: resp.deadStones ?? [],
      blackScore: (resp.blackScore ?? 0) / 10,
      whiteScore: (resp.whiteScore ?? 0) / 10,
    }
  }

  function nicknameOfRoomPlayer(playerId?: string | null): string {
    return roomPlayers.value.find((p) => p.brief?.playerId === playerId)?.brief?.nickname || '对手'
  }

  function requestUndo() {
    send(proto.MsgId.MsgGoUndoReq, proto.GoUndoReq.encode({}).finish())
  }

  function respondUndo(accept: boolean) {
    send(proto.MsgId.MsgGoUndoRespondReq, proto.GoUndoRespondReq.encode({ accept }).finish())
    incomingUndoOffer.value = null
  }

  function closeReplay() {
    replayVisible = false
    replayGames.value = []
    selectedReplay.value = null
    replayPlayResp.value = null
    replayLoading.value = false
    replayError.value = ''
  }

  function requestReplayList() {
    replayVisible = true
    selectedReplay.value = null
    replayPlayResp.value = null
    replayError.value = ''
    replayLoading.value = true
    send(proto.MsgId.MsgGoReplayListReq)
  }

  function openReplay(game: ProtoView<proto.IGoReplaySummary>) {
    selectedReplay.value = game
    replayPlayResp.value = null
    replayError.value = ''
    replayLoading.value = true
    send(proto.MsgId.MsgGoReplayPlayReq, proto.GoReplayPlayReq.encode(
      proto.GoReplayPlayReq.fromObject({ replayId: game.replayId }),
    ).finish())
  }

  // 逻辑时钟推进后剔除已满 72 小时的棋谱，正在播放的也一并关闭
  function expireReplays(now: number) {
    if (!replayVisible) return
    if (replayGames.value.some((game) => Number(game.expiresAt) <= now)) {
      replayGames.value = replayGames.value.filter((game) => Number(game.expiresAt) > now)
    }
    if (selectedReplay.value && Number(selectedReplay.value.expiresAt) <= now) {
      selectedReplay.value = null
      replayPlayResp.value = null
      replayLoading.value = false
      replayError.value = '棋谱已满 72 小时，无法继续回放。'
    }
  }

  function clearRoom() {
    roomId.value = ''
    roomPlayers.value = []
    board.value = []
    currentTurn.value = proto.GoPieceColor.GoBlack
    lastMove.value = null
    totalSteps.value = 0
    consecutivePasses.value = 0
    blackCaptured.value = 0
    whiteCaptured.value = 0
    roomFinished.value = false
    pendingDrawOfferBy.value = ''
    incomingDrawOffer.value = null
    pendingUndoOfferBy.value = ''
    incomingUndoOffer.value = null
    finishData.value = null
    countingComputing.value = false
    countingOffer.value = null
    countingRejectNotice.value = ''
    closeSituation()
  }

  function leaveFinishedRoom() {
    clearRoom()
    gameStore.roomChats = []
    gameStore.activeGameType = proto.GameType.GameUnknown
    gameStore.stage = 'lobby'
  }

  function resetAll() {
    matching.value = false
    matchQueueSize.value = 0
    clearRoom()
    closeReplay()
  }

  function enterRoomStage() {
    gameStore.activeGameType = proto.GameType.GameGo
    gameStore.stage = 'room'
  }

  function applySnapshot(snap: ProtoView<proto.IGoRoomSnapshotPush>) {
    matching.value = false
    roomId.value = snap.roomId || ''
    boardSize.value = snap.boardSize || 19
    roomPlayers.value = snap.players || []
    board.value = snap.board?.length ? [...snap.board] : new Array(boardSize.value * boardSize.value).fill(0)
    currentTurn.value = snap.currentTurn ?? proto.GoPieceColor.GoEmpty
    lastMove.value = snap.lastMove ?? null
    totalSteps.value = snap.totalSteps || 0
    consecutivePasses.value = snap.consecutivePasses || 0
    blackCaptured.value = snap.blackCaptured || 0
    whiteCaptured.value = snap.whiteCaptured || 0
    roomFinished.value = !!snap.finished
    pendingDrawOfferBy.value = snap.pendingDrawOfferBy || ''
    pendingUndoOfferBy.value = snap.pendingUndoOfferBy || ''
    if (!pendingUndoOfferBy.value) {
      incomingUndoOffer.value = null
    }
    countingComputing.value = !!snap.countingComputing
    countingOffer.value = snap.pendingCounting ?? null
    closeSituation()
    gameStore.roomChats = snap.recentChats || []
    // 重连时若对手的求和仍待回应，恢复求和确认弹窗
    if (pendingDrawOfferBy.value && pendingDrawOfferBy.value !== gameStore.myPlayerId) {
      const offerPlayer = roomPlayers.value.find((p) => p.brief?.playerId === pendingDrawOfferBy.value)
      incomingDrawOffer.value = { fromPlayerId: pendingDrawOfferBy.value, fromNickname: offerPlayer?.brief?.nickname || '对手' }
    } else {
      incomingDrawOffer.value = null
    }
    enterRoomStage()
  }

  function applyMove(push: ProtoView<proto.IGoMovePush>) {
    closeSituation()
    const move = push.move
    if (move && !move.isPass) {
      const nextBoard = [...board.value]
      nextBoard[(move.y ?? 0) * boardSize.value + (move.x ?? 0)] = move.color ?? 0
      for (const capturedIndex of push.captured || []) {
        nextBoard[capturedIndex] = proto.GoPieceColor.GoEmpty
      }
      board.value = nextBoard
    }
    lastMove.value = move ?? null
    totalSteps.value = move?.step ?? totalSteps.value
    blackCaptured.value = push.blackCaptured || 0
    whiteCaptured.value = push.whiteCaptured || 0
    consecutivePasses.value = push.consecutivePasses || 0
    currentTurn.value = push.nextTurn ?? proto.GoPieceColor.GoEmpty
    // 任意一手都会让未回应的求和与悔棋失效
    pendingDrawOfferBy.value = ''
    incomingDrawOffer.value = null
    pendingUndoOfferBy.value = ''
    incomingUndoOffer.value = null
    // 双方连续各虚着一次，服务端随即进入数子判定
    if (consecutivePasses.value >= 2 && currentTurn.value === proto.GoPieceColor.GoEmpty) {
      countingComputing.value = !countingOffer.value
      gameStore.showToast('双方连续虚着，正在判定死子并数子...')
      return
    }
    if (move?.isPass && move.playerId !== gameStore.myPlayerId && !roomFinished.value) {
      gameStore.showToast('对手选择了虚着（停一手）')
    }
  }

  // 只有错误码需要提示的简单回包
  const codeOnlyRespTypes: Partial<Record<number, { decode(bytes: Uint8Array): { code?: number | null } }>> = {
    [proto.MsgId.MsgGoMoveResp]: proto.GoMoveResp,
    [proto.MsgId.MsgGoPassResp]: proto.GoPassResp,
    [proto.MsgId.MsgGoResignResp]: proto.GoResignResp,
    [proto.MsgId.MsgGoDrawAgreeResp]: proto.GoDrawAgreeResp,
    [proto.MsgId.MsgGoDrawDisagreeResp]: proto.GoDrawDisagreeResp,
    [proto.MsgId.MsgGoCountingRespondResp]: proto.GoCountingRespondResp,
    [proto.MsgId.MsgGoUndoRespondResp]: proto.GoUndoRespondResp,
  }

  gameStore.registerResetListener(resetAll)

  gameStore.registerMessageListener((msgId, body) => {
    const codeOnlyRespType = codeOnlyRespTypes[msgId]
    if (codeOnlyRespType) {
      const code = codeOnlyRespType.decode(body).code ?? proto.ErrorCode.ErrOk
      if (code !== proto.ErrorCode.ErrOk) {
        gameStore.showToast(errorCodeText(code), true)
      }
      return
    }
    switch (msgId) {
      case proto.MsgId.MsgGoMatchStartResp: {
        const resp = decodeView(proto.GoMatchStartResp, body)
        if (resp.code !== proto.ErrorCode.ErrOk) {
          gameStore.showToast(errorCodeText(resp.code), true)
          return
        }
        // 即时配对时匹配成功推送可能先到，已在房间则不再标记匹配中
        if (!roomId.value) {
          matching.value = true
          matchQueueSize.value = resp.queueSize || 1
        }
        gameStore.showToast(`已加入围棋匹配（预扣 ${globalConfig.matchEntryFee} 豆）`)
        break
      }
      case proto.MsgId.MsgGoMatchCancelResp: {
        const resp = decodeView(proto.GoMatchCancelResp, body)
        matching.value = false
        if (resp.code === proto.ErrorCode.ErrOk) {
          gameStore.showToast(`已取消围棋匹配并退还 ${globalConfig.matchEntryFee} 豆`)
        } else {
          gameStore.showToast(errorCodeText(resp.code), true)
        }
        break
      }
      case proto.MsgId.MsgGoMatchSuccessPush: {
        const push = decodeView(proto.GoMatchSuccessPush, body)
        matching.value = false
        // Room 建房时的首帧快照可能先于本推送到达，同一房间不能清空已收到的棋盘
        if (roomId.value !== push.roomId) {
          clearRoom()
          roomId.value = push.roomId || ''
        }
        enterRoomStage()
        gameStore.showToast(`匹配成功！对手：${push.opponentName}，您执${push.myColor === proto.GoPieceColor.GoBlack ? '黑先手' : '白后手'}`)
        break
      }
      case proto.MsgId.MsgGoRoomSnapshotPush: {
        applySnapshot(decodeView(proto.GoRoomSnapshotPush, body))
        break
      }
      case proto.MsgId.MsgGoMovePush: {
        applyMove(decodeView(proto.GoMovePush, body))
        break
      }
      case proto.MsgId.MsgGoDrawResp: {
        const resp = decodeView(proto.GoDrawResp, body)
        if (resp.code === proto.ErrorCode.ErrOk) {
          pendingDrawOfferBy.value = gameStore.myPlayerId
          gameStore.showToast('已向对手发起求和，等待对方回应')
        } else {
          gameStore.showToast(errorCodeText(resp.code), true)
        }
        break
      }
      case proto.MsgId.MsgGoDrawOfferPush: {
        const push = decodeView(proto.GoDrawOfferPush, body)
        pendingDrawOfferBy.value = push.fromPlayerId || ''
        incomingDrawOffer.value = { fromPlayerId: push.fromPlayerId || '', fromNickname: push.fromNickname || '对手' }
        break
      }
      case proto.MsgId.MsgGoDrawResultPush: {
        const push = decodeView(proto.GoDrawResultPush, body)
        pendingDrawOfferBy.value = ''
        incomingDrawOffer.value = null
        if (!push.accepted && push.responderId !== gameStore.myPlayerId) {
          gameStore.showToast('对手拒绝了求和请求')
        }
        break
      }
      case proto.MsgId.MsgGoCountingResp: {
        const resp = decodeView(proto.GoCountingResp, body)
        if (resp.code !== proto.ErrorCode.ErrOk) {
          gameStore.showToast(errorCodeText(resp.code), true)
          return
        }
        // 未接入引擎时判定极快，结果推送可能先于本回包到达
        if (!countingOffer.value && !roomFinished.value) {
          countingComputing.value = true
        }
        gameStore.showToast('已申请数子，正在判定死子...')
        break
      }
      case proto.MsgId.MsgGoCountingOfferPush: {
        countingComputing.value = false
        countingOffer.value = decodeView(proto.GoCountingOfferPush, body)
        countingRejectNotice.value = ''
        closeSituation()
        break
      }
      case proto.MsgId.MsgGoCountingResultPush: {
        const push = decodeView(proto.GoCountingResultPush, body)
        countingComputing.value = false
        countingOffer.value = null
        if (!push.accepted) {
          currentTurn.value = push.nextTurn ?? proto.GoPieceColor.GoEmpty
          consecutivePasses.value = 0
          countingRejectNotice.value = push.responderId === gameStore.myPlayerId
            ? '您不同意数子结果，对局继续'
            : `${nicknameOfRoomPlayer(push.responderId)} 不同意数子结果，对局继续`
        }
        break
      }
      case proto.MsgId.MsgGoSituationResp: {
        applySituationResp(decodeView(proto.GoSituationResp, body))
        break
      }
      case proto.MsgId.MsgGoUndoResp: {
        const resp = decodeView(proto.GoUndoResp, body)
        if (resp.code !== proto.ErrorCode.ErrOk) {
          gameStore.showToast(errorCodeText(resp.code), true)
        }
        break
      }
      case proto.MsgId.MsgGoUndoOfferPush: {
        const push = decodeView(proto.GoUndoOfferPush, body)
        pendingUndoOfferBy.value = push.fromPlayerId || ''
        incomingUndoOffer.value = push
        break
      }
      case proto.MsgId.MsgGoUndoResultPush: {
        const push = decodeView(proto.GoUndoResultPush, body)
        pendingUndoOfferBy.value = ''
        incomingUndoOffer.value = null
        if (push.accepted) {
          closeSituation()
          gameStore.showToast(push.responderId === gameStore.myPlayerId ? '已同意对手悔棋' : '对手已同意悔棋，请重新落子')
        } else {
          gameStore.showToast(push.responderId === gameStore.myPlayerId ? '已拒绝对手悔棋' : '对手拒绝了您的悔棋申请')
        }
        break
      }
      case proto.MsgId.MsgGoFinishPush: {
        const push = decodeView(proto.GoFinishPush, body)
        roomFinished.value = true
        currentTurn.value = proto.GoPieceColor.GoEmpty
        pendingDrawOfferBy.value = ''
        incomingDrawOffer.value = null
        pendingUndoOfferBy.value = ''
        incomingUndoOffer.value = null
        countingComputing.value = false
        countingOffer.value = null
        countingRejectNotice.value = ''
        closeSituation()
        finishData.value = push
        break
      }
      case proto.MsgId.MsgGoPlayerStatusPush: {
        const push = decodeView(proto.GoPlayerStatusPush, body)
        roomPlayers.value = roomPlayers.value.map((p) =>
          p.brief?.playerId === push.playerId ? { ...p, online: !!push.online } : p,
        )
        gameStore.showToast(push.online ? '对手已重新连回房间' : '对手已离线（对局保留，等待重连）')
        break
      }
      case proto.MsgId.MsgGoReplayListResp: {
        if (!replayVisible || selectedReplay.value) break
        const resp = decodeView(proto.GoReplayListResp, body)
        replayLoading.value = false
        if (resp.code !== proto.ErrorCode.ErrOk) {
          replayError.value = errorCodeText(resp.code)
          break
        }
        replayGames.value = (resp.games || []).filter((game) => Number(game.expiresAt) > gameStore.serverTimeMillis)
        break
      }
      case proto.MsgId.MsgGoReplayPlayResp: {
        const resp = decodeView(proto.GoReplayPlayResp, body)
        if (!replayVisible || !selectedReplay.value || resp.replayId !== selectedReplay.value.replayId) break
        replayLoading.value = false
        if (resp.code !== proto.ErrorCode.ErrOk) {
          if (resp.code === proto.ErrorCode.GoReplayUnavailable) {
            replayGames.value = replayGames.value.filter((game) => game.replayId !== resp.replayId)
          }
          selectedReplay.value = null
          replayError.value = errorCodeText(resp.code)
          break
        }
        replayPlayResp.value = resp
        break
      }
    }
  })

  gameStore.registerClockListener(expireReplays)

  return {
    matching,
    matchQueueSize,
    roomId,
    boardSize,
    roomPlayers,
    board,
    currentTurn,
    lastMove,
    totalSteps,
    consecutivePasses,
    blackCaptured,
    whiteCaptured,
    roomFinished,
    pendingDrawOfferBy,
    incomingDrawOffer,
    pendingUndoOfferBy,
    incomingUndoOffer,
    finishData,
    countingComputing,
    countingOffer,
    countingRejectNotice,
    situationVisible,
    situationLoading,
    situationResult,
    situationFromEngine,
    myRoomPlayer,
    isMyTurn,
    countingInProgress,
    needMyCountingConfirm,
    startMatch,
    cancelMatch,
    makeMove,
    pass,
    resign,
    offerDraw,
    respondDraw,
    requestCounting,
    respondCounting,
    dismissCountingReject,
    requestSituation,
    closeSituation,
    requestUndo,
    respondUndo,
    leaveFinishedRoom,
    replayGames,
    selectedReplay,
    replayPlayResp,
    replayLoading,
    replayError,
    requestReplayList,
    openReplay,
    closeReplay,
  }
})
