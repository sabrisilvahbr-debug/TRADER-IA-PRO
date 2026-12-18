@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo Instale o Node.js 22 LTS em https://nodejs.org e tente de novo. & pause & exit /b 1)
where git >nul 2>nul || (echo Instale o Git em https://git-scm.com e tente de novo. & pause & exit /b 1)
git pull
call npm run install:all
pause
