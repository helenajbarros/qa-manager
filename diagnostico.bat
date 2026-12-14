@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Coletando informacoes...
(
echo === docker compose ps -a ===
docker compose ps -a
echo.
echo === health do backend ===
powershell -NoProfile -Command "try{(Invoke-WebRequest -UseBasicParsing http://localhost:3333/health -TimeoutSec 5).Content}catch{$_.Exception.Message}"
echo.
echo === tamanho dos Dockerfiles ===
dir backend\Dockerfile frontend\Dockerfile
echo.
echo === logs do backend ===
docker compose logs backend --tail 80
echo.
echo === logs do frontend ===
docker compose logs frontend --tail 30
) > diagnostico.txt 2>&1
echo Pronto: o arquivo diagnostico.txt foi criado nesta pasta. Envie-o.
pause
