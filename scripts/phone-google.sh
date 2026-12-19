#!/data/data/com.termux/files/usr/bin/bash
# Run in an owner-operated Termux terminal. The signed phone app pins this file.
set -euo pipefail
umask 077
if [[ "$(uname -o)" != Android || "$(uname -m)" != aarch64 ]] || ! command -v pkg >/dev/null; then
    echo 'Open this setup in Termux on an ARM64 Android phone.' >&2
    exit 1
fi
if ! command -v python >/dev/null || ! command -v sha256sum >/dev/null; then
    pkg install -y python curl coreutils
fi
python -I -S -c 'import sys; sys.exit(0 if sys.version_info >= (3,11) else "Update Python in Termux first.")'
stage="$(mktemp -d)"
trap 'rm -rf -- "$stage"' EXIT
cd "$stage"
mkdir genie_runtimes
download() {
    curl -qfsSL --proto '=https' --proto-redir '=https' --max-time 45 --max-filesize 131072 \
        "https://raw.githubusercontent.com/fire17/Genie-Assistant/main/scripts/$1" -o "$1"
    if ! printf '%s  %s\n' "$2" "$1" | sha256sum --check --status; then
        echo 'Setup has changed. Update Genie and copy the setup command again.' >&2
        exit 1
    fi
}
download genie_runtimes/__init__.py 4b91e2adfdf7efb2ee31d6864652b87c11ffcf1cdc02ea808789caff29f9f2db
download genie_runtimes/base.py 1e82b56503a584393e8022ff3e99b001681a5af42f1738c07808429d99df3787
download genie_runtimes/antigravity.py 5c1815fc5c1a8afc527cbab80a9714527789b7eae174dceb27742992380e5ee5
download phone-google.py 532afd342ed3839c8f5fa977bdb16a9580a0488a475e5a788f8e35077cd044ea
python -I -S -B phone-google.py </dev/tty
