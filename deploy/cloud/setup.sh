#!/usr/bin/env bash
# 云服务器一次性初始化：检查 AVX、开启 swap、安装 Docker、配置镜像加速与日志轮转、下载 Linux 版 KataGo
# 用法：sudo bash setup.sh
set -euo pipefail
cd "$(dirname "$0")"

KATAGO_ZIP_URL="https://github.com/lightvector/KataGo/releases/download/v1.19.0/katago-v1.19.0-eigenavx2-linux-x64.zip"

if [ "$(id -u)" -ne 0 ]; then
    echo "[ERROR] 请使用 sudo bash setup.sh 运行"
    exit 1
fi

echo "[1/5] 检查 CPU 指令集..."
if grep -q -w avx2 /proc/cpuinfo; then
    echo "      [OK] CPU 支持 AVX2（MongoDB 5.0 与 KataGo eigenavx2 版均可运行）"
else
    echo "      [WARN] CPU 不支持 AVX2，MongoDB 5.0 可能无法启动，KataGo 需改用 eigen 非 avx2 版本"
fi

echo "[2/5] 检查 swap..."
if [ "$(swapon --show --noheadings | wc -l)" -eq 0 ]; then
    fallocate -l 4G /swapfile
    chmod 600 /swapfile
    mkswap /swapfile >/dev/null
    swapon /swapfile
    if ! grep -q '^/swapfile ' /etc/fstab; then
        echo '/swapfile none swap sw 0 0' >> /etc/fstab
    fi
    echo "      [OK] 已创建 4G swap"
else
    echo "      [SKIP] 已存在 swap"
fi

echo "[3/5] 安装 Docker..."
if command -v docker >/dev/null 2>&1; then
    echo "      [SKIP] 已安装 $(docker --version)"
else
    curl -fsSL https://get.docker.com | sh -s -- --mirror Aliyun
    systemctl enable --now docker
fi
if [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != "root" ]; then
    usermod -aG docker "$SUDO_USER"
fi

echo "[4/5] 配置 Docker 镜像加速与全局日志轮转..."
if [ -f /etc/docker/daemon.json ]; then
    echo "      [SKIP] /etc/docker/daemon.json 已存在，未覆盖"
else
    mkdir -p /etc/docker
    cat > /etc/docker/daemon.json <<'EOF'
{
  "registry-mirrors": ["https://mirror.ccs.tencentyun.com"],
  "log-driver": "json-file",
  "log-opts": {
    "max-size": "10m",
    "max-file": "3"
  }
}
EOF
    systemctl restart docker
    echo "      [OK] 已写入 /etc/docker/daemon.json"
fi

echo "[5/5] 准备 Linux 版 KataGo..."
mkdir -p ./katago/models
if [ -x ./katago/katago ]; then
    echo "      [SKIP] ./katago/katago 已存在"
else
    if ! command -v unzip >/dev/null 2>&1; then
        apt-get update -y >/dev/null
        apt-get install -y unzip >/dev/null
    fi
    kataGoTmpDir="$(mktemp -d)"
    if curl -fL --connect-timeout 15 -o "$kataGoTmpDir/katago.zip" "$KATAGO_ZIP_URL"; then
        unzip -o -q "$kataGoTmpDir/katago.zip" -d "$kataGoTmpDir/unzip"
        kataGoBinPath="$(find "$kataGoTmpDir/unzip" -type f -name katago | head -n 1)"
        if [ -n "$kataGoBinPath" ]; then
            cp "$kataGoBinPath" ./katago/katago
            chmod +x ./katago/katago
            echo "      [OK] 已安装 ./katago/katago"
        else
            echo "      [WARN] 压缩包内未找到 katago 程序，请手动放到 ./katago/katago"
        fi
    else
        echo "      [WARN] GitHub 下载失败，请在本机下载后上传："
        echo "             $KATAGO_ZIP_URL"
        echo "             解压出 katago 文件放到 $(pwd)/katago/katago 并执行 chmod +x"
    fi
    rm -rf "$kataGoTmpDir"
fi
# 模型需要普通用户用 scp 上传，目录归还给执行 sudo 的登录用户
if [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != "root" ]; then
    chown -R "$SUDO_USER":"$SUDO_USER" ./katago
fi
if ! ls ./katago/models/*.bin.gz >/dev/null 2>&1; then
    echo "      [WARN] ./katago/models 下没有模型文件，围棋 AI 会退化为随机落子"
fi

mkdir -p ./data ./logs ./gameserver/logs
echo
echo "初始化完成：重新登录 SSH 让 docker 用户组生效后执行 bash start.sh（或直接 sudo bash start.sh）"
