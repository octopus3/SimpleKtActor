@echo off
chcp 65001 >nul
setlocal EnableExtensions

rem 本机 Redis 启动脚本（本地调试用，不依赖 Docker）
rem 所需环境变量：
rem   REDIS_HOME  Redis 所在目录（包含 redis-server.exe），例如 E:\redis

if not defined REDIS_HOME (
    echo [ERROR] 未设置环境变量 REDIS_HOME，请设置为 Redis 所在目录
    pause
    exit /b 1
)
if not exist "%REDIS_HOME%\redis-server.exe" (
    echo [ERROR] 找不到 "%REDIS_HOME%\redis-server.exe"
    pause
    exit /b 1
)

echo [INFO] 启动 Redis，端口 6379
pushd "%REDIS_HOME%"
redis-server.exe --port 6379
popd
pause

endlocal
exit /b 0
