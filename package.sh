#!/usr/bin/env bash
set -euo pipefail

UUID="quickfolders@local"
SOURCE_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
DIST_DIR="$SOURCE_DIR/dist"
BUILD_DIR="$(mktemp -d)"

cleanup() {
    rm -rf "$BUILD_DIR"
}
trap cleanup EXIT

command -v glib-compile-schemas >/dev/null 2>&1 || {
    echo "glib-compile-schemas is required but was not found." >&2
    exit 1
}

command -v zip >/dev/null 2>&1 || {
    echo "zip is required but was not found." >&2
    exit 1
}

mkdir -p "$DIST_DIR"

rsync -a \
    --exclude='.git' \
    --exclude='.gitignore' \
    --exclude='dist' \
    --exclude='*.zip' \
    --exclude='schemas/gschemas.compiled*' \
    "$SOURCE_DIR/" "$BUILD_DIR/"

glib-compile-schemas "$BUILD_DIR/schemas"

(cd "$BUILD_DIR" && zip -qr "$DIST_DIR/$UUID.shell-extension.zip" .)

echo "Created $DIST_DIR/$UUID.shell-extension.zip"
