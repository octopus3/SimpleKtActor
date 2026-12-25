#!/usr/bin/env bash
# 按依赖顺序分阶段起服：基础设施 -> center -> room1/slg1/game1 -> portal/insight -> web
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -f ./.env ]; then
    echo "[ERROR] 缺少 .env，请复制 .env.example 为 .env 并填写配置"
    exit 1
fi

set -a
. ./.env
set +a

if grep -v '^[[:space:]]*#' ./.env | grep -q 'replace-with-'; then
    echo "[ERROR] .env 中仍有 replace-with-* 占位值，请先填写真实配置："
    grep -n 'replace-with-' ./.env | grep -v '^[0-9]*:[[:space:]]*#'
    exit 1
fi

waitUntil() {
    local displayName="$1"
    local timeoutSeconds="$2"
    shift 2
    local elapsedSeconds=0
    until "$@" >/dev/null 2>&1; do
        if [ "$elapsedSeconds" -ge "$timeoutSeconds" ]; then
            echo "      [FAIL] $displayName 在 ${timeoutSeconds}s 内未就绪，查看日志：docker compose logs --tail=200"
            exit 1
        fi
        sleep 2
        elapsedSeconds=$((elapsedSeconds + 2))
    done
    echo "      [OK] $displayName 已就绪（${elapsedSeconds}s）"
}

containerPortOpen() {
    docker compose exec -T "$1" bash -c "echo > /dev/tcp/127.0.0.1/$2"
}

mongoReady() {
    docker compose exec -T mongodb mongo --port 37017 --quiet --eval 'db.runCommand({ ping: 1 }).ok' | grep -q 1
}

redisReady() {
    docker compose exec -T redis redis-cli -p 36379 -a redis_password --no-auth-warning ping | grep -q PONG
}

nacosReady() {
    curl -fs -o /dev/null "http://127.0.0.1:${HOST_PORT_NACOS_HTTP}/nacos/"
}

portalRouteReady() {
    local healthJson
    healthJson="$(curl -fs "http://127.0.0.1:${HOST_PORT_PORTAL}/health")"
    echo "$healthJson" | grep -Eq '"gameCount":[1-9]' \
        && echo "$healthJson" | grep -Eq '"centerCount":[1-9]' \
        && echo "$healthJson" | grep -Eq '"roomCount":[1-9]' \
        && echo "$healthJson" | grep -Eq '"slgCount":[1-9]'
}

if [ ! -f ./gameserver/lib/server.jar ]; then
    echo "[ERROR] 缺少 ./gameserver/lib/server.jar，请先在本机运行 deploy\\cloud\\pack.bat 打包并上传"
    exit 1
fi

echo "[0/5] 停止旧服务..."
bash ./stop.sh

mkdir -p ./data/redis ./data/mongodb/db ./data/mongodb/configdb ./data/nacos ./logs/nacos ./gameserver/logs

echo "[1/5] 启动 mongodb / redis / nacos..."
docker compose up -d --force-recreate mongodb redis nacos
waitUntil "mongodb" 120 mongoReady
waitUntil "redis" 60 redisReady
waitUntil "nacos" 180 nacosReady
sleep 5

echo "[2/5] 启动 center..."
docker compose up -d --force-recreate --no-deps center
waitUntil "center(21300)" 180 containerPortOpen center 21300

echo "[3/5] 启动 room1 / slg1 / game1..."
docker compose up -d --force-recreate --no-deps room1 slg1 game1
waitUntil "room1(21400)" 180 containerPortOpen room1 21400
waitUntil "slg1(21600)" 240 containerPortOpen slg1 21600
waitUntil "game1(21200)" 180 containerPortOpen game1 21200

echo "[4/5] 启动 portal / insight..."
docker compose up -d --force-recreate --no-deps portal insight
waitUntil "portal 路由" 180 portalRouteReady

echo "[5/5] 启动 web..."
docker compose up -d --force-recreate --no-deps web
waitUntil "web(${HOST_PORT_WEB})" 60 curl -fs -o /dev/null "http://127.0.0.1:${HOST_PORT_WEB}/"

echo
echo "部署完成，浏览器访问：http://${RPC_CONFIG_PUBLIC_IP}:${HOST_PORT_WEB}"
echo "查看日志：docker compose logs -f --tail=100 room1"
