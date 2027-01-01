#!/usr/bin/env bash
# Build a Sculta version, test it, and switch to it only if the test passes.
#   plinth-update [latest|main|TAG] [--force]
# With no version it follows SCULTA_REF in /etc/plinth/config.
set -euo pipefail
umask 022
ROOT=/opt/plinth ETC=/etc/plinth REPO=https://github.com/wrong-nebula/sculta
REF='' FORCE=0 RESTART=1 NEW='' SWAP=''
cleanup() {
  rm -rf $ROOT/build ${NEW:+"$NEW"}
  [ -z "$SWAP" ] || { swapoff "$SWAP" 2>/dev/null || true; rm -f "$SWAP"; }
}
for a in "$@"; do case $a in --force) FORCE=1;; --no-restart) RESTART=0;; -*) echo "Unknown option: $a" >&2; exit 2;; *) REF=$a;; esac; done
[ "$(id -u)" = 0 ] || { echo "Run this as root." >&2; exit 1; }
exec 9>/run/plinth-update.lock; flock -n 9 || { echo "An update is already running." >&2; exit 1; }
set -a; . $ETC/config; set +a
REF=${REF:-$SCULTA_REF}
[[ $REF =~ ^[A-Za-z0-9._/-]+$ && $REF != -* ]] || { echo "Bad version: $REF" >&2; exit 2; }
if [ "$REF" = latest ]; then
  REF=$(git ls-remote --tags --refs $REPO 'v*' | sed 's#.*refs/tags/##' | { grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' || true; } | sort -V | tail -1)
  [ -n "$REF" ] || { echo "No Sculta release found." >&2; exit 1; }
fi

B=$ROOT/build; export RUSTUP_HOME=$B/rustup CARGO_HOME=$B/cargo
# Sculta's code is not trusted here. It's built, and later tested, in throwaway systemd sandboxes: separate users that
# can't see the token or your files, no access to this terminal, and nothing left running afterwards.
# (The fixed name lets plinth-sandbox.service.d apply. Programs start through env, which looks in the sandbox's own PATH.)
sandbox() { systemd-run --unit=plinth-sandbox --quiet --wait --pipe --collect -p Restart=no -p InaccessiblePaths="-/etc/plinth -/srv/plinth" "$@" </dev/null; }
as_build() {
  sandbox -p User=plinth-build -p WorkingDirectory=$B -p ReadWritePaths=$B -p NoNewPrivileges=yes -p CapabilityBoundingSet= -p ProtectSystem=strict \
    -p ProtectHome=yes -p PrivateTmp=yes -p PrivateDevices=yes -p ProtectProc=invisible -p RestrictSUIDSGID=yes -p Nice=5 \
    --setenv=HOME=$B --setenv=RUSTUP_HOME=$RUSTUP_HOME --setenv=CARGO_HOME=$CARGO_HOME --setenv=PATH="$CARGO_HOME/bin:/usr/bin:/bin" --setenv=LANG=C.UTF-8 \
    ${HTTPS_PROXY:+--setenv=HTTPS_PROXY="$HTTPS_PROXY"} ${SSL_CERT_FILE:+--setenv=SSL_CERT_FILE="$SSL_CERT_FILE"} /usr/bin/env "$@"
}
trap cleanup EXIT; rm -rf $B $ROOT/build.swap
install -d -o plinth-build -g plinth-build -m 700 $B
as_build git -c advice.detachedHead=false clone -q --depth 1 --branch "$REF" $REPO $B/src
SHA=$(as_build git -C $B/src rev-parse HEAD)
[[ $SHA =~ ^[0-9a-f]{40,64}$ ]] || { echo "Unexpected version id." >&2; exit 1; }
DEST=$ROOT/releases/$SHA CUR=$(readlink $ROOT/current 2>/dev/null || true)
if [ "$CUR" = "$DEST" ] && [ $FORCE = 0 ]; then echo "Sculta $REF is already installed (${SHA:0:7})."; exit 0; fi

if [ ! -x $DEST/sculta-mcp ] || [ $FORCE = 1 ]; then
  echo "==> Building Sculta $REF (${SHA:0:7}). This takes a few minutes"
  if ! OUT=$(as_build bash -c 'curl -fsSL https://sh.rustup.rs | sh -s -- -y --no-modify-path --profile minimal --default-toolchain none' 2>&1 &&
    as_build rustup toolchain install stable --profile minimal --no-self-update 2>&1); then echo "$OUT" >&2; echo "Could not set up Rust." >&2; exit 1; fi
  PKGS=(-p sculta-cli) BINS=(sculta)
  for c in $("$NODE" -p "JSON.parse(require('fs').readFileSync('$ROOT/app/servers.json')).map(s=>s.bin).join(' ')"); do
    if [ -d "$B/src/crates/$c" ]; then PKGS+=(-p "$c"); BINS+=("$c"); else echo "    $c is not in this version; skipping it"; fi
  done
  # The compiler needs about 2 GB for Sculta's largest part. Add swap for the build if the machine is short.
  kb() { awk -v k="$1:" '$1 == k {print $2}' /proc/meminfo; }
  if [ $(( $(kb MemTotal) + $(kb SwapTotal) )) -lt 3800000 ]; then
    echo "    Little memory here: adding 3 GB of swap until the build is done"
    SWAP=$ROOT/build.swap
    { (umask 077; dd if=/dev/zero of=$SWAP bs=1M count=3072 status=none) && mkswap -q $SWAP && swapon $SWAP; } || { echo "    Could not add swap; the build may run out of memory" >&2; }
  fi
  JOBS=$(( $(kb MemTotal) / 1900000 )); CPUS=$(nproc)
  [ $JOBS -ge 1 ] || JOBS=1; [ $JOBS -le "$CPUS" ] || JOBS=$CPUS
  as_build bash -c 'cd "$1" && shift && RUSTUP_TOOLCHAIN=stable cargo build --quiet --locked --release "$@"' _ $B/src -j$JOBS "${PKGS[@]}"
  NEW=$(mktemp -d $ROOT/releases/.new.XXXXXX)
  # The build user reads each program and root only writes what it's given, so a swapped file can't leak anything.
  for b in "${BINS[@]}"; do as_build cat $B/src/target/release/"$b" > "$NEW/$b"; done
  chmod 755 "$NEW" "$NEW"/*
fi

echo "==> Testing it"
BOX=(); while read -r line; do case $line in [A-Z]*=*) BOX+=(-p "$line");; esac; done < $ROOT/systemd/sandbox.conf
if ! sandbox -p User=plinth-test -p RuntimeDirectory=plinth-test -p WorkingDirectory=/run/plinth-test "${BOX[@]}" \
  --setenv=PATH="$PATH" --setenv=SCULTA_BIN="${NEW:-$DEST}" --setenv=SCULTA_WORK=/run/plinth-test/work --setenv=CREDENTIALS_DIRECTORY=/run/plinth-test/creds --setenv=PUBLIC_URL=http://test \
  /usr/bin/env bash -c 'mkdir work creds && openssl rand -hex 32 > creds/linkkey && exec "$@"' _ "$NODE" $ROOT/test/smoke.mjs; then
  echo "Sculta $REF failed the test. ${CUR:+The installed version was left in place.}" >&2; exit 1
fi
if [ -n "$NEW" ]; then rm -rf "$DEST"; mv "$NEW" "$DEST"; NEW=; fi
echo "$REF" > "$DEST/VERSION"

switch() { ln -sfn "$1" $ROOT/current.tmp && mv -T $ROOT/current.tmp $ROOT/current; }
switch "$DEST"
if [ $RESTART = 1 ]; then
  systemctl restart plinth-mcp; sleep 3
  if ! systemctl is-active --quiet plinth-mcp; then
    if [ -n "$CUR" ]; then switch "$CUR"; systemctl restart plinth-mcp; echo "The service did not start; went back to the previous version." >&2; fi
    exit 1
  fi
fi
# Keep this version and the one before it.
for d in $ROOT/releases/*/; do d=${d%/}; [ "$d" = "$DEST" ] || [ "$d" = "$CUR" ] || rm -rf "$d"; done
echo "Now running Sculta $REF (${SHA:0:7})."
