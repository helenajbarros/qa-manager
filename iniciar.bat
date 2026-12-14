@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ==============================================
echo   QA Autopilot - iniciando
echo ==============================================
docker version >nul 2>&1
if errorlevel 1 (
  echo [ERRO] O Docker nao esta rodando. Abra o Docker Desktop, espere ele ficar verde e rode este arquivo de novo.
  pause
  exit /b 1
)
if not exist "backend\Dockerfile" goto faltando
if not exist "frontend\Dockerfile" goto faltando
if not exist ".env" (
  echo Criando configuracao inicial...
  powershell -NoProfile -Command "$s=-join ((48..57)+(97..122)|Get-Random -Count 48|%%{[char]$_}); Set-Content -Encoding ascii .env ('JWT_SECRET='+$s); Add-Content -Encoding ascii .env 'ANTHROPIC_API_KEY='"
)
echo Construindo e subindo (na primeira vez demora alguns minutos)...
docker compose up --build -d
if errorlevel 1 (
  echo [ERRO] Falhou ao subir. Rode diagnostico.bat e me envie o arquivo diagnostico.txt.
  pause
  exit /b 1
)
echo Aguardando o backend ficar pronto...
set /a n=0
:espera
powershell -NoProfile -Command "try{ if((Invoke-WebRequest -UseBasicParsing http://localhost:3333/health -TimeoutSec 3).StatusCode -eq 200){exit 0}else{exit 1} }catch{exit 1}"
if not errorlevel 1 goto pronto
set /a n+=1
if %n% GEQ 60 goto demorou
timeout /t 5 /nobreak >nul
goto espera
:pronto
echo.
echo Pronto! Abrindo http://localhost:5173
echo Login: admin@qa.com  Senha: 123456
start http://localhost:5173
pause
exit /b 0
:demorou
echo [ERRO] O backend nao ficou pronto a tempo. Rode diagnostico.bat e me envie o arquivo diagnostico.txt.
pause
exit /b 1
:faltando
echo [ERRO] Arquivos do projeto faltando (Dockerfile). Extraia o zip de novo numa pasta fora do OneDrive, ex.: C:\dev
pause
exit /b 1
