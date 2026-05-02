#!/usr/bin/env bash
set -euo pipefail

UUID="quickfolders@local"
SOURCE_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
EXTENSIONS_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions"
TARGET_DIR="$EXTENSIONS_DIR/$UUID"

command -v glib-compile-schemas >/dev/null 2>&1 || {
    echo "glib-compile-schemas is required but was not found." >&2
    exit 1
}

mkdir -p "$TARGET_DIR"

rsync -a --delete \
    --exclude='.git' \
    --exclude='.gitignore' \
    --exclude='dist' \
    --exclude='*.zip' \
    "$SOURCE_DIR/" "$TARGET_DIR/"

glib-compile-schemas "$TARGET_DIR/schemas"

echo "Installed $UUID to $TARGET_DIR"
echo "Reload GNOME Shell if needed, then run: gnome-extensions enable $UUID"
