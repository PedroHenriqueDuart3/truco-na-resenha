@echo off
chcp 65001 >nul
title Truco na Resenha
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js nao encontrado. Instale em https://nodejs.org ^(versao 20 ou superior^). & pause & exit /b 1)
if not exist node_modules (
  echo Instalando dependencias ^(so na primeira vez^)...
  call npm install || (pause & exit /b 1)
)
echo.
echo  Abrindo o Truco na Resenha...
echo  No computador:  http://localhost:5173
echo  No celular (mesma rede Wi-Fi): veja o endereco "Network" abaixo
echo.
call npm run dev
