@echo off
setlocal
title Software Factory
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto nonode
node -e "const v=process.versions.node.split('.').map(Number);process.exit(v[0]*100+v[1]>=2213?0:1)"
if errorlevel 1 goto oldnode
where git >nul 2>nul
if errorlevel 1 goto nogit

node --disable-warning=ExperimentalWarning dist\server.mjs
echo.
pause
exit /b

:nonode
echo Node.js is not installed. Install it with this command, then start again:
echo   winget install OpenJS.NodeJS.LTS
pause
exit /b 1

:oldnode
echo Your Node.js is too old. Version 22.13 or newer is needed. Update it with:
echo   winget upgrade OpenJS.NodeJS.LTS
pause
exit /b 1

:nogit
echo Git is not installed. Install it with this command, then start again:
echo   winget install Git.Git
pause
exit /b 1
