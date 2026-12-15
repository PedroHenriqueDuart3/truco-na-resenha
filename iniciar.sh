#!/usr/bin/env sh
# Inicia o Truco na Resenha em modo desenvolvimento (servidor + cliente).
set -e
cd "$(dirname "$0")"
command -v node >/dev/null 2>&1 || { echo "Node.js não encontrado. Instale a versão 20+ em https://nodejs.org"; exit 1; }
[ -d node_modules ] || { echo "Instalando dependências (só na primeira vez)..."; npm install; }
echo ""
echo "  No computador:  http://localhost:5173"
echo "  No celular (mesma rede Wi-Fi): use o endereço 'Network' exibido abaixo"
echo ""
exec npm run dev
