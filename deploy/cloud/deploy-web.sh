#!/usr/bin/env bash
# 仅更新前端：拉取最新代码 -> Docker 内构建 client -> 替换 web 目录，nginx 直接提供新文件，不停服、不重启后端
# 用法：cd ~/SimpleKtActor/deploy/cloud && sudo bash deploy-web.sh
#       sudo bash deploy-web.sh --no-pull   跳过拉取，直接构建当前工作区代码
# 注意：涉及协议（protobuf）或服务端的改动必须使用 deploy.sh 完整部署
set -euo pipefail

cloudDir="$(cd "$(dirname "$0")" && pwd)"
rootDir="$(cd "$cloudDir/../.." && pwd)"
nodeImage="node:20-alpine"

if [ "$(id -u)" -ne 0 ]; then
    echo "[ERROR] 请使用 sudo bash deploy-web.sh 运行"
    exit 1
fi

if [ "${1:-}" != "--no-pull" ]; then
    echo "[1/3] 拉取当前分支最新代码..."
    repoOwner="${SUDO_USER:-$(stat -c '%U' "$rootDir")}"
    if ! sudo -u "$repoOwner" git -C "$rootDir" pull --ff-only; then
        echo "[ERROR] git pull 失败（可能有本地改动或分支已分叉），请处理后重试，或用 --no-pull 构建当前代码"
        exit 1
    fi
    echo "      [OK] 当前版本：$(sudo -u "$repoOwner" git -C "$rootDir" log --oneline -1)"
fi

echo "[2/3] 构建前端..."
docker run --rm \
    -v "$rootDir/client":/work \
    -w /work \
    "$nodeImage" \
    sh -c "npm install --registry=https://registry.npmmirror.com && npm run build"

echo "[3/3] 替换 web 目录..."
mkdir -p "$cloudDir/web"
# 先拷新文件再删旧文件，替换过程中正在访问的玩家不会拿到空目录
cp -r "$rootDir/client/dist/." "$cloudDir/web/"
staleFileList="$(cd "$cloudDir/web" && find . -type f | while read -r relativePath; do
    [ -e "$rootDir/client/dist/$relativePath" ] || echo "$relativePath"
done)"
if [ -n "$staleFileList" ]; then
    (cd "$cloudDir/web" && echo "$staleFileList" | xargs -r rm -f)
fi

echo
echo "前端已更新，无需重启任何服务。玩家刷新页面（必要时 Ctrl+F5）即可看到新版本。"
