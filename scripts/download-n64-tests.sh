#!/usr/bin/env bash
# PeterLemon's (krom's) N64 test ROMs, programs written for the real console:
# tests for each instruction of the CPU, CP0 and CP1, for the RSP's vector unit
# (CP2), and for what the RDP can do. Each draws a table of computed and
# expected values into the framebuffer. Our tests read it from the VI's output,
# without a screen. The finished .N64 files are in that repository. Despite the
# name, their byte order is that of .z64 files (big-endian).
#
# nemu64-test (thelemmy), formerly n64-systemtest: thousands of checks
# whose expected results were measured on consoles.
#
# PeterLemon（krom）氏の N64 用テスト ROM。実機向けに書かれたプログラムで、CPU、
# CP0、CP1 の各命令、RSP のベクトルユニット（CP2）、RDP の機能をテストする。どれも、
# 計算した値と期待される値の表をフレームバッファに描く。こちらのテストでは、それを
# 画面なしで VI の出力から読み取る。ビルド済みの .N64 ファイルが、向こうのリポジトリ
# に入っている。拡張子は .N64 だが、バイト順は .z64 と同じ（ビッグエンディアン）。
#
# nemu64-test（thelemmy 氏。以前の n64-systemtest）は、何千もの検査からなる。期待
# される結果は実機で測定されたもの。
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p roms/n64-tests
BASE="https://raw.githubusercontent.com/PeterLemon/N64/master"

fetch() {
  local path="$1" out="$2"
  [ -s "$out" ] && return 0
  mkdir -p "$(dirname "$out")"
  curl -fsSL --retry 3 "$BASE/$path" -o "$out.tmp" && mv "$out.tmp" "$out"
}
export -f fetch; export BASE

# One request lists all files of the repository. Of the finished ROMs, we take
# the tests (CPUTest, RSPTest, RDPTest and a few more) and the simple HelloWorld
# ROMs, and keep their paths.
# 1 回の問い合わせで、リポジトリの全ファイルの一覧が得られる。ビルド済みの ROM の
# うち、テスト（CPUTest、RSPTest、RDPTest など）と、簡単な HelloWorld の ROM を、
# パスを変えずに保存する。
# With GITHUB_TOKEN set, as in GitHub Actions, the API allows more requests.
# GITHUB_TOKEN があると（GitHub Actions など）、API に送れるリクエストが増える。
TREE=$(curl -fsSL --retry 3 ${GITHUB_TOKEN:+-H "Authorization: Bearer $GITHUB_TOKEN"} \
  "https://api.github.com/repos/PeterLemon/N64/git/trees/master?recursive=1")
echo "$TREE" \
  | grep -o '"path": "[^"]*\.N64"' \
  | sed 's/"path": "//;s/"$//' \
  | grep -E '^(CPUTest|RSPTest|RDPTest|RDP|HelloWorld|Interrupt|Input/CPU|N64NICCC)/' \
  | while read -r path; do
      echo "$path roms/n64-tests/$path"
    done \
  | xargs -P 8 -L1 bash -c 'fetch "$@"' _

echo "n64 test roms: $(find roms/n64-tests -name '*.N64' | wc -l | tr -d ' ') images under roms/n64-tests/"

# nemu64-test has no releases, but GitHub builds the ROM for every
# change. GitHub only gives those files to users who are logged in;
# nightly.link passes them on to everybody. So ask GitHub itself which
# build is the newest and what its checksum is, and compare.
# nemu64-test にはリリースがないが、変更のたびに GitHub が ROM をビルドしている。
# GitHub はそのファイルをログインしたユーザーにしか渡さないが、nightly.link を通せば
# 誰でも受け取れる。そこで、最新のビルドとそのチェックサムを GitHub 自身に問い合わせ、
# ダウンロードしたものと照合する。
ROM=roms/n64-tests/n64-systemtest.z64
if [ ! -s "$ROM" ]; then
  read -r ID SHA < <(curl -fsSL --retry 3 ${GITHUB_TOKEN:+-H "Authorization: Bearer $GITHUB_TOKEN"} \
    "https://api.github.com/repos/thelemmy/nemu64-test/actions/artifacts?name=n64-systemtest-base-z64&per_page=100" \
    | node -e '
      const { artifacts } = JSON.parse(require("fs").readFileSync(0, "utf8"));
      const [newest] = artifacts
        .filter((a) => !a.expired && a.workflow_run.head_branch === "main")
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      if (newest) console.log(newest.id, newest.digest.replace("sha256:", ""));
    ') || true
  if [ -z "${SHA:-}" ]; then
    echo "nemu64-test: no build of it to download at the moment; its specs will be skipped"
  else
    curl -fsSL --retry 3 "https://nightly.link/thelemmy/nemu64-test/actions/artifacts/$ID.zip" -o "$ROM.zip"
    echo "$SHA  $ROM.zip" | shasum -a 256 -c - >/dev/null
    unzip -p "$ROM.zip" n64-systemtest.z64 > "$ROM.tmp"
    mv "$ROM.tmp" "$ROM"
    rm "$ROM.zip"
    echo "nemu64-test: build $ID"
  fi
fi
