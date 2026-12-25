#!/usr/bin/env bash
# 服务器一键部署：拉取最新代码 -> 检查配置 -> 初始化环境 -> Docker 内编译服务端与前端 -> 组装产物 -> 分阶段启动
# 用法：cd ~/SimpleKtActor/deploy/cloud && sudo bash deploy.sh
#       sudo bash deploy.sh --no-pull   跳过拉取，直接部署当前工作区代码
# 重复执行是安全的：已完成的初始化会跳过，编译产物会覆盖更新，数据目录保留
set -euo pipefail

cloudDir="$(cd "$(dirname "$0")" && pwd)"
rootDir="$(cd "$cloudDir/../.." && pwd)"
jdkImage="swr.cn-north-4.myhuaweicloud.com/ddn-k8s/docker.io/eclipse-temurin:21-jdk-jammy"
nodeImage="node:20-alpine"

if [ "$(id -u)" -ne 0 ]; then
    echo "[ERROR] 请使用 sudo bash deploy.sh 运行"
    exit 1
fi

if [ "${1:-}" != "--no-pull" ]; then
    echo "[0/5] 拉取当前分支最新代码..."
    # 以仓库属主身份执行 git，避免 root 拉取后产生 root 属主文件和 dubious ownership 报错
    repoOwner="${SUDO_USER:-$(stat -c '%U' "$rootDir")}"
    deployScriptHashBefore="$(sha1sum "$cloudDir/deploy.sh" | cut -d' ' -f1)"
    if ! sudo -u "$repoOwner" git -C "$rootDir" pull --ff-only; then
        echo "[ERROR] git pull 失败（可能有本地改动或分支已分叉），请处理后重试，或用 --no-pull 部署当前代码"
        exit 1
    fi
    echo "      [OK] 当前版本：$(sudo -u "$repoOwner" git -C "$rootDir" log --oneline -1)"
    # bash 边读边执行脚本，脚本自身被更新后必须重新启动新版本，避免执行到错位的内容
    if [ "$(sha1sum "$cloudDir/deploy.sh" | cut -d' ' -f1)" != "$deployScriptHashBefore" ]; then
        echo "      deploy.sh 已更新，使用新版本重新执行..."
        exec bash "$cloudDir/deploy.sh" --no-pull
    fi
fi

echo "[1/5] 检查 .env 配置..."
if [ ! -f "$cloudDir/.env" ]; then
    cp "$cloudDir/.env.example" "$cloudDir/.env"
    echo "      已从 .env.example 生成 .env，请先填写 replace-with-* 占位值后重新执行"
    exit 1
fi
if grep -v '^[[:space:]]*#' "$cloudDir/.env" | grep -q 'replace-with-'; then
    echo "[ERROR] .env 仍有占位值，请先填写："
    grep -n 'replace-with-' "$cloudDir/.env" | grep -v '^[0-9]*:[[:space:]]*#'
    exit 1
fi
echo "      [OK] .env 已填写"

echo "[2/5] 初始化环境（Docker / swap / KataGo，已完成的会自动跳过）..."
bash "$cloudDir/setup.sh"

echo "[3/5] 编译服务端（Docker 内 JDK 21，首次需要下载依赖，较慢）..."
docker run --rm \
    -e GRADLE_OPTS="-Xmx2g" \
    -v "$rootDir":/work \
    -v gradle-cache:/root/.gradle \
    -w /work/server \
    "$jdkImage" \
    bash -c "chmod +x gradlew && ./gradlew --no-daemon :server:installDist"
echo "      [OK] 服务端编译完成"

echo "[4/5] 编译前端并组装部署目录..."
docker run --rm \
    -v "$rootDir/client":/work \
    -w /work \
    "$nodeImage" \
    sh -c "npm install --registry=https://registry.npmmirror.com && npm run build"

mkdir -p "$cloudDir/gameserver/config/json" "$cloudDir/web" "$cloudDir/katago/models" "$cloudDir/etc/redis" "$cloudDir/etc/nginx"
rm -rf "$cloudDir/gameserver/lib" "$cloudDir/gameserver/bin" "$cloudDir/web"/*
cp -r "$rootDir/server/server/build/install/server/." "$cloudDir/gameserver/"
cp -r "$rootDir/server/common/src/main/resources/config/json/." "$cloudDir/gameserver/config/json/"
cp -r "$rootDir/client/dist/." "$cloudDir/web/"
cp "$rootDir/tools/katago/analysis.cfg" "$cloudDir/katago/"
cp "$rootDir/deploy/etc/redis/redis.conf" "$cloudDir/etc/redis/"
echo "      [OK] 产物已组装到 $cloudDir"

if ! ls "$cloudDir"/katago/models/*.bin.gz >/dev/null 2>&1; then
    echo "      [WARN] katago/models 下没有模型文件，围棋 AI 会退化为随机落子（可稍后上传后重新执行本脚本）"
fi

echo "[5/5] 分阶段启动全部服务..."
bash "$cloudDir/start.sh"
