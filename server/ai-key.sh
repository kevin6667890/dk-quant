#!/bin/bash
# Gives the server its DeepSeek key, for the headlines in Chinese. Usage: sudo bash /opt/dk-quant/server/ai-key.sh (add "off" to take it away)
# The key is typed here and nowhere else: not shown, not in the shell's history, not in the repository.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "请在命令前面加 sudo"; exit 1; }
D=/etc/dk-quant; F=$D/ai.json
if [ "${1:-}" = off ]; then rm -f "$F"; echo "✅ 钥匙已删除，消息变回英文，别的功能不受影响"; exit 0; fi
echo "粘贴时屏幕上不会显示任何字，这是正常的。粘贴后按回车。"
read -rsp "DeepSeek 的 API Key（sk- 开头）：" K; echo; K=$(printf %s "$K" | tr -d '[:space:]')
[[ $K =~ ^sk-[A-Za-z0-9_-]{20,200}$ ]] || { echo "❌ 不对：应该是 sk- 开头的一长串"; exit 1; }
install -d -m 750 -o root -g dkquant "$D"; (umask 077; printf '{"key":"%s"}\n' "$K" > "$F.new"); chown root:dkquant "$F.new"; chmod 640 "$F.new"; mv "$F.new" "$F"; unset K
R=$(runuser -u dkquant -- node -e 'const k=JSON.parse(require("fs").readFileSync("/etc/dk-quant/ai.json","utf8")).key;fetch("https://api.deepseek.com/user/balance",{headers:{Authorization:"Bearer "+k},signal:AbortSignal.timeout(15000)}).then(async r=>{const q=r.ok?await r.json():{};console.log(r.status,q.is_available?"ok":"empty",(q.balance_infos||[]).map(b=>b.total_balance+" "+b.currency).join(", "))},e=>console.log(0,e.message))')
case "$R" in "200 ok"*) echo "✅ 钥匙能用，余额 ${R#200 ok }。服务器一分钟内自己开始翻译";; "200 empty"*) echo "⚠️ 钥匙对，但账户没余额。去 DeepSeek 充几美元，充完自己会开始";; 401*) echo "❌ 钥匙存好了，但 DeepSeek 不认。重新复制一次再跑这个命令";; *) echo "❌ 没连上 DeepSeek（$R）。把这行截图发给 Claude";; esac
