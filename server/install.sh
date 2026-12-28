#!/bin/bash
# DK Quant server install (Ubuntu 24.04). Safe to run again. Usage: sudo bash install.sh
set -euo pipefail
IP=${DK_IP:-52.196.236.117}
HOST=${DK_HOST:-${IP//./-}.sslip.io}
REPO=https://github.com/kevin6667890/dk-quant.git
[ "$(id -u)" = 0 ] || { echo "请在命令前面加 sudo"; exit 1; }
say() { echo; echo "▶ $*"; }
trap 'echo; echo "❌ 安装没有完成，请把这个画面截图发给 Claude"' ERR

say "1/4 安装需要的软件（一两分钟）"
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
apt-get -o DPkg::Lock::Timeout=300 update -q >/dev/null
apt-get -o DPkg::Lock::Timeout=300 install -y -q nodejs node-ws caddy git curl lz4 >/dev/null

say "2/4 下载程序"
id dkquant >/dev/null 2>&1 || useradd --system --home-dir /opt/dk-quant --shell /usr/sbin/nologin dkquant
install -d -o dkquant -g dkquant /opt/dk-quant
if [ ! -d /opt/dk-quant/.git ]; then runuser -u dkquant -- git clone -q --depth 1 "$REPO" /opt/dk-quant
else runuser -u dkquant -- sh -c 'cd /opt/dk-quant && git fetch -q --depth 1 origin main && git reset -q --hard FETCH_HEAD'; fi

say "3/4 设置开机自动运行"
SAFE='NoNewPrivileges=yes
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes'
cat > /etc/systemd/system/dk-liq.service <<UNIT
[Unit]
Description=DK Quant liquidation collector
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=0
[Service]
User=dkquant
WorkingDirectory=/opt/dk-quant/server
ExecStart=/usr/bin/node --max-old-space-size=400 /opt/dk-quant/server/liq.cjs
StateDirectory=dk-quant
Environment=NODE_ENV=production
Restart=always
RestartSec=3
MemoryMax=1200M
ProtectSystem=strict
$SAFE
[Install]
WantedBy=multi-user.target
UNIT
cat > /etc/systemd/system/dk-update.service <<UNIT
[Unit]
Description=DK Quant: take new server code from GitHub
[Service]
Type=oneshot
User=dkquant
ExecStart=/bin/sh /opt/dk-quant/server/update.sh
TimeoutStartSec=50
ProtectSystem=strict
ReadWritePaths=/opt/dk-quant
$SAFE
UNIT
cat > /etc/systemd/system/dk-update.timer <<UNIT
[Unit]
Description=DK Quant: check GitHub every minute
[Timer]
OnBootSec=60
OnUnitInactiveSec=60
[Install]
WantedBy=timers.target
UNIT
[ -f /etc/caddy/Caddyfile.original ] || cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.original
cat > /etc/caddy/Caddyfile <<CADDY
$HOST {
	@dk path /liq /status
	handle @dk {
		reverse_proxy 127.0.0.1:8787
	}
	handle {
		respond 404
	}
}
CADDY
systemctl daemon-reload
systemctl enable -q dk-liq.service dk-update.timer caddy
systemctl restart dk-liq.service caddy
systemctl start dk-update.timer

say "4/4 检查（最多等一分钟）"
trap - ERR
for i in $(seq 1 12); do sleep 5; curl -fsS -m 5 "https://$HOST/status" >/tmp/dk-status 2>/dev/null && OUT=1 && break || OUT=0; done
if curl -fsS -m 5 http://127.0.0.1:8787/status >/tmp/dk-local; then echo "✅ 爆仓程序在运行"; else echo "❌ 爆仓程序没起来"; journalctl -u dk-liq -n 15 --no-pager; fi
if [ "$OUT" = 1 ]; then echo "✅ 外网地址能打开：https://$HOST/status"; else echo "❌ 外网地址还打不开，多半是防火墙没放行 80 和 443"; journalctl -u caddy -n 5 --no-pager | cut -c1-300; fi
echo; echo "完成，请把这个画面截图发给 Claude"
