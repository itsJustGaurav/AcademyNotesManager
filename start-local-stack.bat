@echo off
start "Academy Notes Backend" cmd /k ""%~dp0start-local-server.bat""
timeout /t 8 /nobreak >nul
start "Academy Notes Cloudflare Tunnel" cmd /k ""%~dp0start-cloudflare-tunnel.bat""
