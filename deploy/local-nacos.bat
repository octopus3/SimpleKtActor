@echo off
chcp 65001 >nul
setlocal EnableExtensions

rem 本机 Nacos 3.1.0 单机模式启动脚本（本地调试用，不依赖 Docker）
rem 所需环境变量：
rem   NACOS_HOME  Nacos 解压目录（包含 bin\startup.cmd），例如 E:\nacos\nacos
rem NACOS_JAVA_HOME 已写死为本机 JDK 21，仅作用于本脚本，不影响系统 JAVA_HOME
set "NACOS_JAVA_HOME=C:\Users\Administrator\.jdks\openjdk-21.0.2"

if not defined NACOS_HOME (
    echo [ERROR] 未设置环境变量 NACOS_HOME，请设置为 Nacos 解压目录
    pause
    exit /b 1
)
if not exist "%NACOS_JAVA_HOME%\bin\java.exe" (
    echo [ERROR] 找不到 JDK: "%NACOS_JAVA_HOME%"
    pause
    exit /b 1
)
if not exist "%NACOS_HOME%\startup.cmd" (
    echo [ERROR] 找不到 "%NACOS_HOME%\bin\startup.cmd"
    pause
    exit /b 1
)

set "JAVA_HOME=%NACOS_JAVA_HOME%"
echo [INFO] JAVA_HOME=%JAVA_HOME%
echo [INFO] 以单机模式启动 Nacos，控制台 http://127.0.0.1:8080
pushd "%NACOS_HOME%\bin"
call startup.cmd -m standalone
popd

endlocal
exit /b 0
