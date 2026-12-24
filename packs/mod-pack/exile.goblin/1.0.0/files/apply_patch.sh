#!/bin/sh
# eraTW 开除红魔馆哥布林补丁（Linux / Android / Termux）
# 用法: sh apply_patch.sh /path/to/eraTW
DIR="$(cd "$(dirname "$0")" && pwd)"
exec python3 "$DIR/apply_patch.py" "$@"
