@echo off
chcp 65001 >nul
setlocal EnableExtensions

rem 云服务器部署包打包：服务端发行目录 + 前端 dist + KataGo 配置与模型 + 云端编排文件 -> simplektactor-cloud.tar.gz
rem 用法：pack.bat [--skip-build]   --skip-build 表示服务端与前端已自行编译，只做组装

set "CLOUD_DIR=%~dp0"
set "CLOUD_DIR=%CLOUD_DIR:~0,-1%"
for %%I in ("%CLOUD_DIR%\..\..") do set "ROOT_DIR=%%~fI"
set "OUTPUT_DIR=%CLOUD_DIR%\output"
set "PACKAGE_DIR=%OUTPUT_DIR%\simplektactor"
set "SERVER_DIST_DIR=%ROOT_DIR%\server\server\build\install\server"
set "CLIENT_DIST_DIR=%ROOT_DIR%\client\dist"
set "KATAGO_DIR=%ROOT_DIR%\tools\katago"

set "SKIP_BUILD=0"
if /I "%~1"=="--skip-build" set "SKIP_BUILD=1"

if "%SKIP_BUILD%"=="0" (
    echo [1/4] 编译服务端发行目录（:server:installDist）...
    pushd "%ROOT_DIR%\server"
    call gradlew.bat :server:installDist
    if errorlevel 1 (
        popd
        echo [ERROR] 服务端编译失败
        exit /b 1
    )
    popd
    echo [2/4] 编译前端（npm run build）...
    pushd "%ROOT_DIR%\client"
    call npm run build
    if errorlevel 1 (
        popd
        echo [ERROR] 前端编译失败
        exit /b 1
    )
    popd
) else (
    echo [1/4] 跳过服务端编译
    echo [2/4] 跳过前端编译
)

if not exist "%SERVER_DIST_DIR%\lib\server.jar" (
    echo [ERROR] 未找到 %SERVER_DIST_DIR%\lib\server.jar，请先执行 :server:installDist
    exit /b 1
)
if not exist "%CLIENT_DIST_DIR%\index.html" (
    echo [ERROR] 未找到 %CLIENT_DIST_DIR%\index.html，请先在 client 目录执行 npm run build
    exit /b 1
)

echo [3/4] 组装部署目录...
if exist "%OUTPUT_DIR%" rmdir /S /Q "%OUTPUT_DIR%"
mkdir "%PACKAGE_DIR%\gameserver\config\json"
mkdir "%PACKAGE_DIR%\web"
mkdir "%PACKAGE_DIR%\katago\models"
mkdir "%PACKAGE_DIR%\etc\nginx"
mkdir "%PACKAGE_DIR%\etc\redis"

xcopy /E /I /Y /Q "%SERVER_DIST_DIR%\*" "%PACKAGE_DIR%\gameserver\" >nul
xcopy /E /I /Y /Q "%ROOT_DIR%\server\common\src\main\resources\config\json\*" "%PACKAGE_DIR%\gameserver\config\json\" >nul
xcopy /E /I /Y /Q "%CLIENT_DIST_DIR%\*" "%PACKAGE_DIR%\web\" >nul
copy /Y "%KATAGO_DIR%\analysis.cfg" "%PACKAGE_DIR%\katago\" >nul
if exist "%KATAGO_DIR%\models\*.bin.gz" (
    copy /Y "%KATAGO_DIR%\models\*.bin.gz" "%PACKAGE_DIR%\katago\models\" >nul
) else (
    echo [WARN] %KATAGO_DIR%\models 下没有模型，云端围棋 AI 会退化为随机落子
)
copy /Y "%CLOUD_DIR%\docker-compose.yml" "%PACKAGE_DIR%\" >nul
rem 包内只放占位模板，真实配置在服务器上由 .env.example 复制后填写
copy /Y "%CLOUD_DIR%\.env.example" "%PACKAGE_DIR%\.env" >nul
copy /Y "%CLOUD_DIR%\setup.sh" "%PACKAGE_DIR%\" >nul
copy /Y "%CLOUD_DIR%\start.sh" "%PACKAGE_DIR%\" >nul
copy /Y "%CLOUD_DIR%\stop.sh" "%PACKAGE_DIR%\" >nul
copy /Y "%CLOUD_DIR%\etc\nginx\default.conf" "%PACKAGE_DIR%\etc\nginx\" >nul
copy /Y "%ROOT_DIR%\deploy\etc\redis\redis.conf" "%PACKAGE_DIR%\etc\redis\" >nul

echo [4/4] 压缩为 simplektactor-cloud.tar.gz...
tar -czf "%OUTPUT_DIR%\simplektactor-cloud.tar.gz" -C "%OUTPUT_DIR%" simplektactor
if errorlevel 1 (
    echo [ERROR] 压缩失败
    exit /b 1
)

echo.
echo 打包完成：%OUTPUT_DIR%\simplektactor-cloud.tar.gz
echo 上传：scp "%OUTPUT_DIR%\simplektactor-cloud.tar.gz" 用户名@服务器IP:~/
echo 服务器：tar -xzf simplektactor-cloud.tar.gz ^&^& cd simplektactor ^&^& vi .env ^&^& sudo bash setup.sh ^&^& bash start.sh
echo 注意：包内 .env 为占位模板，需在服务器上填写 RPC_CONFIG_PUBLIC_IP 与 NACOS_AUTH_* 后再启动
endlocal
