#!/bin/sh
cd "$(dirname "$0")" || exit 1
command -v git >/dev/null || { echo "Git is needed. Install it, then start again."; exit 1; }
command -v node >/dev/null || { echo "Node.js 22.13 or newer is needed: https://nodejs.org"; exit 1; }
node -e "const v=process.versions.node.split('.').map(Number);process.exit(v[0]*100+v[1]>=2213?0:1)" || { echo "Your Node.js is too old. Version 22.13 or newer is needed."; exit 1; }
exec node --disable-warning=ExperimentalWarning dist/server.mjs
