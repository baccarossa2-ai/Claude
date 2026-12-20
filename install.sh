#!/usr/bin/env bash
# Installer di netshare - SOLO LINUX.
#
#   PC che condivide le app:
#     curl -fsSL "$NETSHARE_BASE_URL/install.sh" | bash
#   Macchina server (quella di cui userai la rete):
#     curl -fsSL "$NETSHARE_BASE_URL/install.sh" | bash -s -- --server
set -euo pipefail

BASE_URL="${NETSHARE_BASE_URL:-https://raw.githubusercontent.com/baccarossa2-ai/claude/netshare}"
MODE="client"; WG_PORT=51820; TCP_PORT=443
for a in "$@"; do
  case "$a" in
    --server) MODE="server" ;;
    --port=*) WG_PORT="${a#--port=}" ;;
    --tcp=*)  TCP_PORT="${a#--tcp=}" ;;
  esac
done

say()  { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m!!\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31mERRORE:\033[0m %s\n' "$*" >&2; exit 1; }

[ "$(uname -s)" = "Linux" ] || die "netshare si installa solo su Linux (rilevato: $(uname -s))."

ME="$(id -un)"
if [ "$(id -u)" -eq 0 ]; then SUDO=""; else
  command -v sudo >/dev/null 2>&1 || die "serve 'sudo' (oppure esegui come root)."
  SUDO="sudo"
fi

# pkgs "apt" "dnf" "pacman" "zypper" "apk"  -> installa i nomi giusti per la distro
pkgs() {
  if   command -v apt-get >/dev/null; then $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq $1
  elif command -v dnf     >/dev/null; then $SUDO dnf install -y -q $2
  elif command -v pacman  >/dev/null; then $SUDO pacman -S --needed --noconfirm $3
  elif command -v zypper  >/dev/null; then $SUDO zypper -q install -y $4
  elif command -v apk     >/dev/null; then $SUDO apk add -q $5
  else return 1; fi
}
command -v apt-get >/dev/null && $SUDO apt-get update -qq || true

fetch() {  # fetch NOME DESTINAZIONE: copia locale se c'è, altrimenti scarica
  local tmp; tmp="$(mktemp)"
  if [ -n "$SRC_DIR" ] && [ -f "$SRC_DIR/$1" ]; then cp "$SRC_DIR/$1" "$tmp"
  else curl -fsSL "$BASE_URL/$1" -o "$tmp" || die "download fallito: $BASE_URL/$1"; fi
  head -1 "$tmp" | grep -q '^#!' || die "il file scaricato ($1) non è valido"
  $SUDO install -D -m 755 "$tmp" "$2"; rm -f "$tmp"
}
SRC_DIR=""
if [ -n "${BASH_SOURCE[0]:-}" ] && [ -f "${BASH_SOURCE[0]}" ]; then
  SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fi

sudoers() {  # sudoers PERCORSO_HELPER NOME_FILE: l'utente può usare l'helper senza password
  [ "$(id -u)" -eq 0 ] && [ "$ME" = root ] && return 0
  local tmp; tmp="$(mktemp)"
  printf 'Defaults!%s !use_pty\n%s ALL=(root) NOPASSWD: %s\n' "$1" "$ME" "$1" > "$tmp"
  $SUDO visudo -cf "$tmp" >/dev/null || die "regola sudo non valida"
  $SUDO install -m 440 "$tmp" "/etc/sudoers.d/$2"; rm -f "$tmp"
}

wg_kernel_or_go() {
  $SUDO modprobe wireguard 2>/dev/null || true
  if [ ! -d /sys/module/wireguard ] && ! command -v wireguard-go >/dev/null; then
    pkgs wireguard-go wireguard-go wireguard-go wireguard-go wireguard-go 2>/dev/null \
      || warn "Il kernel non ha WireGuard e wireguard-go non è installabile: aggiorna il kernel (>= 5.6)."
  fi
}

if [ "$MODE" = "server" ]; then
  say "Configuro questa macchina come SERVER netshare…"
  pkgs "openssh-server wireguard-tools iptables iproute2 curl sudo python3" \
       "openssh-server wireguard-tools iptables iproute curl sudo python3" \
       "openssh wireguard-tools iptables iproute2 curl sudo python" \
       "openssh wireguard-tools iptables iproute2 curl sudo python3" \
       "openssh wireguard-tools iptables iproute2 curl sudo python3" || warn "installa a mano: openssh-server wireguard-tools iptables python3"
  command -v wg >/dev/null || die "wireguard-tools non installato."
  command -v python3 >/dev/null || die "python3 non installato."
  wg_kernel_or_go
  fetch netshare-relay  /usr/local/sbin/netshare-relay
  fetch netshare-server /usr/local/sbin/netshare-server
  $SUDO /usr/local/sbin/netshare-server init "$WG_PORT" "$TCP_PORT"
  sudoers /usr/local/sbin/netshare-server netshare-server
  if command -v systemctl >/dev/null 2>&1; then
    $SUDO systemctl enable --now ssh 2>/dev/null || $SUDO systemctl enable --now sshd 2>/dev/null || warn "avvia il servizio SSH a mano."
  fi
  IP="$(curl -fsS --max-time 8 https://api.ipify.org 2>/dev/null || echo 'IP-del-server')"
  say "Server pronto (WireGuard resta spento finché non condividi un'app)."
  echo "    Sul tuo PC esegui 'netshare setup' con:  indirizzo $IP   utente $ME   porta SSH 22"
  echo "    Nel firewall del provider cloud apri: TCP 22 (SSH), TCP $TCP_PORT (tunnel), UDP $WG_PORT (opzionale, per il collegamento diretto)"
  exit 0
fi

say "Installo le dipendenze (python3, ssh, curl, WireGuard, zenity)…"
pkgs "python3 openssh-client curl wireguard-tools iproute2 util-linux sudo zenity libnotify-bin" \
     "python3 openssh-clients curl wireguard-tools iproute util-linux sudo zenity libnotify" \
     "python openssh curl wireguard-tools iproute2 util-linux sudo zenity libnotify" \
     "python3 openssh-clients curl wireguard-tools iproute2 util-linux sudo zenity libnotify-tools" \
     "python3 openssh-client curl wireguard-tools iproute2 util-linux setpriv sudo zenity libnotify" \
  || warn "Alcune dipendenze non sono state installate."
for c in python3 ssh wg ip setpriv; do command -v "$c" >/dev/null || die "manca '$c': installalo e riprova."; done
wg_kernel_or_go

fetch netshare-relay  /usr/local/lib/netshare/netshare-relay
fetch netshare-helper /usr/local/lib/netshare/netshare-helper
sudoers /usr/local/lib/netshare/netshare-helper netshare
mkdir -p "$HOME/.local/bin" "$HOME/.local/share/applications"
tmpd="$(mktemp -d)"
if [ -n "$SRC_DIR" ] && [ -f "$SRC_DIR/netshare" ]; then cp "$SRC_DIR/netshare" "$tmpd/n"
else curl -fsSL "$BASE_URL/netshare" -o "$tmpd/n" || die "download fallito: $BASE_URL/netshare"; fi
head -1 "$tmpd/n" | grep -q python3 || die "il file scaricato non sembra netshare"
install -m 755 "$tmpd/n" "$HOME/.local/bin/netshare"; rm -rf "$tmpd"

cat > "$HOME/.local/share/applications/netshare.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=netshare
Comment=Fai usare a un'app la rete di un server
Exec=$HOME/.local/bin/netshare
Icon=network-workgroup
Terminal=false
Categories=Network;
EOF

case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *)
  warn "~/.local/bin non è nel PATH: aggiungo la riga a ~/.bashrc (riapri il terminale)."
  echo 'export PATH="$HOME/.local/bin:$PATH"' >> "$HOME/.bashrc" ;;
esac
say "Installato! Avvialo dal menu applicazioni (netshare) oppure con: netshare"
