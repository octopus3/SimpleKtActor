#!/usr/bin/env bash
# 按依赖倒序逐层优雅停服：web/portal/insight -> game1/room1/slg1 -> center -> 基础设施
# 只发送 SIGTERM 并无限等待进程自行退出，保证玩家存盘与账号占位释放，不做超时强杀
set -euo pipefail
cd "$(dirname "$0")"

gracefulStopLayer() {
    local layerName="$1"
    shift
    local containerIdList
    containerIdList="$(docker compose ps -q --status running "$@" 2>/dev/null || true)"
    if [ -z "$containerIdList" ]; then
        echo "      [SKIP] $layerName 未运行"
        return 0
    fi
    # 先关闭自动重启，避免 SIGTERM 退出码触发 on-failure 重新拉起
    docker update --restart=no $containerIdList >/dev/null
    docker kill --signal=SIGTERM $containerIdList >/dev/null
    for containerId in $containerIdList; do
        while [ "$(docker inspect --format '{{.State.Running}}' "$containerId" 2>/dev/null || echo false)" = "true" ]; do
            sleep 1
        done
        echo "      [OK] $(docker inspect --format '{{.Name}}' "$containerId" | sed 's#^/##') 已停止"
    done
}

echo "[1/4] 停止入口层..."
gracefulStopLayer "web/portal/insight" web portal insight
echo "[2/4] 停止 game1/room1/slg1（SLG 会先休战回写并全量落库）..."
gracefulStopLayer "game1/room1/slg1" game1 room1 slg1
echo "[3/4] 停止 center..."
gracefulStopLayer "center" center
echo "[4/4] 停止基础设施..."
gracefulStopLayer "nacos/redis/mongodb" nacos redis mongodb

docker compose down --remove-orphans >/dev/null 2>&1 || true
echo "全部服务已停止"
