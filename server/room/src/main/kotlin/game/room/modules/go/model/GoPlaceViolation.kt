package game.room.modules.go.model

import game.proto.ErrorCode

/*
 功能：围棋落子违规类型及其对应的客户端错误码。
 */
enum class GoPlaceViolation(val errorCode: ErrorCode) {
    OUT_OF_BOUNDS(ErrorCode.GoPosInvalid),
    OCCUPIED(ErrorCode.GoPosOccupied),
    KO(ErrorCode.GoKoForbidden),
    SUICIDE(ErrorCode.GoSuicideForbidden),
}
