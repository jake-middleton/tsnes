# tsnes

[English](README.md) | 日本語

ブラウザで動く、NES（ファミコン）、SNES（スーパーファミコン）、N64、ゲームキューブ、ゲームボーイ、ゲームボーイカラー、ゲームボーイアドバンスのエミュレーターです。TypeScript で書かれていて、**読んでもらうこと**を目的にしています。ソースコードでは、ハードウェアの各部分を実装しているその場所で、ゲーム機がどう動くのかを説明しています。その内容が正しいことは、テスト ROM で確かめています。コメントと文書は、英語と日本語の両方で書かれています。

手持ちの ROM があれば、パソコンでもスマートフォンでも**[ここで試せます](https://jake-middleton.github.io/tsnes/)**。アップロードされるものは何もなく、エミュレーターはすべて手元の機器の中で動きます。

| ゲーム機 | 方式 | 現在の状態 |
|---|---|---|
| [NES](src/cores/nes/README.ja.md) | サイクル単位で正確 | AccuracyCoin の 147 個のテストすべてと、nestest、blargg のテスト群に合格。6 種類のカートリッジに対応し、公式に発売されたゲームの大半が動く。 |
| [SNES](src/cores/snes/README.ja.md) | CPU は正確、画面は 1 ラインずつ描画 | 2 つの CPU は、SingleStepTests のテストベクタすべてに合格。カートリッジに追加のチップを載せたゲームと、高解像度モードには未対応。 |
| [N64](src/cores/n64/README.ja.md) | ローレベル。実行しながら WebAssembly にコンパイル | 標準的なカートリッジのゲームすべてを、ゲームごとの特別な処理なしで動かすことを目標にしている。命令のタイミングは近似。 |
| [ゲームキューブ](src/cores/gamecube/README.ja.md) | プロセッサは WebAssembly にコンパイル、画面はグラフィックスチップで描画 | **実験段階。** 「大乱闘スマッシュブラザーズ DX」と、「ゼルダの伝説 風のタクト」の序盤が、スマートフォンでも本来の速さで遊べる。ほかのゲームはまだ試していない。 |
| [ゲームボーイ、ゲームボーイカラー](src/cores/gameboy/README.ja.md) | サイクル単位で正確 | SM83 のテストベクタすべてと、blargg、Mooneye のテストに合格。よく使われる 4 種類のカートリッジのチップに対応し、時計と振動も使える。通信ケーブルとスーパーゲームボーイには未対応。 |
| [ゲームボーイアドバンス](src/cores/gba/README.ja.md) | サイクル単位で正確。BIOS は自作 | **新しいコア。** プロセッサ、時間、画面について、ここで使っているテスト ROM のほとんどに合格。「ポケットモンスター エメラルド」「黄金の太陽 失われし時代」「メトロイドフュージョン」の序盤が、パソコンでは本来の速さで動く。ほかのゲームはまだ試していない。 |

対応している範囲、対応していないもの、テストの方法は、各コアの README に書いてあります。

## このプロジェクトの作り方

tsnes の開発では、**AI のコーディングエージェントを大いに活用し、必ず人間が関わっています**。コードとコメントの大部分はエージェントが書きます。何を作るか、どこまで正確にするかを決め、ゲームを遊び、実際のスマートフォンで試し、何を採用するかを最終的に判断するのは人間です。このように作られたソフトウェアを使いたくない方には、このプロジェクトは向いていません。

テストを重視しているのも、そのためです。誰が書いたコードでも、正しそうに見えるだけでは証明になりません。そこで、ほかの人たちが作ったテスト ROM や、記録された結果と照らし合わせています。その多くは実機で測定されたものです。そして、これらのゲーム機を分解し、わかったことを書き残してくれた人たちがいなければ、このプロジェクトは存在しませんでした。[クレジット](#クレジット)をご覧ください。

## はじめかた

Node 22 以降が必要です。テストには Node 24 以降を使ってください。

```sh
npm install
npm run dev    # 起動したら、.nes、.sfc、.z64、.gb、.gbc、.gba、ゲームキューブの.isoや.dolファイルをページにドロップ
```

テストを実行するには、先にテスト ROM をダウンロードします。ROM はリポジトリに含まれていません。ファイルがないテストは飛ばされます。

```sh
npm run download-roms           # NESのテストROM
npm run download-65816          # SNESのCPUのテストベクタ（約600 MB）
npm run download-spc700         # SNESの音源CPUのテストベクタ
npm run download-snes-tests     # SNESのテストROM
npm run download-n64-tests      # N64のテストROM（約300 MB）
npm run download-gameboy-tests  # ゲームボーイのテストROMとCPUのテストベクタ（約170 MB）
npm run download-arm7tdmi       # ゲームボーイアドバンスのCPUのテストベクタ（約400 MB）
npm run download-gba-tests      # ゲームボーイアドバンスのテストROM
npm test                        # 約3,900個のテスト。ブラウザは不要
```

ゲームキューブのテストには、ダウンロードは必要ありません。

プルリクエストが作られたときと、そこにコミットが追加されるたびに、GitHub がすべてのテストを実行します（[tests.yml](.github/workflows/tests.yml)）。

## 機能

これらは共通の [`Machine`](src/cores/machine.ts) インターフェースの上に作られているので、どのゲーム機でも使えます。ただし、ゲームキューブには例外が 2 つあります。プラグインはまだゲームのメモリを読めず、ムービーを動画にすることもできません。

- **ステートセーブ**: ブラウザ内に 4 つのスロットがあり、ファイルにも書き出せます。ゲーム内のセーブも保存されます。
- **TAS ツール**: ムービーの記録と再生、コマ送り、ステートセーブからの録り直し。コアは決定的に動作するので、ムービーは 1 ビットも違わずに再生されます。NES のムービーは FM2 形式（FCEUX）で読み書きできます。ほかのゲーム機では、独自のテキスト形式 `.tsm` を使います。
- **入力ビューアー**: ゲームの上にコントローラーを表示し、押されているボタンを光らせます。押しているのが自分でも、プラグインでも、ムービーでもかまいません。*Inputs* でオンにします。
- **ムービーの動画化**: *Video…* を押すと、最後に記録または再生したムービーから、ブラウザの中で MP4 ファイルを作れます。すべてのフレームが入り、音もずれません。画面フィルタと入力の表示は、オンになっていれば動画にも入ります。たいていはムービーの長さより短い時間ででき、その間もゲームを続けられます。最新の Chrome や Safari など、WebCodecs に対応したブラウザが必要です。
- **チート**: NES と SNES では Game Genie のコードとアドレスの直接指定（SNES ではプロアクションリプレイのコードも可）、N64 では GameShark のコード、ゲームボーイでは Game Genie と GameShark のコード、アドレスの直接指定、ゲームボーイアドバンスでは CodeBreaker、GameShark、Action Replay のコード、ゲームキューブでは Gecko コードと Action Replay のコードが使えます。
- **コントローラー**: キーボードとゲームパッドに対応し、割り当てはすべて変更できます。NES と SNES は 2 人まで、N64 とゲームキューブは 4 人まで、携帯機は 1 人で遊べます。本体かカートリッジに振動機能があれば、振動もします（ゲームボーイアドバンスを除く）。
- **画面フィルタ**: smooth と soft はどのゲーム機でも、scanlines と CRT はテレビにつなぐゲーム機、LCD は携帯機で使えます。ゲームキューブには、アンチエイリアスと、古いテレビのちらつきを抑えるために本体が備えていたフィルタもあります。初期設定ではすべてオフです。
- **パフォーマンスモニター**: 毎秒のフレーム数、1 フレームにかかった時間とそのグラフ、本体の各部分にかかった時間を、画面の隅に表示します。初期設定ではオフです。設定画面かスマートフォンのメニューで、*small* か *full* を選びます。
- **プラグイン**: TypeScript で書く小さなプログラムです。ゲームのメモリを読み、ボタンを押し、ゲームの上に描き、画面の横にパネルを表示できます。「神々のトライフォース」ランダマイザー用のオートトラッカーなど、4 つの例が付属しています。[プラグインの書き方](docs/PLUGINS.ja.md)

## 操作

初期設定は次のとおりです。設定画面で変更できます。

| | NES、ゲームボーイ | SNES | N64 | ゲームキューブ | ゲームボーイアドバンス |
|---|---|---|---|---|---|
| 矢印キー | 十字ボタン | 十字ボタン | 3D スティック（左 Shift を押しながらで歩く） | スティック（左 Shift を押しながらで歩く） | 十字ボタン |
| X / Z | A / B | A / B | A / B | A / B | A / B |
| S | | X | | Y | |
| A | | Y | | | |
| Q / W | | L / R | L / R | L / R | L / R |
| C | | | Z | X | |
| D | | | | Z | |
| I J K L | | | C ボタン | C スティック | |
| T F G H | | | 十字ボタン | 十字ボタン | |
| B | | | GameShark のボタン | | |
| Enter | スタート | スタート | スタート | スタート | スタート |
| 右 Shift | セレクト | セレクト | | | セレクト |

どのゲーム機でも、`P` で一時停止、`\` でコマ送り、`Tab` を押している間は早送りです。`F1`〜`F4` でステートセーブ、`F5`〜`F8` でロードします。

## ゲームキューブのディスク

ディスクは 1.4 GB あるので、全体を一度に読み込むことはしません。`.iso`、`.gcm`、`.ciso` のファイルを開き、空き容量があれば**Keep on this device**にチェックを入れてください。ブラウザがコピーを保存し、元のファイルよりずっと速く読めるようになります。次からは、ファイルを選ばなくてもゲームを始められます。チェックを入れなければ、ファイルから直接読み込んで動き、コピーは作られません。個人がゲームキューブ用に作ったプログラムは、単独の `.dol` ファイルになっていて、同じように開けます。

最初の 1 分ほどは、ゲームのコードを機器に合わせて変換しているため、動きがぎこちなくなります。変換した内容は記憶されるので、次からはもっと滑らかに始まります。ずっと遅いままの場合は、ブラウザで JavaScript の最適化（JIT）が許可されているか確認してください。プライバシーを重視するブラウザには、これを無効にしているものがあります。

## スマートフォンで遊ぶ

スマートフォンでは、専用の横向きレイアウトになります。左にゲーム、右には必要ならプラグイン、それ以外はすべて☰メニューの中です。スマートフォンを取り付けられる Bluetooth コントローラーがあれば、それが一番快適です。コントローラーがなければ、画面にボタンが表示されます。

1. コントローラーがあれば、スマートフォンの Bluetooth 設定でペアリングします。
2. サイトを開きます。Android では、Continue や Resume を押すと全画面になります。iPhone では、共有 → ホーム画面に追加、を使ってください。
3. ROM を開きます。`alttp-tracker` などのプラグインは、メニューの Side panel にあります。

Continue を押すと、途中でページが閉じられていても、続きから遊べます。N64 のゲームがカクつくときは、メニューの fast mode を試してください。処理が追いつかないときに、一部のフレームの描画を省きます。アドレスの末尾に `?ui=mobile` か `?ui=desktop` を付けると、どちらかのレイアウトに固定できます。

## コードを読む

- 最初に読むなら [docs/ARCHITECTURE.ja.md](docs/ARCHITECTURE.ja.md) です。NES をコードが動く順に見ていき、その後にフロントエンドを説明します。
- [docs/GAMEBOY.ja.md](docs/GAMEBOY.ja.md) は、ゲームボーイ版の案内です。NES との違いを中心に説明します。試しに動かせる小さなプログラムもあります。
- [docs/GBA.ja.md](docs/GBA.ja.md) は、ゲームボーイアドバンスのゲームの 1 フレームをたどる案内です。
- 各コアの README には、どこから読み始めればよいかが書いてあります: [NES](src/cores/nes/README.ja.md)、[SNES](src/cores/snes/README.ja.md)、[N64](src/cores/n64/README.ja.md)、[ゲームキューブ](src/cores/gamecube/README.ja.md)、[ゲームボーイ](src/cores/gameboy/README.ja.md)、[ゲームボーイアドバンス](src/cores/gba/README.ja.md)。
- [docs/WEBASSEMBLY.ja.md](docs/WEBASSEMBLY.ja.md) では、WebAssembly が何に役立つのか、N64 のコアがゲームの実行中にどうやってそれを生成するのかを説明しています。ゲームキューブのコアも同じように動きます。
- [docs/PLUGINS.ja.md](docs/PLUGINS.ja.md) はプラグイン API の説明です。
- [AGENTS.ja.md](AGENTS.ja.md) には、コードを変更するときの規則があります。AI エージェント向けに書かれていますが、人間にも当てはまります。

## 公開のしかた

`main` にプッシュするたびに、[pages.yml](.github/workflows/pages.yml) がテストしてビルドし、GitHub Pages に公開します。テストが 1 つでも失敗すると、何も公開されません。フォークで使う場合は、先に Settings → Pages → Source を "GitHub Actions" にしてください。ROM が公開されることはありません。

## クレジット

tsnes は、多くの人たちの成果に支えられています。

- **資料**: [NESDev wiki](https://www.nesdev.org/wiki/)、nocash 氏の fullsnes と [GBATEK](https://problemkaputt.de/gbatek.htm)、[N64brew](https://n64brew.dev/) コミュニティ、[Pan Docs](https://gbdev.io/pandocs/)、Gekkio 氏の [Game Boy: Complete Technical Reference](https://gekkio.fi/files/gb-docs/gbctr.pdf)、ゲームボーイアドバンスの画面用チップを測定した [hw-docs](https://github.com/nba-emu/hw-docs)。
- **テスト**: kevtris 氏の nestest、[nes-test-roms](https://github.com/christopherpow/nes-test-roms) に集められた blargg 氏らのテスト、[AccuracyCoin](https://github.com/100thCoin/AccuracyCoin)、[SingleStepTests](https://github.com/SingleStepTests)、PeterLemon 氏の [SNES](https://github.com/PeterLemon/SNES) 用と [N64](https://github.com/PeterLemon/N64) 用の ROM、[nemu64-test](https://github.com/thelemmy/nemu64-test)。ゲームボーイでは、[c-sp 氏が集めたテスト ROM](https://github.com/c-sp/game-boy-test-roms)。作者は、blargg、Gekkio（Mooneye）、Wilbert Pol、Matt Currie（Mealybug Tearoom と acid テスト）、Austin Appleby（GBMicrotest）、Lior Halphon（SameSuite）、Christoph Sprenger（AGE）、sinamas（Gambatte）の各氏ほか。ゲームボーイアドバンスでは、[mGBA のテスト集](https://github.com/mgba-emu/suite)、NanoBoyAdvance の作者による hw-test、[FuzzARM](https://github.com/DenSinH/FuzzARM)、[jsmolka](https://github.com/jsmolka/gba-tests) 氏と [alyosha](https://github.com/alyosha-tas/gba-tests) 氏のテスト。
- **参考にしたエミュレーター**: ares、angrylion 氏の RDP、parallel-rdp、snes9x、bsnes、blargg 氏の snes_spc、ゲームキューブでは [Dolphin](https://dolphin-emu.org/)、ゲームボーイでは [SameBoy](https://sameboy.github.io/)。表や一覧を引用した場合は、そのファイルに出典を書いてあります。

ゲームは含まれていません。手持ちのものを使ってください。
