#!/usr/bin/env bash
# Downloads the SingleStepTests vectors for the 65816 (formerly TomHarte's
# ProcessorTests), which our 65816 is compared with. There is a JSON file per
# opcode, with the state of the CPU before and after and what happens on the bus
# in each cycle. That is about 3 GB, so each file is compressed as it arrives
# (about 10 times smaller). The tests read the .json.gz files directly.
#
# SingleStepTests（以前は TomHarte 氏の ProcessorTests）の 65816 用テストベクタを
# ダウンロードする。このエミュレーターの 65816 をこれと比較する。オペコードごとに
# JSON ファイルがあり、実行前後の CPU の状態と、各サイクルのバスの動きが入って
# いる。全部で約 3 GB あるので、受け取りながら圧縮する（約 1/10 になる）。テストは
# .json.gz を直接読む。
set -euo pipefail

cd "$(dirname "$0")/.."
mkdir -p roms/65816/v1

BASE="https://raw.githubusercontent.com/SingleStepTests/65816/main/v1"

fetch() {
  # Without this, a failed download would leave an empty file that counts as done.
  # これがないと、ダウンロードに失敗したとき、空のファイルが完了扱いで残る。
  set -o pipefail
  local name="$1"
  local out="roms/65816/v1/$name.gz"
  [ -s "$out" ] && return 0
  curl -fsSL --retry 3 "$BASE/$name" | gzip -1 > "$out.tmp" && mv "$out.tmp" "$out"
}

export -f fetch
export BASE

# 256 opcodes in both modes (e: emulation, n: native), 8 downloads at a time.
# 256 個のオペコードを両方のモード（e: エミュレーション、n: ネイティブ）で。
# 同時に 8 個ずつダウンロードする。
for i in $(seq 0 255); do
  hex=$(printf "%02x" "$i")
  echo "$hex.e.json"
  echo "$hex.n.json"
done | xargs -P 8 -I {} bash -c 'fetch "$@"' _ {}

echo "65816 vectors ready: $(ls roms/65816/v1 | wc -l | tr -d ' ') files"
