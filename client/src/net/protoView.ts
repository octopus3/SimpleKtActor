import type Long from 'long'

// 只在界面边界将 64 位 ID 转成十进制字符串。资产、时间和枚举保留 protobufjs 的原类型。
const idFields = ['runId', 'applicantId', 'replayId', 'fromPlayerId', 'guildId', 'leaderId', 'msgUid', 'opponentId', 'pendingDrawOfferBy', 'pendingUndoOfferBy', 'requesterId', 'responderId', 'playerId', 'roomId', 'senderId', 'targetId', 'targetPlayerId', 'winnerPlayerId'] as const
const ids = new Set<string>(idFields)
type IdField = typeof idFields[number]

// 元素为 64 位 ID 的列表字段
const idListFields = ['waitingPlayerIds'] as const
const idLists = new Set<string>(idListFields)
type IdListField = typeof idListFields[number]

export type ProtoView<T> = T extends Long | Uint8Array ? T
  : T extends readonly (infer E)[] ? ProtoView<E>[]
  : T extends object ? { [K in keyof T]: K extends IdField ? string : K extends IdListField ? string[] : ProtoView<T[K]> }
  : T

export function decodeView<T>(type: {
  decode(bytes: Uint8Array): T
  toObject(message: T, options: { defaults: boolean }): Record<string, unknown>
}, bytes: Uint8Array): ProtoView<T> {
  const data = type.toObject(type.decode(bytes), { defaults: true })
  function normalize(record: Record<string, unknown>): void {
    for (const [key, value] of Object.entries(record)) {
      if (ids.has(key)) {
        const id = String(value ?? 0)
        record[key] = id === '0' ? '' : id
      } else if (idLists.has(key) && Array.isArray(value)) {
        record[key] = value.map((entry) => String(entry))
      } else if (Array.isArray(value)) {
        for (const entry of value) {
          if (entry && typeof entry === 'object') normalize(entry)
        }
      } else if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
        normalize(value as Record<string, unknown>)
      }
    }
  }
  normalize(data)
  return data as ProtoView<T>
}
