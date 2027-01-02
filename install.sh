#!/usr/bin/env bash
# Install or reconfigure Plinth on Debian or Ubuntu with systemd. Safe to run again.
set -euo pipefail
umask 022
usage() { cat <<'U'
Usage: ./install.sh --url https://your-address [options]   (as root, or with sudo)
  --url URL        public address people connect to, without /mcp (required the first time)
  --ref REF        Sculta version: latest (default), main, or a tag such as v0.6.0
  --port PORT      local port your HTTPS proxy forwards to (default 8090)
  --auto-update    check for a new Sculta version every week
  --no-auto-update turn that off
  --with-photos    also build Jolteon, for studio photos of your models (--no-photos removes the tool)
  --with-labels    also build Clipen, for labels and flat artwork (--no-labels removes the tool)
  --with-animation also build BoneDry, for moving models and walking figures (--no-animation removes the tool)
  --with-nature    also build Rootcause, for trees, rocks and landscapes (--no-nature removes the tool)
  --secret-address    add a random part to the connector address, so others can't find the sign-in page
  --no-secret-address go back to the plain address
  --with-blender   also install Blender, about 1 GB, for .blend and .fbx export
U
}
URL='' REF='' PORT='' AUTO='' BLENDER=0 PHOTOS='' LABELS='' ANIMATION='' NATURE='' SECRET=''
while [ $# -gt 0 ]; do case $1 in
  --url) URL=${2:?}; shift 2;; --ref) REF=${2:?}; shift 2;; --port) PORT=${2:?}; shift 2;;
  --auto-update) AUTO=1; shift;; --no-auto-update) AUTO=0; shift;; --with-blender) BLENDER=1; shift;; --no-blender) BLENDER=0; shift;;
  --with-photos) PHOTOS=1; shift;; --no-photos) PHOTOS=0; shift;; --with-labels) LABELS=1; shift;; --no-labels) LABELS=0; shift;;
  --with-animation) ANIMATION=1; shift;; --no-animation) ANIMATION=0; shift;; --with-nature) NATURE=1; shift;; --no-nature) NATURE=0; shift;;
  --secret-address) SECRET=1; shift;; --no-secret-address) SECRET=0; shift;;
  -h|--help) usage; exit 0;; *) echo "Unknown option: $1" >&2; usage >&2; exit 2;; esac; done
[ "$(id -u)" = 0 ] || { echo "Run this as root." >&2; exit 1; }
command -v apt-get >/dev/null && [ -d /run/systemd/system ] || { echo "This needs Debian or Ubuntu with systemd." >&2; exit 1; }

HERE=$(cd "$(dirname "$0")" && pwd) ROOT=/opt/plinth ETC=/etc/plinth HOMEDIR=/srv/plinth WORK=/srv/plinth/work
# Settings given now win over the saved ones.
if [ -f $ETC/config ]; then
  saved() { sed -n "s/^$1=//p" $ETC/config; }
  URL=${URL:-$(saved PUBLIC_URL)}; REF=${REF:-$(saved SCULTA_REF)}; PORT=${PORT:-$(saved PORT)}
  case ",$(saved EXTRAS)," in *,photos,*) PHOTOS=${PHOTOS:-1};; esac; case ",$(saved EXTRAS)," in *,labels,*) LABELS=${LABELS:-1};; esac
  case ",$(saved EXTRAS)," in *,animation,*) ANIMATION=${ANIMATION:-1};; esac; case ",$(saved EXTRAS)," in *,nature,*) NATURE=${NATURE:-1};; esac
fi
REF=${REF:-latest}; PORT=${PORT:-8090}; URL=${URL%/}; URL=${URL%/mcp}
[[ $URL =~ ^https?://[A-Za-z0-9.:-]+$ ]] || { echo "Give --url, for example https://sculta.example.com" >&2; exit 2; }
# Without HTTPS, anyone on the way could read the token. Plain HTTP is only for tests on the VM itself.
[[ $URL =~ ^https:// || $URL =~ ^http://(localhost|127\.0\.0\.1)(:[0-9]+)?$ ]] || { echo "Use an address that starts with https://. Over http://, others could read your token." >&2; exit 2; }
[[ $REF =~ ^[A-Za-z0-9._/-]+$ && $REF != -* ]] || { echo "Bad --ref" >&2; exit 2; }
[[ $PORT =~ ^[0-9]+$ ]] || { echo "Bad --port" >&2; exit 2; }

echo "==> Installing system packages"
export DEBIAN_FRONTEND=noninteractive
# Keep settings files that are already there. Otherwise apt stops to ask, and fails when nobody can answer (Zipbox has one of these).
KEEP=(--force-confdef --force-confold)
dpkg "${KEEP[@]}" --configure -a >/dev/null
install_pkgs() { apt-get install -y -qq --no-install-recommends "${KEEP[@]/#/-oDpkg::Options::=}" "$@" >/dev/null; }
apt-get update -qq
install_pkgs build-essential ca-certificates curl git openssl util-linux xz-utils
[ $BLENDER = 0 ] || install_pkgs blender python3-numpy

mkdir -p $ROOT/releases $ETC $HOMEDIR
NODE=$(command -v node || true)
if [ -z "$NODE" ] || [ "$("$NODE" -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  NODE=$ROOT/node/bin/node
  if [ ! -x $NODE ]; then
    echo "==> Installing Node.js 22 into $ROOT/node"
    case $(uname -m) in x86_64) A=x64;; aarch64) A=arm64;; *) echo "Unsupported CPU" >&2; exit 1;; esac
    T=$(mktemp -d); B=https://nodejs.org/dist/latest-v22.x
    curl -fsSL $B/SHASUMS256.txt -o "$T/sums"
    F=$(awk -v s="linux-$A.tar.xz" 'index($2, s) { print $2 }' "$T/sums")
    curl -fsSL "$B/$F" -o "$T/$F"; (cd "$T" && grep " $F\$" sums | sha256sum -c --quiet)
    mkdir -p $ROOT/node; tar -xJf "$T/$F" -C $ROOT/node --strip-components=1; rm -rf "$T"
  fi
fi
PATH=$(dirname "$NODE"):$PATH; export PATH

echo "==> Installing the gateway"
getent passwd plinth >/dev/null || useradd --system --home-dir /srv/plinth --shell /usr/sbin/nologin plinth
getent passwd plinth-gw >/dev/null || useradd --system --no-create-home --shell /usr/sbin/nologin -g plinth plinth-gw
for u in plinth-build plinth-test; do getent passwd $u >/dev/null || useradd --system --no-create-home --shell /usr/sbin/nologin $u; done
# The parent belongs to root, so nothing running as plinth can replace the work folder with a link to somewhere else.
chown root:plinth $HOMEDIR; chmod 750 $HOMEDIR
if [ -L $WORK ]; then echo "$WORK is a link, not a folder. Stopping, because that isn't something Plinth creates." >&2; exit 1; fi
mkdir -p $WORK; chown plinth:plinth $WORK; chmod 2770 $WORK
for f in app scripts systemd test package.json package-lock.json; do rm -rf "${ROOT:?}/$f"; cp -r "$HERE/$f" $ROOT/; done
(cd $ROOT && npm ci --omit=dev --ignore-scripts --no-audit --no-fund --silent)
chown -R root:root $ROOT/app $ROOT/scripts $ROOT/test $ROOT/node_modules; chmod -R go-w $ROOT/app $ROOT/scripts $ROOT/test $ROOT/node_modules
(umask 077; for s in token linkkey; do [ -s $ETC/$s ] || openssl rand -hex 32 > $ETC/$s; done)
(umask 077; touch $ETC/address; [ "$SECRET" != 1 ] || [ -s $ETC/address ] || openssl rand -hex 12 > $ETC/address; [ "$SECRET" != 0 ] || : > $ETC/address)
EXTRAS=; [ "$PHOTOS" != 1 ] || EXTRAS=photos; [ "$LABELS" != 1 ] || EXTRAS=${EXTRAS:+$EXTRAS,}labels
[ "$ANIMATION" != 1 ] || EXTRAS=${EXTRAS:+$EXTRAS,}animation; [ "$NATURE" != 1 ] || EXTRAS=${EXTRAS:+$EXTRAS,}nature
printf 'PUBLIC_URL=%s\nSCULTA_REF=%s\nPORT=%s\nMCP_PORT=9201\nNODE=%s\nEXTRAS=%s\n' "$URL" "$REF" "$PORT" "$NODE" "$EXTRAS" > $ETC/config
for u in $ROOT/systemd/*.service $ROOT/systemd/*.timer; do sed -e "s#@NODE@#$NODE#g" -e "/@SANDBOX@/{r $ROOT/systemd/sandbox.conf" -e "d}" "$u" > /etc/systemd/system/"$(basename "$u")"; done
cp -r $ROOT/systemd/*.d /etc/systemd/system/
ln -sfn $ROOT/scripts/update.sh /usr/local/bin/plinth-update
systemctl daemon-reload

$ROOT/scripts/update.sh --no-restart
ln -sfn $ROOT/current/sculta /usr/local/bin/sculta
systemctl enable --quiet plinth-mcp plinth-gateway
systemctl restart plinth-mcp plinth-gateway
[ "$AUTO" != 1 ] || systemctl enable --now --quiet plinth-update.timer
[ "$AUTO" != 0 ] || systemctl disable --now --quiet plinth-update.timer
for _ in $(seq 30); do curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 && break; sleep 1; done
# A reply alone isn't enough: something else may already be using the port.
sleep 2
if ! curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null || ! systemctl is-active --quiet plinth-mcp plinth-gateway; then
  echo "Plinth did not start. Is something else using port $PORT or 9201? Look at: journalctl -u plinth-gateway -u plinth-mcp" >&2; exit 1
fi
cat <<D

Ready.
  Forward HTTPS for $URL to 127.0.0.1:$PORT
  Connector URL:  $(if [ -s $ETC/address ]; then printf 'secret. Show it with: echo "%s/mcp/$(cat %s/address)"' "$URL" "$ETC"; else echo "$URL/mcp"; fi)
  Show the token: ${SUDO_USER:+sudo }cat $ETC/token
D
