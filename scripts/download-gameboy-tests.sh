#!/usr/bin/env bash
# Downloads what the Game Boy core is tested with. Everything lands in roms/,
# which is gitignored.
#
# Sources:
#   - https://github.com/c-sp/game-boy-test-roms: eighteen suites by different
#     authors (blargg, mooneye, the acid tests, Mealybug Tearoom, SameSuite and
#     more), already assembled, with pictures of what a real console shows.
#   - https://github.com/SingleStepTests/sm83: for every opcode 1,000 times the
#     state of the CPU before and after, and what it did on the bus meanwhile.
#     167 MB, so each file is compressed on arrival; the test reads .json.gz.
#
# ゲームボーイのコアのテストに使うものをダウンロードする。保存先はすべて roms/ で、
# Git の管理対象外。
#
# 入手元:
#   - https://github.com/c-sp/game-boy-test-roms: さまざまな作者による 18 種類の
#     テスト（blargg、mooneye、acid テスト、Mealybug Tearoom、SameSuite など）。
#     アセンブル済みで、実機でどう表示されるかの画像も付いている。
#   - https://github.com/SingleStepTests/sm83: オペコードごとに、実行前後の CPU の
#     状態と、その間のバスの動きが 1,000 件ずつ。167 MB あるので、1 ファイルずつ圧縮
#     しながら保存する。テストは .json.gz を読む。
set -euo pipefail

cd "$(dirname "$0")/.."
mkdir -p roms/gameboy-tests roms/sm83/v1

VERSION="v7.0"
if [ ! -d roms/gameboy-tests/blargg ]; then
  echo "Fetching the game-boy-test-roms collection $VERSION..."
  zip="$(mktemp -d)/tests.zip"
  curl -fL --retry 3 -o "$zip" \
    "https://github.com/c-sp/game-boy-test-roms/releases/download/$VERSION/game-boy-test-roms-$VERSION.zip"
  unzip -q "$zip" -d roms/gameboy-tests
  rm "$zip"
else
  echo "roms/gameboy-tests already present, skipping."
fi

BASE="https://raw.githubusercontent.com/SingleStepTests/sm83/main/v1"

fetch() {
  # Without this, a failed download would leave an empty file that counts as done.
  # これがないと、ダウンロードに失敗したとき、空のファイルが完了扱いで残る。
  set -o pipefail
  local out="roms/sm83/v1/$1.gz"
  [ -s "$out" ] && return 0
  curl -fsSL --retry 3 "$BASE/${1// /%20}" | gzip -1 > "$out.tmp" && mv "$out.tmp" "$out"
}
export -f fetch
export BASE

# Eleven opcodes don't exist, and $CB is the prefix of 256 more.
# 11 個のオペコードは存在しない。$CB は、さらに 256 個のオペコードの接頭辞。
for i in $(seq 0 255); do
  hex=$(printf "%02x" "$i")
  case "$hex" in
    cb | d3 | db | dd | e3 | e4 | eb | ec | ed | f4 | fc | fd) ;;
    *) echo "$hex.json" ;;
  esac
  echo "cb $hex.json"
done | xargs -P 8 -I {} bash -c 'fetch "$@"' _ {}

echo "Game Boy tests ready: $(find roms/gameboy-tests -name '*.gb*' | wc -l | tr -d ' ') ROMs, $(ls roms/sm83/v1 | wc -l | tr -d ' ') vector files"
