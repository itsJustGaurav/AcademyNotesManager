@echo off
setlocal

cd /d "%~dp0"

echo Starting Docker Desktop...
start "" "C:\Program Files\Docker\Docker\Docker Desktop.exe"

:wait_for_docker
docker info >nul 2>&1
if not errorlevel 1 goto docker_ready
timeout /t 2 /nobreak >nul
goto wait_for_docker

:docker_ready
echo Docker is ready. Starting the complete project...
docker compose up --build -d
if errorlevel 1 (
  echo.
  echo Project startup failed. Check the Docker output above.
  pause
  exit /b 1
)

echo Waiting for the API...
:wait_for_api
curl.exe -sSf http://127.0.0.1:5000/api/health >nul 2>&1
if not errorlevel 1 goto api_ready
timeout /t 2 /nobreak >nul
goto wait_for_api

:api_ready
echo Seeding initial courses and admin account...
docker compose exec -T api npm run seed-courses
docker compose exec -T api npm run seed-admin

echo.
echo Project is running.
echo Frontend: http://localhost:5174
echo Backend:  http://localhost:5000
start "" "http://localhost:5174"

pause
