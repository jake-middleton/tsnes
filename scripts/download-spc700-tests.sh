#!/usr/bin/env bash
# Downloads the SingleStepTests vectors for the SPC700, the SNES's sound CPU.
# They work like those for the 65816 (see download-65816-tests.sh).
# SNES の音源 CPU である SPC700 用の、SingleStepTests のテストベクタをダウンロード
# する。しくみは 65816 用と同じ（download-65816-tests.sh を参照）。
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p roms/spc700/v1
BASE="https://raw.githubusercontent.com/SingleStepTests/spc700/main/v1"
fetch() {
  # Without this, a failed download would leave an empty file that counts as done.
  # これがないと、ダウンロードに失敗したとき、空のファイルが完了扱いで残る。
  set -o pipefail
  local out="roms/spc700/v1/$1.gz"
  [ -s "$out" ] && return 0
  curl -fsSL --retry 3 "$BASE/$1" | gzip -1 > "$out.tmp" && mv "$out.tmp" "$out"
}
export -f fetch; export BASE
for i in $(seq 0 255); do printf "%02x.json\n" "$i"; done | xargs -P 8 -I {} bash -c 'fetch "$@"' _ {}
echo "spc700 vectors ready: $(ls roms/spc700/v1 | wc -l | tr -d ' ') files"
