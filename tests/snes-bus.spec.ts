/**
 * Tests of the S-bus with a made-up LoROM cartridge and tiny 65816 programs,
 * assembled by hand. (The ROM suites by undisbeliever and PeterLemon need the
 * PPU to show their results. Here, the bus is tested on its own.)
 *
 * 合成した LoROM カートリッジと、手でアセンブルしたごく小さな 65816 の
 * プログラムで、SNES（スーパーファミコン）の S バスの動作を調べる。
 * （undisbeliever と PeterLemon の ROM は、結果の表示に PPU が必要になる。ここ
 * ではバスだけを単独で調べる。）
 */

import { beforeEach, describe, expect, it } from "vitest";
import { Snes, SnesButton } from "../src/cores/snes/snes";
import {
  LINES_PER_FRAME,
  MASTERS_PER_LINE,
} from "../src/cores/snes/bus";

/**
 * Build a minimal LoROM image: code at $00:8000, a plausible header,
 * NMI handler at $8100 (INC $10 / RTI), IRQ handler at $8200
 * (INC $11 / RTI), reset → $8000.
 *
 * 最小限の LoROM イメージを作る。コードは $00:8000、もっともらしいヘッダ、NMI
 * ハンドラは $8100（INC $10 / RTI）、IRQ ハンドラは $8200（INC $11 / RTI）、
 * リセット先は $8000。
 */
function buildRom(code: number[], opts: { sram?: boolean } = {}): Uint8Array {
  const rom = new Uint8Array(0x8000); // one 32 KiB bank / 32 KiB のバンク 1 つ
  rom.set(code, 0);
  // NMI handler: INC $10; RTI
  // NMI ハンドラ: INC $10; RTI
  rom.set([0xe6, 0x10, 0x40], 0x100);
  // IRQ handler: LDA $4211 (acknowledges the IRQ: the line stays active until
  // this is read); INC $11; RTI
  // IRQ ハンドラ: LDA $4211（割り込みを取り下げる。IRQ 線は、ここを読むまで
  // アサートされたままになる）; INC $11; RTI
  rom.set([0xad, 0x11, 0x42, 0xe6, 0x11, 0x40], 0x200);

  const h = 0x7fb0;
  const title = "TSNES BUS TEST       ";
  for (let i = 0; i < 21; i++) rom[h + 0x10 + i] = title.charCodeAt(i);
  rom[h + 0x25] = 0x20; // mode: LoROM, slow / モード: LoROM、低速
  rom[h + 0x26] = opts.sram ? 0x02 : 0x00; // chipset: ROM+RAM+battery / ROM only
                                           // チップ構成: ROM、RAM、バッテリー / ROM のみ
  rom[h + 0x27] = 0x08; // size / サイズ
  rom[h + 0x28] = opts.sram ? 0x03 : 0x00; // 1 KiB << 3 = 8 KiB (ALTTP-sized)
                                           // 1 KiB << 3 = 8 KiB（神々のトライフォースと同じ）
  rom[h + 0x2c] = 0xff; // checksum complement / チェックサムの補数
  rom[h + 0x2d] = 0xff;
  rom[h + 0x2e] = 0x00; // checksum / チェックサム
  rom[h + 0x2f] = 0x00;
  // Emulation-mode vectors.
  // エミュレーションモードのベクタ。
  const vec = (off: number, v: number) => {
    rom[h + off] = v & 0xff;
    rom[h + off + 1] = v >> 8;
  };
  vec(0x4a, 0x8100); // NMI ($FFFA)
  vec(0x4c, 0x8000); // RESET ($FFFC)
  vec(0x4e, 0x8200); // IRQ/BRK ($FFFE)
  return rom;
}

/**
 * Build a 4 MiB HiROM image whose 32 KiB pages each hold a marker: the high
 * byte of the page's file offset, with bit 7 set in the upper half of a
 * 64 KiB bank. Bank $FD:1234 therefore reads $3D and $FE:9234 reads $BE.
 *
 * 4 MiB の HiROM イメージを作る。各 32 KiB ページには、ファイル内の位置の上位
 * バイトを入れる。64 KiB バンクの上位半分では bit 7 を立てる。したがって
 * バンク $FD:1234 は $3D、$FE:9234 は $BE を返す。
 */
function buildHiRom4MB(): Uint8Array {
  const rom = new Uint8Array(0x400000);
  for (let page = 0; page < rom.length / 0x8000; page++) {
    rom.fill(
      (page >> 1) | ((page & 1) << 7),
      page * 0x8000,
      (page + 1) * 0x8000,
    );
  }
  const h = 0xffb0;
  const title = "TSNES HIROM TEST     ";
  for (let i = 0; i < 21; i++) rom[h + 0x10 + i] = title.charCodeAt(i);
  rom[h + 0x25] = 0x21; // mode: HiROM, slow / モード: HiROM、低速
  rom[h + 0x26] = 0x00; // chipset: ROM only / チップ構成: ROM のみ
  rom[h + 0x27] = 0x0c; // 4 MiB / 4 MiB
  rom[h + 0x28] = 0x00; // no SRAM / SRAM なし
  rom[h + 0x2c] = 0xff; // checksum complement / チェックサムの補数
  rom[h + 0x2d] = 0xff;
  rom[h + 0x2e] = 0x00; // checksum / チェックサム
  rom[h + 0x2f] = 0x00;
  const vec = (off: number, v: number) => {
    rom[h + off] = v & 0xff;
    rom[h + off + 1] = v >> 8;
  };
  vec(0x4a, 0x8000); // NMI
  vec(0x4c, 0x8000); // RESET
  vec(0x4e, 0x8000); // IRQ/BRK
  return rom;
}

/** CLI then spin: 58, 80 FE (BRA -2).
 *  CLI のあと、同じ場所を回り続ける: 58、80 FE（BRA -2）。 */
const SPIN = [0x58, 0x80, 0xfe];

function runMasters(snes: Snes, masters: number): void {
  const end = snes.bus.master + masters;
  while (snes.bus.master < end) {
    if (!snes.cpu.serviceInterrupts()) snes.cpu.step();
  }
}

describe("SNES S-bus", () => {
  let snes: Snes;
  beforeEach(() => {
    snes = new Snes(buildRom(SPIN));
  });

  it("boots from the reset vector in emulation mode", () => {
    expect(snes.cpu.e).toBe(true);
    expect(snes.cpu.pbr).toBe(0);
    // After reset() the PC sits at the vector target.
    // reset()のあと、PC はベクタが指す場所にある。
    expect(snes.cpu.pc).toBe(0x8000);
  });

  it("fires NMI once per frame when enabled, none when disabled", () => {
    snes.bus.write(0x4200, 0x80); // NMI enable / NMI を有効にする
    const frames = 10;
    runMasters(snes, MASTERS_PER_LINE * LINES_PER_FRAME * frames);
    const count = snes.peek(0x000010);
    expect(Math.abs(count - frames)).toBeLessThanOrEqual(1);

    snes.bus.write(0x4200, 0x00);
    const before = snes.peek(0x000010);
    runMasters(snes, MASTERS_PER_LINE * LINES_PER_FRAME * 5);
    expect(snes.peek(0x000010)).toBe(before);
  });

  it("$4210 reports and clears the NMI flag", () => {
    runMasters(snes, MASTERS_PER_LINE * 226); // into vblank / VBlank に入る
    const first = snes.bus.read(0x4210);
    expect(first & 0x80).toBe(0x80);
    const second = snes.bus.read(0x4210);
    expect(second & 0x80).toBe(0);
  });

  it("V-IRQ fires on the programmed line and acks via $4211", () => {
    snes.bus.write(0x4209, 100); // VTIME = 100
    snes.bus.write(0x420a, 0);
    snes.bus.write(0x4200, 0x20); // V-IRQ enable / V-IRQ を有効にする
    runMasters(snes, MASTERS_PER_LINE * LINES_PER_FRAME * 3);
    const irqs = snes.peek(0x000011);
    expect(Math.abs(irqs - 3)).toBeLessThanOrEqual(1);
  });

  it("multiplier and divider produce hardware results", () => {
    snes.bus.write(0x4202, 0xa7);
    snes.bus.write(0x4203, 0x3b);
    expect(snes.bus.read(0x4216) | (snes.bus.read(0x4217) << 8)).toBe(0xa7 * 0x3b);

    snes.bus.write(0x4204, 0x39); // dividend $E239 / 被除数 $E239
    snes.bus.write(0x4205, 0xe2);
    snes.bus.write(0x4206, 0x17); // ÷ $17
    const q = snes.bus.read(0x4214) | (snes.bus.read(0x4215) << 8);
    const rem = snes.bus.read(0x4216) | (snes.bus.read(0x4217) << 8);
    expect(q).toBe(Math.floor(0xe239 / 0x17));
    expect(rem).toBe(0xe239 % 0x17);

    snes.bus.write(0x4206, 0); // divide by zero: q=$FFFF, r=dividend / 0 で割る: 商=$FFFF、余り=被除数
    expect(snes.bus.read(0x4214) | (snes.bus.read(0x4215) << 8)).toBe(0xffff);
    expect(snes.bus.read(0x4216) | (snes.bus.read(0x4217) << 8)).toBe(0xe239);
  });

  it("general DMA copies ROM into WRAM through the $2180 port", () => {
    // Target WRAM $7E1234 via the B-bus WRAM port.
    // B-bus の WRAM ポートを使い、WRAM の $7E1234 に書く。
    snes.bus.write(0x2181, 0x34);
    snes.bus.write(0x2182, 0x12);
    snes.bus.write(0x2183, 0x00);
    // Channel 0: A→B, mode 0, A-bus $00:8300 (ROM), B-bus $2180, 64 bytes.
    // チャンネル 0: A→B、モード 0、A-bus $00:8300（ROM）、B-bus $2180、64
    // バイト。
    snes.bus.write(0x4300, 0x00);
    snes.bus.write(0x4301, 0x80);
    snes.bus.write(0x4302, 0x00);
    snes.bus.write(0x4303, 0x83);
    snes.bus.write(0x4304, 0x00);
    snes.bus.write(0x4305, 64);
    snes.bus.write(0x4306, 0);
    snes.bus.write(0x420b, 0x01);

    for (let i = 0; i < 64; i++) {
      // ROM $00:8300 is file offset $0300. buildRom left zeros there, so take
      // the expected value from the cartridge.
      // ROM の $00:8300 は、ファイル内の位置 $0300 に当たる。buildRom はそこを
      // 0 のままにしているので、期待する値はカートリッジから読む。
      expect(snes.peek(0x7e1234 + i)).toBe(snes.peek(0x008300 + i));
    }
  });

  it("auto-joypad latches pad state into $4218/$4219 each vblank", () => {
    snes.setButtons(0, SnesButton.A | SnesButton.Start | SnesButton.Left);
    snes.bus.write(0x4200, 0x01); // auto-joypad on / 自動読み取りを有効にする
    runMasters(snes, MASTERS_PER_LINE * LINES_PER_FRAME * 2);
    const word = snes.bus.read(0x4218) | (snes.bus.read(0x4219) << 8);
    expect(word).toBe(SnesButton.A | SnesButton.Start | SnesButton.Left);
  });

  it("after the automatic read, $4016/$4017 say that a pad is plugged in", () => {
    // The automatic read has taken all 16 buttons, so the next bit is the 17th,
    // which is 1 for a pad and 0 for an empty port. It must not be a button:
    // the first one is B, which isn't held here.
    // 自動読み取りで 16 個のボタンはすべて読まれているので、次のビットは 17
    // ビット目で、パッドなら 1、空のポートなら 0 になる。ボタンの値が返っては
    // いけない。最初のボタンは B で、ここでは押されていない。
    snes.setButtons(0, SnesButton.Right);
    snes.bus.write(0x4200, 0x01); // auto-joypad on / 自動読み取りを有効にする
    runMasters(snes, MASTERS_PER_LINE * LINES_PER_FRAME * 2);
    expect(snes.bus.read(0x4016) & 1).toBe(1);
    expect(snes.bus.read(0x4017) & 1).toBe(1);
  });

  it("WRAM data port wraps its 17-bit address", () => {
    snes.bus.write(0x2181, 0xff);
    snes.bus.write(0x2182, 0xff);
    snes.bus.write(0x2183, 0x01); // $1FFFF
    snes.bus.write(0x2180, 0xaa); // last byte / 最後のバイト
    snes.bus.write(0x2180, 0xbb); // wraps to $00000 / $00000 に折り返す
    expect(snes.peek(0x7fffff)).toBe(0xaa);
    expect(snes.peek(0x7e0000)).toBe(0xbb);
  });

  it("savestate roundtrip is byte-identical", () => {
    snes.bus.write(0x4200, 0x81);
    runMasters(snes, MASTERS_PER_LINE * 300);
    const s1 = snes.saveState();
    snes.loadState(s1);
    const s2 = snes.saveState();
    expect(Buffer.from(s2).equals(Buffer.from(s1))).toBe(true);
  });
});

describe("LoROM SRAM mapping", () => {
  // Games find out whether there is a save file by reading back what they
  // wrote. ALTTP writes the new file to $70:0000+, reads it back, and deletes
  // it without a word if the checksum is wrong. If a bus maps the writes but
  // lets the reads go to the ROM mirror, creating a file leads straight back to
  // the file select screen.
  // ゲームは、書いたものを読み返して、セーブファイルがあるかどうかを判断する。
  // 「ゼルダの伝説 神々のトライフォース」は、新しいファイルを $70:0000 以降に書
  // いて読み返し、チェックサムが合わなければ何も言わずに消す。書き込みは通すの
  // に、読み取りが ROM のミラーに行ってしまうバスでは、ファイルを作っても
  // ファイル選択画面に戻されてしまう。
  it("reads back what was written through banks $70-$7D", () => {
    const snes = new Snes(buildRom(SPIN, { sram: true }));
    snes.bus.write(0x700000, 0x5a);
    snes.bus.write(0x700001, 0xa5);
    snes.bus.write(0x7012ff, 0x42);
    expect(snes.bus.read(0x700000)).toBe(0x5a);
    expect(snes.bus.read(0x700001)).toBe(0xa5);
    expect(snes.bus.read(0x7012ff)).toBe(0x42);
    // peek (debugger/plugin path) sees the same chip.
    // peek（デバッガやプラグインが使う読み取り）からも同じチップが見える。
    expect(snes.peek(0x700000)).toBe(0x5a);
  });

  it("an 8 KiB chip mirrors through the 32 KiB window and bank $F0", () => {
    const snes = new Snes(buildRom(SPIN, { sram: true }));
    snes.bus.write(0x700123, 0x77);
    expect(snes.bus.read(0x702123)).toBe(0x77); // +0x2000: same cell / +0x2000: 同じ場所
    expect(snes.bus.read(0xf00123)).toBe(0x77); // $F0 mirrors $70 / $F0 は $70 のミラー
  });

  it("upper halves of SRAM banks still map ROM", () => {
    const snes = new Snes(buildRom(SPIN, { sram: true }));
    // $70:8000 mirrors ROM (A15 page math), not the save chip.
    // $70:8000 は ROM のミラーで（A15 で決まる）、セーブ用のチップではない。
    expect(snes.bus.read(0x708000)).toBe(SPIN[0]);
  });

  it("without a chip, the SRAM window is open bus, not ROM", () => {
    const snes = new Snes(buildRom(SPIN)); // no SRAM / SRAM なし
    snes.bus.write(0x000010, 0x42); // park a value on the data bus / データバスに値を残しておく
    // If this range were decoded as ROM, the read would return SPIN[0]. On open
    // bus, it returns the last value on the bus instead.
    // この範囲を ROM としてデコードすると、SPIN[0]が読めてしまう。オープンバス
    // なら、最後にバスに乗った値が読める。
    expect(snes.bus.read(0x700000)).toBe(0x42);
  });
});

describe("HiROM cartridges", () => {
  it("maps banks $FE-$FF and their lower halves to ROM", () => {
    const snes = new Snes(buildHiRom4MB());
    // Lower halves of banks $FE and $FF hold ROM like the other HiROM banks.
    // バンク $FE と $FF の下位半分には、ほかの HiROM バンクと同じく ROM がある。
    expect(snes.bus.read(0xfd1234)).toBe(0x3d);
    expect(snes.bus.read(0xfe1234)).toBe(0x3e);
    expect(snes.bus.read(0xfe9234)).toBe(0xbe);
    expect(snes.bus.read(0xff1234)).toBe(0x3f);
    expect(snes.bus.read(0xff9234)).toBe(0xbf);
    // peek sees the same ROM / peek からも同じ ROM が見える
    expect(snes.peek(0xfe1234)).toBe(0x3e);
    // $7E and $7F stay work RAM / $7E と $7F はワーク RAM のまま
    snes.bus.write(0x7e1234, 0xaa);
    expect(snes.bus.read(0x7e1234)).toBe(0xaa);
    expect(snes.bus.read(0xfe1234)).toBe(0x3e);
  });
});
