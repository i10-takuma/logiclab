@chcp 65001 >nul
@echo off
rem LogicLab を起動し、ブラウザで開く。
rem 使い方: logiclab.bat [回路ファイル.circ]
rem 待ち受けは 127.0.0.1:8766 だけである。logiclab.jar をこのファイルと同じフォルダに置く。
set DIR=%~dp0
if not exist "%DIR%logiclab.jar" (
  echo logiclab.jar が見つかりません。このファイルと同じフォルダに置いてください。
  pause
  exit /b 1
)
start "LogicLab" /min java -jar "%DIR%logiclab.jar" --web %*
rem サーバの起動を待ってから、ブラウザで開く
timeout /t 3 /nobreak >nul
start "" http://127.0.0.1:8766/
