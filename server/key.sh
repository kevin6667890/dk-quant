#!/bin/bash
# Gives the server its key for Hyperliquid's files. Usage: sudo bash /opt/dk-quant/server/key.sh (add "off" to take it away again)
# The key is typed here and nowhere else: not shown, not in the shell's history, not in the repository.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "请在命令前面加 sudo"; exit 1; }
D=/etc/dk-quant; F=$D/aws.json
if [ "${1:-}" = off ]; then rm -f "$F"; echo "✅ 钥匙已删除，别的功能不受影响"; exit 0; fi
command -v lz4 >/dev/null || { echo "▶ 安装解压工具"; DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a apt-get -o DPkg::Lock::Timeout=300 update -q >/dev/null; DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a apt-get -o DPkg::Lock::Timeout=300 install -y -q lz4 >/dev/null; }
echo "粘贴时屏幕上不会显示任何字，这是正常的。粘贴后按回车。"
read -rsp "1/2 访问密钥（AKIA 开头）：" ID; echo; read -rsp "2/2 秘密访问密钥（40 位）：" SECRET; echo
ID=$(printf %s "$ID" | tr -d '[:space:]'); SECRET=$(printf %s "$SECRET" | tr -d '[:space:]')
[[ $ID =~ ^AKIA[A-Z0-9]{16}$ ]] || { echo "❌ 第一个不对：应该是 AKIA 开头的 20 位"; exit 1; }
[[ $SECRET =~ ^[A-Za-z0-9/+]{40}$ ]] || { echo "❌ 第二个不对：应该是 40 位"; exit 1; }
install -d -m 750 -o root -g dkquant "$D"; (umask 077; printf '{"id":"%s","secret":"%s"}\n' "$ID" "$SECRET" > "$F.new"); chown root:dkquant "$F.new"; chmod 640 "$F.new"; mv "$F.new" "$F"; unset ID SECRET
# A file of three hours ago is certain to be there.
R=$(runuser -u dkquant -- node -e 'const q=require("/opt/dk-quant/server/hlread.cjs");const t=Math.floor(Date.now()/q.HOUR)*q.HOUR-4*q.HOUR;q.head(q.key(),t).then(h=>console.log(h.status,Math.round((h.size||0)/1e6)),e=>console.log(0,e.message))')
if [ "${R%% *}" = 200 ]; then echo "✅ 钥匙能用，查到一个 ${R#* } MB 的文件。服务器一分钟内自己开始"; else echo "❌ 钥匙存好了，但亚马逊没放行（$R）。把这行截图发给 Claude"; fi
