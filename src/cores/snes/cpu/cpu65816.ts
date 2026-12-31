/**
 * The W65C816, the SNES's CPU (inside the Ricoh 5A22).
 *
 * It extends the 6502 to 16 bits and 24-bit addresses, and can switch between
 * the old and the new behavior at runtime.
 *
 * - The M and X flags choose whether the accumulator and the index registers
 *   are currently 8 or 16 bits wide. REP/SEP change them in the middle of a
 *   program, so every load, store and ALU operation has two widths.
 * - The E (emulation) flag makes the chip behave like a 6502: M and X are
 *   forced to 1 and the stack stays in page 1, plus a couple of page-wrap
 *   quirks in direct-page pointer fetches.
 * - There are new address spaces: D (the direct page register, which lets the
 *   zero page be anywhere in bank 0), DBR (data bank), PBR (program bank), and
 *   "long" 24-bit addressing modes that cross banks.
 * - Unlike on the NES's 2A03, decimal mode works, in both widths.
 *
 * == Cycle model ==
 *
 * As in our 6502, an instruction is a sequence of bus events: read(), write()
 * or idle() (an internal operation), each of them one CPU cycle. How many
 * master clocks a cycle costs (6/8/12, depending on the address region) is
 * decided by the bus. Because of that separation, this core can be verified on
 * its own against the SingleStepTests vectors, which specify the bus activity
 * of every instruction cycle by cycle. The wrap rules are half the difficulty,
 * and they are documented at the helpers: program accesses stay in the bank
 * PBR, and stack and direct-page accesses in bank 0, with 16-bit wraps (partly
 * 8-bit in E mode); data accesses through DBR run on into the next bank.
 *
 * The S-bus drives the interrupt lines (NMI and IRQ). This file has the
 * sequences that service them.
 *
 * W65C816。SNES（スーパーファミコン）の CPU で、リコーの 5A22 の中に入って
 * いる。
 *
 * 6502 を 16 ビットと 24 ビットアドレスに拡張したもので、以前の動作と新しい動作
 * を実行中に切り替えられる。
 *
 * - M と X のフラグで、アキュムレータとインデックスレジスタを今 8 ビットで使う
 *   か 16 ビットで使うかを決める。REP/SEP でプログラムの途中でも切り替わる
 *   ので、ロード、ストア、ALU 演算にはどれも 2 種類の幅がある。
 * - E（エミュレーション）フラグを立てると、6502 のように動く。M と X は 1 に
 *   固定され、スタックはページ 1 から出ない。ダイレクトページのポインタを読む
 *   ときのページの折り返しにも、いくつか癖がある。
 * - 新しいアドレス空間がある。D（ダイレクトページレジスタ。ゼロページをバンク 0
 *   のどこにでも置ける）、DBR（データバンク）、PBR（プログラムバンク）、それに
 *   バンクをまたげる「ロング」の 24 ビットアドレッシングモード。
 * - NES の 2A03 と違い、10 進モードが使える。どちらの幅でも動く。
 *
 * == サイクルのモデル ==
 *
 * このエミュレーターの 6502 と同じく、命令は read()、write()、idle()（内部
 * 動作）というバス動作の列で、それぞれが 1 CPU サイクルにあたる。1 サイクルが何
 * マスタークロックになるか（アドレスの領域により 6/8/12）は、バスが決める。
 * このように分けてあるので、コアだけを SingleStepTests のテストベクタで検証
 * できる。このテストベクタは、すべての命令のバス動作をサイクル単位で定めて
 * いる。難しさの半分は折り返しの規則にあり、それぞれの補助関数のところで説明し
 * ている。プログラムへのアクセスは PBR のバンクから、スタックとダイレクトページ
 * へのアクセスはバンク 0 から出ず、16 ビットで折り返す（E モードでは一部が 8
 * ビット）。DBR を使うデータアクセスは、そのまま次のバンクへ続く。
 *
 * 割り込み線（NMI と IRQ）を動かすのは S-bus。このファイルには、割り込みを
 * 受け付ける手順がある。
 */

export interface Bus65816 {
  /** One read cycle at a 24-bit address. / 24 ビットアドレスの読み込み。1 サイクル。 */
  read(addr: number): number;
  /** One write cycle. / 書き込み。1 サイクル。 */
  write(addr: number, value: number): void;
  /** One internal-operation cycle (no bus transfer).
   *  内部動作。1 サイクル（バスでの転送はない）。 */
  idle(): void;
}

// P register bits. In native mode bits 4/5 are the X and M width flags;
// in emulation mode bit 5 reads 1 and bit 4 is BRK's B on pushes.
// P レジスタのビット。ネイティブモードでは、ビット 4 と 5 が X と M の幅の
// フラグになる。エミュレーションモードでは、ビット 5 は 1 と読め、ビット 4 は
// スタックに積むときの BRK の B になる。
/**
 * Carry, zero, interrupt disable, decimal, index width, accumulator width,
 * overflow, negative.
 *
 * キャリー、ゼロ、割り込み禁止、10 進、インデックスの幅、アキュムレータの幅、
 * オーバーフロー、負。
 */
export const enum P {
  C = 0x01,
  Z = 0x02,
  I = 0x04,
  D = 0x08,
  X = 0x10,
  M = 0x20,
  V = 0x40,
  N = 0x80,
}

export class W65816 {
  /** Accumulator C (B:A). 8-bit ops preserve the high byte.
   *  アキュムレータ C（B:A）。8 ビットの演算では上位バイトが変わらない。 */
  a = 0;
  x = 0;
  y = 0;
  /** Stack pointer (16-bit; emulation mode pins the high byte to $01).
   *  スタックポインタ（16 ビット。エミュレーションモードでは上位バイトが $01 に
   *  固定される）。 */
  s = 0x01ff;
  /** Direct page base. / ダイレクトページの先頭。 */
  d = 0;
  /** Data bank (high 8 of 24-bit data addresses).
   *  データバンク（24 ビットのデータアドレスの上位 8 ビット）。 */
  dbr = 0;
  /** Program bank. / プログラムバンク。 */
  pbr = 0;
  pc = 0;
  p = P.M | P.X | P.I;
  /** Emulation mode flag (the hidden E bit, swapped with carry by XCE).
   *  エミュレーションモードのフラグ（表には出ない E ビット。XCE でキャリーと
   *  入れ替わる）。 */
  e = true;

  /** WAI/STP latches (cleared by interrupts / reset respectively).
   *  WAI/STP のラッチ（それぞれ割り込み、リセットで解除される）。 */
  waiting = false;
  stopped = false;

  // Interrupt lines, driven by the system bus.
  // 割り込み線。システムバスが動かす。
  nmiPending = false;
  irqLine = false;

  constructor(private bus: Bus65816) {}

  // ==========================================================================
  // Width & flag plumbing
  // 幅とフラグの処理
  // ==========================================================================

  /**
   * Accumulator/memory ops are 8-bit?
   *
   * Accumulator/memory width, consulted at run time: the same opcode bytes
   * mean different things depending on these flags. (That is also why a 65816
   * disassembler has to follow REP and SEP.)
   *
   * アキュムレータとメモリの演算は 8 ビットか？
   *
   * 実行時に調べる。同じオペコードのバイト列でも、これらのフラグで意味が変わる
   * からである（65816 の逆アセンブラが REP と SEP を追わなければならないのも、
   * このため）。
   */
  private m8(): boolean {
    return this.e || (this.p & P.M) !== 0;
  }

  /** Index ops are 8-bit? / インデックスの演算は 8 ビットか？ */
  private x8(): boolean {
    return this.e || (this.p & P.X) !== 0;
  }

  /** Set N from the sign bit and Z for zero, as nearly every instruction does.
   *  ほぼすべての命令と同じように、符号ビットから N を、ゼロかどうかから Z を
   *  決める。 */
  private setNZ8(v: number): number {
    this.p = (this.p & ~(P.N | P.Z)) | (v & 0x80) | (v === 0 ? P.Z : 0);
    return v;
  }

  private setNZ16(v: number): number {
    this.p =
      (this.p & ~(P.N | P.Z)) | ((v >> 8) & 0x80) | (v === 0 ? P.Z : 0);
    return v;
  }

  /** Enforce the architectural invariants after P or E changes.
   *  P や E が変わったあとに、必ず成り立つべき条件を整える。 */
  private applyWidthConstraints(): void {
    if (this.e) {
      this.p |= P.M | P.X;
      this.s = 0x0100 | (this.s & 0xff);
    }
    // Narrow index registers really lose their high bytes. The accumulator
    // keeps its own; it is just hidden.
    // インデックスレジスタを 8 ビットにすると、上位バイトは本当に失われる。
    // アキュムレータの上位バイトは残っていて、見えなくなるだけ。
    if ((this.p & P.X) !== 0) {
      this.x &= 0xff;
      this.y &= 0xff;
    }
  }

  // ==========================================================================
  // Bus access helpers: every call is one CPU cycle
  // バスアクセスの補助関数（呼び出し 1 回 = 1 CPU サイクル）
  // ==========================================================================

  /** Next instruction byte. The program counter wraps within its bank.
   *  次の命令バイト。プログラムカウンタはバンクの中で折り返す。 */
  private fetch(): number {
    const v = this.bus.read((this.pbr << 16) | this.pc);
    this.pc = (this.pc + 1) & 0xffff;
    return v;
  }

  private fetch16(): number {
    const lo = this.fetch();
    return lo | (this.fetch() << 8);
  }

  /** Data read confined to bank 0 with 16-bit wrap (direct page,
   *  stack-relative data, indirect pointers, vectors).
   *  バンク 0 の中だけの 16 ビット折り返しのデータ読み込み（ダイレクトページ、
   *  スタック相対のデータ、間接ポインタ、ベクタ）。 */
  private readBank0_16(addr: number): number {
    const lo = this.bus.read(addr & 0xffff);
    return lo | (this.bus.read((addr + 1) & 0xffff) << 8);
  }

  // ---- stack / スタック -----------------------------------------------------

  private push8(v: number): void {
    this.bus.write(this.s, v & 0xff);
    this.s = this.e ? 0x0100 | ((this.s - 1) & 0xff) : (this.s - 1) & 0xffff;
  }

  private pull8(): number {
    this.s = this.e ? 0x0100 | ((this.s + 1) & 0xff) : (this.s + 1) & 0xffff;
    return this.bus.read(this.s);
  }

  private push16(v: number): void {
    this.push8(v >> 8);
    this.push8(v & 0xff);
  }

  private pull16(): number {
    const lo = this.pull8();
    return lo | (this.pull8() << 8);
  }

  /**
   * The stack instructions that are new on the 65816
   * (PEA/PEI/PER/PHD/PLD/JSL/RTL and JSR (abs,X)) ignore the page-1 limit of
   * emulation mode while they execute. S moves linearly through bank 0 (after a
   * push at S=$0100, the next one writes to $00FF), and its high byte goes back
   * to $01 only when the instruction finishes. The instructions from the 6502
   * wrap within the page. The boundary cases in SingleStepTests cover this
   * difference.
   *
   * 65816 で新しく加わったスタック命令（PEA/PEI/PER/PHD/PLD/JSL/RTL と
   * JSR (abs,X)）は、実行中、エミュレーションモードの「スタックはページ 1 の中」
   * という制限を無視する。S はバンク 0 の中をページで折り返さずに動き（S=$0100 で
   * 積んだ次は $00FF に書く）、命令が終わったときに初めて上位バイトが $01 に戻る。
   * 6502 からある命令はページ内で折り返す。SingleStepTests の境界のケースは、この
   * 違いを調べている。
   */
  private push8Linear(v: number): void {
    this.bus.write(this.s, v & 0xff);
    this.s = (this.s - 1) & 0xffff;
  }

  private pull8Linear(): number {
    this.s = (this.s + 1) & 0xffff;
    return this.bus.read(this.s);
  }

  private push16Linear(v: number): void {
    this.push8Linear(v >> 8);
    this.push8Linear(v & 0xff);
  }

  private pull16Linear(): number {
    const lo = this.pull8Linear();
    return lo | (this.pull8Linear() << 8);
  }

  /** End-of-instruction stack repin for the linear ops.
   *  スタックが折り返さない命令の終わりに、スタックポインタをページ 1 に戻す。 */
  private repinStack(): void {
    if (this.e) this.s = 0x0100 | (this.s & 0xff);
  }

  // ==========================================================================
  // Addressing modes: each returns a 24-bit effective address and spends the
  // bus cycles it costs. The `wrap` parameter tells data accessors how a 16-bit
  // value's second byte wraps at this address.
  // アドレッシングモード。それぞれ 24 ビットの実効アドレスを返し、かかる
  // バスサイクルを消費する。`wrap` という引数は、このアドレスで 16 ビットの値の
  // 2 バイト目がどう折り返すかを、データを読み書きする側に伝える。
  // ==========================================================================

  /** Extra cycle all direct-page modes pay when DL != 0.
   *  DL が 0 でないとき、すべてのダイレクトページモードで 1 サイクル余分に
   *  かかる。 */
  private dpExtra(): void {
    if ((this.d & 0xff) !== 0) this.bus.idle();
  }

  /** d: direct page (bank 0, 16-bit wrap).
   *  d: ダイレクトページ（バンク 0、16 ビットで折り返す）。 */
  private amDirect(): number {
    const off = this.fetch();
    this.dpExtra();
    return (this.d + off) & 0xffff;
  }

  /** d,x / d,y. In emulation mode with DL==0 the index add wraps within
   *  the page (the 6502 zero-page behavior games depend on).
   *  d,x / d,y。エミュレーションモードで DL==0 なら、インデックスの加算はページ
   *  内で折り返す（ゲームが頼りにしている、6502 のゼロページの動作）。 */
  private amDirectIndexed(reg: number): number {
    const off = this.fetch();
    this.dpExtra();
    this.bus.idle(); // index add / インデックスの加算
    if (this.e && (this.d & 0xff) === 0) {
      return (this.d & 0xff00) | ((off + reg) & 0xff);
    }
    return (this.d + off + reg) & 0xffff;
  }

  /**
   * Direct-page pointer fetch, with plain 16-bit arithmetic in bank 0: a pointer
   * at $xxFF has its high byte at $xx+1:00. For PEI that also holds in emulation
   * mode ("d4 e 232" in SingleStepTests). (d,x) differs there, see
   * amIndexedIndirect.
   *
   * ダイレクトページのポインタの読み込み。バンク 0 の中の普通の 16 ビット計算で、
   * $xxFF にあるポインタの上位バイトは $xx+1:00 にある。PEI では、エミュレー
   * ションモードでもそうなる（SingleStepTests の "d4 e 232"）。(d,x) だけは
   * そこで動作が違う（amIndexedIndirect を参照）。
   */
  private dpPointer16(base: number): number {
    return this.readBank0_16(base);
  }

  /** (d): pointer in the direct page, data through DBR.
   *  (d): ポインタはダイレクトページにあり、データは DBR のバンクにある。 */
  private amIndirect(): number {
    const off = this.fetch();
    this.dpExtra();
    const ptr = this.dpPointer16((this.d + off) & 0xffff);
    return ((this.dbr << 16) + ptr) & 0xffffff;
  }

  /** (d,x). In emulation mode with DL==0, all of it stays within the page, as on
   *  the 6502: the index addition, and the pointer's high byte, which for a
   *  pointer at $xxFF is at $xx00 ("e1 e 8669" in SingleStepTests).
   *  (d,x)。エミュレーションモードで DL==0 なら、6502 と同じく、すべてがページ内に
   *  収まる。インデックスの加算も、ポインタの上位バイトもそうで、$xxFF にある
   *  ポインタの上位バイトは $xx00 にある（SingleStepTests の "e1 e 8669"）。 */
  private amIndexedIndirect(): number {
    const off = this.fetch();
    this.dpExtra();
    this.bus.idle(); // index add / インデックスの加算
    let ptr: number;
    if (this.e && (this.d & 0xff) === 0) {
      const at = off + this.x;
      ptr = this.bus.read(this.d | (at & 0xff));
      ptr |= this.bus.read(this.d | ((at + 1) & 0xff)) << 8;
    } else {
      ptr = this.dpPointer16((this.d + off + this.x) & 0xffff);
    }
    return ((this.dbr << 16) + ptr) & 0xffffff;
  }

  /** (d),y: reads pay a cycle for a page crossing or 16-bit index registers,
   *  writes always pay it.
   *  (d),y: 読み込みでは、ページをまたぐか、インデックスが 16 ビットのときに 1
   *  サイクル余分にかかる。書き込みでは常にかかる。 */
  private amIndirectY(write: boolean): number {
    const off = this.fetch();
    this.dpExtra();
    const ptr = this.dpPointer16((this.d + off) & 0xffff);
    const base = ((this.dbr << 16) + ptr) & 0xffffff;
    const ea = (base + this.y) & 0xffffff;
    if (write || !this.x8() || (base & 0xff00) !== (ea & 0xff00)) {
      this.bus.idle();
    }
    return ea;
  }

  /** [d]: 24-bit pointer in the direct page (without the E-mode wrap quirk).
   *  [d]: ダイレクトページにある 24 ビットのポインタ（E モードの折り返しの癖は
   *  ない）。 */
  private amIndirectLong(): number {
    const off = this.fetch();
    this.dpExtra();
    const base = (this.d + off) & 0xffff;
    const lo = this.bus.read(base);
    const mid = this.bus.read((base + 1) & 0xffff);
    const hi = this.bus.read((base + 2) & 0xffff);
    return lo | (mid << 8) | (hi << 16);
  }

  /** [d],y */
  private amIndirectLongY(): number {
    return (this.amIndirectLong() + this.y) & 0xffffff;
  }

  /** a: absolute through DBR. / a: DBR を使う絶対アドレス。 */
  private amAbsolute(): number {
    return ((this.dbr << 16) | this.fetch16()) & 0xffffff;
  }

  /** a,x / a,y */
  private amAbsoluteIndexed(reg: number, write: boolean): number {
    const base = ((this.dbr << 16) | this.fetch16()) & 0xffffff;
    const ea = (base + reg) & 0xffffff;
    if (write || !this.x8() || (base & 0xff00) !== (ea & 0xff00)) {
      this.bus.idle();
    }
    return ea;
  }

  /** al: absolute long. / al: ロングの絶対アドレス。 */
  private amLong(): number {
    const lo = this.fetch16();
    return ((this.fetch() << 16) | lo) & 0xffffff;
  }

  /** al,x */
  private amLongX(): number {
    return (this.amLong() + this.x) & 0xffffff;
  }

  /** d,s: stack relative (bank 0). / d,s: スタック相対（バンク 0）。 */
  private amStackRel(): number {
    const off = this.fetch();
    this.bus.idle();
    return (this.s + off) & 0xffff;
  }

  /** (d,s),y */
  private amStackRelY(): number {
    const off = this.fetch();
    this.bus.idle();
    const ptr = this.readBank0_16((this.s + off) & 0xffff);
    this.bus.idle();
    return (((this.dbr << 16) + ptr) + this.y) & 0xffffff;
  }

  // ==========================================================================
  // Generic memory operations in the current width
  // 現在の幅での一般的なメモリ操作
  // ==========================================================================

  /** Wrap style for a 16-bit access's second byte.
   *  16 ビットのアクセスで、2 バイト目がどう折り返すか。 */
  private static linear(addr: number): number {
    return (addr + 1) & 0xffffff;
  }
  private static bank0(addr: number): number {
    return (addr & 0xff0000) | ((addr + 1) & 0xffff);
  }

  /** Read in M width. `wrap` chooses the +1 rule (bank-crossing for DBR
   *  data, bank 0 wrap for direct/stack addresses).
   *  M の幅で読む。`wrap` は次のアドレスの決め方を選ぶ（DBR のデータならバンク
   *  をまたぎ、ダイレクトページとスタックならバンク 0 の中で折り返す）。 */
  private readM(addr: number, wrap: (a: number) => number): number {
    const lo = this.bus.read(addr);
    if (this.m8()) return lo;
    return lo | (this.bus.read(wrap(addr)) << 8);
  }

  private writeM(addr: number, v: number, wrap: (a: number) => number): void {
    this.bus.write(addr, v & 0xff);
    if (!this.m8()) this.bus.write(wrap(addr), (v >> 8) & 0xff);
  }

  private readX(addr: number, wrap: (a: number) => number): number {
    const lo = this.bus.read(addr);
    if (this.x8()) return lo;
    return lo | (this.bus.read(wrap(addr)) << 8);
  }

  private writeX(addr: number, v: number, wrap: (a: number) => number): void {
    this.bus.write(addr, v & 0xff);
    if (!this.x8()) this.bus.write(wrap(addr), (v >> 8) & 0xff);
  }

  // ==========================================================================
  // ALU in both widths
  // 両方の幅での ALU
  // ==========================================================================

  /** Store into A in the current width. / 現在の幅で A に入れる。 */
  private setA_M(v: number): void {
    if (this.m8()) this.a = (this.a & 0xff00) | (v & 0xff);
    else this.a = v & 0xffff;
  }

  private getA_M(): number {
    return this.m8() ? this.a & 0xff : this.a;
  }

  private nzM(v: number): number {
    return this.m8() ? this.setNZ8(v & 0xff) : this.setNZ16(v & 0xffff);
  }

  private nzX(v: number): number {
    return this.x8() ? this.setNZ8(v & 0xff) : this.setNZ16(v & 0xffff);
  }

  /**
   * ADC, with a decimal mode that works: each digit is corrected, and V is
   * computed from the sum before the last correction, as measured on the
   * 65C816.
   *
   * ADC。10 進モードも使える。1 桁ごとに補正し、V は最後の補正をする前の合計
   * から求める。これは 65C816 で測定された動作である。
   */
  private adc(data: number): void {
    const d = (this.p & P.D) !== 0;
    const c = this.p & P.C;
    if (this.m8()) {
      const a = this.a & 0xff;
      let r: number;
      if (!d) {
        r = a + data + c;
      } else {
        r = (a & 0x0f) + (data & 0x0f) + c;
        // BCD: each half byte holds a digit 0-9, so a digit past 9 needs 6
        // more to skip the codes A-F and carry into the next.
        // BCD では 4 ビットごとに 0〜9 の 1 桁が入る。桁が 9 を超えたら、使わ
        // ない A〜F を飛ばして次の桁に繰り上げるため、さらに 6 を足す。
        if (r > 0x09) r += 0x06;
        const ch = r > 0x0f ? 1 : 0;
        r = (a & 0xf0) + (data & 0xf0) + (ch << 4) + (r & 0x0f);
      }
      this.p = (this.p & ~P.V) | (((~(a ^ data) & (a ^ r)) >> 1) & P.V);
      if (d && r > 0x9f) r += 0x60;
      this.p = (this.p & ~P.C) | (r > 0xff ? P.C : 0);
      this.setA_M(this.setNZ8(r & 0xff));
    } else {
      const a = this.a;
      let r: number;
      if (!d) {
        r = a + data + c;
      } else {
        r = (a & 0x000f) + (data & 0x000f) + c;
        if (r > 0x0009) r += 0x0006;
        let cn = r > 0x000f ? 1 : 0;
        r = (a & 0x00f0) + (data & 0x00f0) + (cn << 4) + (r & 0x000f);
        if (r > 0x009f) r += 0x0060;
        cn = r > 0x00ff ? 1 : 0;
        r = (a & 0x0f00) + (data & 0x0f00) + (cn << 8) + (r & 0x00ff);
        if (r > 0x09ff) r += 0x0600;
        cn = r > 0x0fff ? 1 : 0;
        r = (a & 0xf000) + (data & 0xf000) + (cn << 12) + (r & 0x0fff);
      }
      this.p =
        (this.p & ~P.V) | (((~(a ^ data) & (a ^ r)) >> 9) & P.V);
      if (d && r > 0x9fff) r += 0x6000;
      this.p = (this.p & ~P.C) | (r > 0xffff ? P.C : 0);
      this.setA_M(this.setNZ16(r & 0xffff));
    }
  }

  /** SBC = ADC of the complement, with per-nibble borrow correction.
   *  SBC は補数の ADC。桁ごとに借りを補正する。 */
  private sbc(dataIn: number): void {
    const d = (this.p & P.D) !== 0;
    const c = this.p & P.C;
    if (this.m8()) {
      const a = this.a & 0xff;
      const data = ~dataIn & 0xff;
      let r: number;
      if (!d) {
        r = a + data + c;
      } else {
        r = (a & 0x0f) + (data & 0x0f) + c;
        if (r <= 0x0f) r -= 0x06;
        const ch = r > 0x0f ? 1 : 0;
        r = (a & 0xf0) + (data & 0xf0) + (ch << 4) + (r & 0x0f);
      }
      this.p = (this.p & ~P.V) | (((~(a ^ data) & (a ^ r)) >> 1) & P.V);
      if (d && r <= 0xff) r -= 0x60;
      this.p = (this.p & ~P.C) | (r > 0xff ? P.C : 0);
      this.setA_M(this.setNZ8(r & 0xff));
    } else {
      const a = this.a;
      const data = ~dataIn & 0xffff;
      let r: number;
      if (!d) {
        r = a + data + c;
      } else {
        r = (a & 0x000f) + (data & 0x000f) + c;
        if (r <= 0x000f) r -= 0x0006;
        let cn = r > 0x000f ? 1 : 0;
        r = (a & 0x00f0) + (data & 0x00f0) + (cn << 4) + (r & 0x000f);
        if (r <= 0x00ff) r -= 0x0060;
        cn = r > 0x00ff ? 1 : 0;
        r = (a & 0x0f00) + (data & 0x0f00) + (cn << 8) + (r & 0x00ff);
        if (r <= 0x0fff) r -= 0x0600;
        cn = r > 0x0fff ? 1 : 0;
        r = (a & 0xf000) + (data & 0xf000) + (cn << 12) + (r & 0x0fff);
      }
      this.p = (this.p & ~P.V) | (((~(a ^ data) & (a ^ r)) >> 9) & P.V);
      if (d && r <= 0xffff) r -= 0x6000;
      this.p = (this.p & ~P.C) | (r > 0xffff ? P.C : 0);
      this.setA_M(this.setNZ16(r & 0xffff));
    }
  }

  /** A subtraction that only sets flags. Carry set means reg >= data.
   *  フラグだけを変える減算。キャリーが立っていれば reg >= data を表す。 */
  private compare(reg: number, data: number, eight: boolean): void {
    const mask = eight ? 0xff : 0xffff;
    const r = (reg & mask) - (data & mask);
    this.p = (this.p & ~P.C) | (r >= 0 ? P.C : 0);
    if (eight) this.setNZ8(r & 0xff);
    else this.setNZ16(r & 0xffff);
  }

  // Shifts/rotates in M width, used by both accumulator and memory forms.
  // M の幅でのシフトとローテート。アキュムレータ形式とメモリ形式の両方で使う。
  private aslV(v: number): number {
    const top = this.m8() ? 0x80 : 0x8000;
    this.p = (this.p & ~P.C) | (v & top ? P.C : 0);
    return this.nzM(v << 1);
  }

  private lsrV(v: number): number {
    this.p = (this.p & ~P.C) | (v & 1 ? P.C : 0);
    return this.nzM(v >> 1);
  }

  private rolV(v: number): number {
    const c = this.p & P.C;
    const top = this.m8() ? 0x80 : 0x8000;
    this.p = (this.p & ~P.C) | (v & top ? P.C : 0);
    return this.nzM((v << 1) | c);
  }

  private rorV(v: number): number {
    const c = this.p & P.C ? (this.m8() ? 0x80 : 0x8000) : 0;
    this.p = (this.p & ~P.C) | (v & 1 ? P.C : 0);
    return this.nzM((v >> 1) | c);
  }

  /** Read-modify-write: read, internal cycle, then write back, high byte first
   *  (the CMOS 65C816 doesn't have the double write of the NMOS 6502).
   *  リードモディファイライト: 読み、内部サイクル、それから上位バイトを先に書き
   *  戻す（CMOS の 65C816 には、NMOS の 6502 にある二重の書き込みがない）。 */
  private rmw(
    addr: number,
    wrap: (a: number) => number,
    fn: (v: number) => number,
  ): void {
    const v = this.readM(addr, wrap);
    this.bus.idle();
    const r = fn(v);
    if (this.m8()) {
      this.bus.write(addr, r & 0xff);
    } else {
      this.bus.write(wrap(addr), (r >> 8) & 0xff);
      this.bus.write(addr, r & 0xff);
    }
  }

  /**
   * BIT: Z says whether A and memory share any set bit; N and V copy the top
   * two bits of memory, so a flag there can be tested without loading it.
   *
   * BIT: Z は A とメモリに共通で立っているビットがあるかを示し、N と V はメモリ
   * の上位 2 ビットをそのまま受け取る。これでメモリにあるフラグを、読み込まずに
   * 調べられる。
   */
  private bitOp(v: number): void {
    const a = this.getA_M();
    if (this.m8()) {
      this.p =
        (this.p & ~(P.N | P.V | P.Z)) |
        (v & 0xc0) |
        ((a & v & 0xff) === 0 ? P.Z : 0);
    } else {
      this.p =
        (this.p & ~(P.N | P.V | P.Z)) |
        ((v >> 8) & 0xc0) |
        ((a & v & 0xffff) === 0 ? P.Z : 0);
    }
  }

  /** Conditional jumps within -128..127 bytes. / 条件分岐。-128〜127 バイトの範囲。 */
  private branch(taken: boolean): void {
    const off = this.fetch();
    if (!taken) return;
    this.bus.idle();
    const target = (this.pc + ((off << 24) >> 24)) & 0xffff;
    // Crossing a page costs a cycle only in emulation mode.
    // ページをまたぐと 1 サイクルかかるのは、エミュレーションモードのときだけ。
    if (this.e && (target & 0xff00) !== (this.pc & 0xff00)) this.bus.idle();
    this.pc = target;
  }

  // ==========================================================================
  // Interrupts (the sequences are here; the S-bus drives the lines)
  // 割り込み（受け付けの手順はここにある。線を動かすのは S-bus）
  // ==========================================================================

  /** Shared BRK/COP/IRQ/NMI entry. / BRK/COP/IRQ/NMI に共通の入り口。 */
  private interrupt(vector: number, software: boolean, brkBit: boolean): void {
    if (!software) {
      this.bus.read((this.pbr << 16) | this.pc); // dummy opcode fetch / オペコードのダミーリード
      this.bus.idle();
    }
    // Native mode has a whole address to come back to, so it saves the bank
    // as well.
    // ネイティブモードでは戻り先のアドレスがバンクまで含むので、バンクも保存
    // する。
    if (!this.e) this.push8(this.pbr);
    this.push16(this.pc);
    let flags = this.p;
    if (this.e) {
      // Bit 5 reads 1; bit 4 is B: set for BRK/COP, clear for hardware.
      // ビット 5 は 1 と読める。ビット 4 は B で、BRK/COP なら立ち、
      // ハードウェアの割り込みならクリア。
      flags = (flags & ~0x30) | 0x20 | (brkBit ? 0x10 : 0);
    }
    this.push8(flags);
    this.p = (this.p | P.I) & ~P.D; // the 65C816 clears D on interrupts / 65C816 は割り込みで D をクリアする
    this.pbr = 0;
    this.pc = this.readBank0_16(vector);
  }

  /** Hardware interrupt service (called between instructions by
   *  Snes.runFrame()).
   *  ハードウェア割り込みの受け付け（Snes.runFrame()が命令と命令の間に呼ぶ）。 */
  serviceInterrupts(): boolean {
    if (this.stopped) return false;
    if (this.nmiPending) {
      // NMI is an edge: each v-blank triggers it once, and it can't be
      // disabled in the CPU. IRQ is a level: it stays active until the game
      // acknowledges the timer.
      // NMI はエッジで動作する。VBlank ごとに 1 回だけ発生し、CPU 側では禁止
      // できない。IRQ はレベルで動作し、ゲームがタイマーを確認するまでアサート
      // されたままになる。
      this.nmiPending = false;
      this.waiting = false;
      this.interrupt(this.e ? 0xfffa : 0xffea, false, false);
      return true;
    }
    if (this.irqLine && (this.waiting || (this.p & P.I) === 0)) {
      this.waiting = false;
      if ((this.p & P.I) === 0) {
        this.interrupt(this.e ? 0xfffe : 0xffee, false, false);
      }
      return true;
    }
    return false;
  }

  /** RESET: enters emulation mode with the documented register state.
   *  RESET: 資料にあるとおりのレジスタの値で、エミュレーションモードに入る。 */
  reset(): void {
    this.e = true;
    this.p = P.M | P.X | P.I;
    this.d = 0;
    this.dbr = 0;
    this.pbr = 0;
    this.s = 0x01ff;
    this.x &= 0xff;
    this.y &= 0xff;
    this.stopped = false;
    this.waiting = false;
    this.pc = this.readBank0_16(0xfffc);
  }

  // ==========================================================================
  // The dispatch
  // 命令の振り分け
  // ==========================================================================

  /** Execute one instruction. / 1 命令を実行する。 */
  step(): void {
    // In emulation mode the high byte of S always reads $01 and M/X always read
    // 1, no matter how the state was set, so this is enforced at every step and
    // not only when E changes. The SingleStepTests vectors check it.
    // エミュレーションモードでは、状態がどう設定されていても、S の上位バイトは
    // 常に $01、M と X は常に 1 と読める。そこで、E が変わったときだけでなく、
    // 毎ステップこれを強制する。SingleStepTests のテストベクタもこの点を調べて
    // いる。
    this.applyWidthConstraints();
    if (this.stopped) {
      this.bus.idle();
      return;
    }
    if (this.waiting) {
      // WAI waits until an interrupt line is asserted. This works even with I
      // set; the program then continues with the next instruction.
      // WAI は割り込み線がアサートされるまで待つ。I が立っていても解除され、
      // そのときは次の命令から続く。
      this.bus.idle();
      return;
    }
    const op = this.fetch();
    this.execute(op);
  }

  /**
   * All 256 opcodes. A line reads from the inside out: compute the address,
   * read there, operate. The last argument says what follows the last
   * address: `L` runs on into the next bank, `B0` wraps around within bank 0.
   *
   * 256 個すべてのオペコード。各行は内側から外側へ読む。アドレスを求め、そこを
   * 読み、演算する。最後の引数は、最後のアドレスの次がどこになるかを示す。`L`
   * は次のバンクへ続き、`B0` はバンク 0 の中で折り返す。
   */
  private execute(op: number): void {
    const L = W65816.linear;
    const B0 = W65816.bank0;
    switch (op) {
      // ---- ORA -------------------------------------------------------------
      case 0x01: this.ora(this.readM(this.amIndexedIndirect(), L)); break;
      case 0x03: this.ora(this.readM(this.amStackRel(), B0)); break;
      case 0x05: this.ora(this.readM(this.amDirect(), B0)); break;
      case 0x07: this.ora(this.readM(this.amIndirectLong(), L)); break;
      case 0x09: this.ora(this.immM()); break;
      case 0x0d: this.ora(this.readM(this.amAbsolute(), L)); break;
      case 0x0f: this.ora(this.readM(this.amLong(), L)); break;
      case 0x11: this.ora(this.readM(this.amIndirectY(false), L)); break;
      case 0x12: this.ora(this.readM(this.amIndirect(), L)); break;
      case 0x13: this.ora(this.readM(this.amStackRelY(), L)); break;
      case 0x15: this.ora(this.readM(this.amDirectIndexed(this.x), B0)); break;
      case 0x17: this.ora(this.readM(this.amIndirectLongY(), L)); break;
      case 0x19: this.ora(this.readM(this.amAbsoluteIndexed(this.y, false), L)); break;
      case 0x1d: this.ora(this.readM(this.amAbsoluteIndexed(this.x, false), L)); break;
      case 0x1f: this.ora(this.readM(this.amLongX(), L)); break;

      // ---- AND -------------------------------------------------------------
      case 0x21: this.and(this.readM(this.amIndexedIndirect(), L)); break;
      case 0x23: this.and(this.readM(this.amStackRel(), B0)); break;
      case 0x25: this.and(this.readM(this.amDirect(), B0)); break;
      case 0x27: this.and(this.readM(this.amIndirectLong(), L)); break;
      case 0x29: this.and(this.immM()); break;
      case 0x2d: this.and(this.readM(this.amAbsolute(), L)); break;
      case 0x2f: this.and(this.readM(this.amLong(), L)); break;
      case 0x31: this.and(this.readM(this.amIndirectY(false), L)); break;
      case 0x32: this.and(this.readM(this.amIndirect(), L)); break;
      case 0x33: this.and(this.readM(this.amStackRelY(), L)); break;
      case 0x35: this.and(this.readM(this.amDirectIndexed(this.x), B0)); break;
      case 0x37: this.and(this.readM(this.amIndirectLongY(), L)); break;
      case 0x39: this.and(this.readM(this.amAbsoluteIndexed(this.y, false), L)); break;
      case 0x3d: this.and(this.readM(this.amAbsoluteIndexed(this.x, false), L)); break;
      case 0x3f: this.and(this.readM(this.amLongX(), L)); break;

      // ---- EOR -------------------------------------------------------------
      case 0x41: this.eor(this.readM(this.amIndexedIndirect(), L)); break;
      case 0x43: this.eor(this.readM(this.amStackRel(), B0)); break;
      case 0x45: this.eor(this.readM(this.amDirect(), B0)); break;
      case 0x47: this.eor(this.readM(this.amIndirectLong(), L)); break;
      case 0x49: this.eor(this.immM()); break;
      case 0x4d: this.eor(this.readM(this.amAbsolute(), L)); break;
      case 0x4f: this.eor(this.readM(this.amLong(), L)); break;
      case 0x51: this.eor(this.readM(this.amIndirectY(false), L)); break;
      case 0x52: this.eor(this.readM(this.amIndirect(), L)); break;
      case 0x53: this.eor(this.readM(this.amStackRelY(), L)); break;
      case 0x55: this.eor(this.readM(this.amDirectIndexed(this.x), B0)); break;
      case 0x57: this.eor(this.readM(this.amIndirectLongY(), L)); break;
      case 0x59: this.eor(this.readM(this.amAbsoluteIndexed(this.y, false), L)); break;
      case 0x5d: this.eor(this.readM(this.amAbsoluteIndexed(this.x, false), L)); break;
      case 0x5f: this.eor(this.readM(this.amLongX(), L)); break;

      // ---- ADC -------------------------------------------------------------
      case 0x61: this.adc(this.readM(this.amIndexedIndirect(), L)); break;
      case 0x63: this.adc(this.readM(this.amStackRel(), B0)); break;
      case 0x65: this.adc(this.readM(this.amDirect(), B0)); break;
      case 0x67: this.adc(this.readM(this.amIndirectLong(), L)); break;
      case 0x69: this.adc(this.immM()); break;
      case 0x6d: this.adc(this.readM(this.amAbsolute(), L)); break;
      case 0x6f: this.adc(this.readM(this.amLong(), L)); break;
      case 0x71: this.adc(this.readM(this.amIndirectY(false), L)); break;
      case 0x72: this.adc(this.readM(this.amIndirect(), L)); break;
      case 0x73: this.adc(this.readM(this.amStackRelY(), L)); break;
      case 0x75: this.adc(this.readM(this.amDirectIndexed(this.x), B0)); break;
      case 0x77: this.adc(this.readM(this.amIndirectLongY(), L)); break;
      case 0x79: this.adc(this.readM(this.amAbsoluteIndexed(this.y, false), L)); break;
      case 0x7d: this.adc(this.readM(this.amAbsoluteIndexed(this.x, false), L)); break;
      case 0x7f: this.adc(this.readM(this.amLongX(), L)); break;

      // ---- SBC -------------------------------------------------------------
      case 0xe1: this.sbc(this.readM(this.amIndexedIndirect(), L)); break;
      case 0xe3: this.sbc(this.readM(this.amStackRel(), B0)); break;
      case 0xe5: this.sbc(this.readM(this.amDirect(), B0)); break;
      case 0xe7: this.sbc(this.readM(this.amIndirectLong(), L)); break;
      case 0xe9: this.sbc(this.immM()); break;
      case 0xed: this.sbc(this.readM(this.amAbsolute(), L)); break;
      case 0xef: this.sbc(this.readM(this.amLong(), L)); break;
      case 0xf1: this.sbc(this.readM(this.amIndirectY(false), L)); break;
      case 0xf2: this.sbc(this.readM(this.amIndirect(), L)); break;
      case 0xf3: this.sbc(this.readM(this.amStackRelY(), L)); break;
      case 0xf5: this.sbc(this.readM(this.amDirectIndexed(this.x), B0)); break;
      case 0xf7: this.sbc(this.readM(this.amIndirectLongY(), L)); break;
      case 0xf9: this.sbc(this.readM(this.amAbsoluteIndexed(this.y, false), L)); break;
      case 0xfd: this.sbc(this.readM(this.amAbsoluteIndexed(this.x, false), L)); break;
      case 0xff: this.sbc(this.readM(this.amLongX(), L)); break;

      // ---- CMP -------------------------------------------------------------
      case 0xc1: this.compare(this.a, this.readM(this.amIndexedIndirect(), L), this.m8()); break;
      case 0xc3: this.compare(this.a, this.readM(this.amStackRel(), B0), this.m8()); break;
      case 0xc5: this.compare(this.a, this.readM(this.amDirect(), B0), this.m8()); break;
      case 0xc7: this.compare(this.a, this.readM(this.amIndirectLong(), L), this.m8()); break;
      case 0xc9: this.compare(this.a, this.immM(), this.m8()); break;
      case 0xcd: this.compare(this.a, this.readM(this.amAbsolute(), L), this.m8()); break;
      case 0xcf: this.compare(this.a, this.readM(this.amLong(), L), this.m8()); break;
      case 0xd1: this.compare(this.a, this.readM(this.amIndirectY(false), L), this.m8()); break;
      case 0xd2: this.compare(this.a, this.readM(this.amIndirect(), L), this.m8()); break;
      case 0xd3: this.compare(this.a, this.readM(this.amStackRelY(), L), this.m8()); break;
      case 0xd5: this.compare(this.a, this.readM(this.amDirectIndexed(this.x), B0), this.m8()); break;
      case 0xd7: this.compare(this.a, this.readM(this.amIndirectLongY(), L), this.m8()); break;
      case 0xd9: this.compare(this.a, this.readM(this.amAbsoluteIndexed(this.y, false), L), this.m8()); break;
      case 0xdd: this.compare(this.a, this.readM(this.amAbsoluteIndexed(this.x, false), L), this.m8()); break;
      case 0xdf: this.compare(this.a, this.readM(this.amLongX(), L), this.m8()); break;

      case 0xe0: this.compare(this.x, this.immX(), this.x8()); break; // CPX
      case 0xe4: this.compare(this.x, this.readX(this.amDirect(), B0), this.x8()); break;
      case 0xec: this.compare(this.x, this.readX(this.amAbsolute(), L), this.x8()); break;
      case 0xc0: this.compare(this.y, this.immX(), this.x8()); break; // CPY
      case 0xc4: this.compare(this.y, this.readX(this.amDirect(), B0), this.x8()); break;
      case 0xcc: this.compare(this.y, this.readX(this.amAbsolute(), L), this.x8()); break;

      // ---- BIT / TSB / TRB ---------------------------------------------------
      case 0x24: this.bitOp(this.readM(this.amDirect(), B0)); break;
      case 0x2c: this.bitOp(this.readM(this.amAbsolute(), L)); break;
      case 0x34: this.bitOp(this.readM(this.amDirectIndexed(this.x), B0)); break;
      case 0x3c: this.bitOp(this.readM(this.amAbsoluteIndexed(this.x, false), L)); break;
      case 0x89: {
        // BIT #imm only touches Z.
        // BIT #imm は Z だけを変える。
        const v = this.immM();
        const z = (this.getA_M() & v) === 0;
        this.p = (this.p & ~P.Z) | (z ? P.Z : 0);
        break;
      }
      case 0x04: this.rmw(this.amDirect(), B0, (v) => this.tsb(v)); break;
      case 0x0c: this.rmw(this.amAbsolute(), L, (v) => this.tsb(v)); break;
      case 0x14: this.rmw(this.amDirect(), B0, (v) => this.trb(v)); break;
      case 0x1c: this.rmw(this.amAbsolute(), L, (v) => this.trb(v)); break;

      // ---- loads / ロード ------------------------------------------------------
      case 0xa1: this.lda(this.readM(this.amIndexedIndirect(), L)); break;
      case 0xa3: this.lda(this.readM(this.amStackRel(), B0)); break;
      case 0xa5: this.lda(this.readM(this.amDirect(), B0)); break;
      case 0xa7: this.lda(this.readM(this.amIndirectLong(), L)); break;
      case 0xa9: this.lda(this.immM()); break;
      case 0xad: this.lda(this.readM(this.amAbsolute(), L)); break;
      case 0xaf: this.lda(this.readM(this.amLong(), L)); break;
      case 0xb1: this.lda(this.readM(this.amIndirectY(false), L)); break;
      case 0xb2: this.lda(this.readM(this.amIndirect(), L)); break;
      case 0xb3: this.lda(this.readM(this.amStackRelY(), L)); break;
      case 0xb5: this.lda(this.readM(this.amDirectIndexed(this.x), B0)); break;
      case 0xb7: this.lda(this.readM(this.amIndirectLongY(), L)); break;
      case 0xb9: this.lda(this.readM(this.amAbsoluteIndexed(this.y, false), L)); break;
      case 0xbd: this.lda(this.readM(this.amAbsoluteIndexed(this.x, false), L)); break;
      case 0xbf: this.lda(this.readM(this.amLongX(), L)); break;

      case 0xa2: this.x = this.nzX(this.immX()); break; // LDX
      case 0xa6: this.x = this.nzX(this.readX(this.amDirect(), B0)); break;
      case 0xb6: this.x = this.nzX(this.readX(this.amDirectIndexed(this.y), B0)); break;
      case 0xae: this.x = this.nzX(this.readX(this.amAbsolute(), L)); break;
      case 0xbe: this.x = this.nzX(this.readX(this.amAbsoluteIndexed(this.y, false), L)); break;

      case 0xa0: this.y = this.nzX(this.immX()); break; // LDY
      case 0xa4: this.y = this.nzX(this.readX(this.amDirect(), B0)); break;
      case 0xb4: this.y = this.nzX(this.readX(this.amDirectIndexed(this.x), B0)); break;
      case 0xac: this.y = this.nzX(this.readX(this.amAbsolute(), L)); break;
      case 0xbc: this.y = this.nzX(this.readX(this.amAbsoluteIndexed(this.x, false), L)); break;

      // ---- stores / ストア -------------------------------------------------------
      case 0x81: this.writeM(this.amIndexedIndirect(), this.getA_M(), L); break;
      case 0x83: this.writeM(this.amStackRel(), this.getA_M(), B0); break;
      case 0x85: this.writeM(this.amDirect(), this.getA_M(), B0); break;
      case 0x87: this.writeM(this.amIndirectLong(), this.getA_M(), L); break;
      case 0x8d: this.writeM(this.amAbsolute(), this.getA_M(), L); break;
      case 0x8f: this.writeM(this.amLong(), this.getA_M(), L); break;
      case 0x91: this.writeM(this.amIndirectY(true), this.getA_M(), L); break;
      case 0x92: this.writeM(this.amIndirect(), this.getA_M(), L); break;
      case 0x93: this.writeM(this.amStackRelY(), this.getA_M(), L); break;
      case 0x95: this.writeM(this.amDirectIndexed(this.x), this.getA_M(), B0); break;
      case 0x97: this.writeM(this.amIndirectLongY(), this.getA_M(), L); break;
      case 0x99: this.writeM(this.amAbsoluteIndexed(this.y, true), this.getA_M(), L); break;
      case 0x9d: this.writeM(this.amAbsoluteIndexed(this.x, true), this.getA_M(), L); break;
      case 0x9f: this.writeM(this.amLongX(), this.getA_M(), L); break;

      case 0x86: this.writeX(this.amDirect(), this.x, B0); break; // STX
      case 0x96: this.writeX(this.amDirectIndexed(this.y), this.x, B0); break;
      case 0x8e: this.writeX(this.amAbsolute(), this.x, L); break;
      case 0x84: this.writeX(this.amDirect(), this.y, B0); break; // STY
      case 0x94: this.writeX(this.amDirectIndexed(this.x), this.y, B0); break;
      case 0x8c: this.writeX(this.amAbsolute(), this.y, L); break;

      case 0x64: this.writeM(this.amDirect(), 0, B0); break; // STZ
      case 0x74: this.writeM(this.amDirectIndexed(this.x), 0, B0); break;
      case 0x9c: this.writeM(this.amAbsolute(), 0, L); break;
      case 0x9e: this.writeM(this.amAbsoluteIndexed(this.x, true), 0, L); break;

      // ---- RMW shifts/inc/dec / RMW: シフトと増減 ----------------------------------
      case 0x06: this.rmw(this.amDirect(), B0, (v) => this.aslV(v)); break;
      case 0x0e: this.rmw(this.amAbsolute(), L, (v) => this.aslV(v)); break;
      case 0x16: this.rmw(this.amDirectIndexed(this.x), B0, (v) => this.aslV(v)); break;
      case 0x1e: this.rmw(this.amAbsoluteIndexed(this.x, true), L, (v) => this.aslV(v)); break;
      case 0x0a: this.bus.idle(); this.setA_M(this.aslV(this.getA_M())); break;

      case 0x46: this.rmw(this.amDirect(), B0, (v) => this.lsrV(v)); break;
      case 0x4e: this.rmw(this.amAbsolute(), L, (v) => this.lsrV(v)); break;
      case 0x56: this.rmw(this.amDirectIndexed(this.x), B0, (v) => this.lsrV(v)); break;
      case 0x5e: this.rmw(this.amAbsoluteIndexed(this.x, true), L, (v) => this.lsrV(v)); break;
      case 0x4a: this.bus.idle(); this.setA_M(this.lsrV(this.getA_M())); break;

      case 0x26: this.rmw(this.amDirect(), B0, (v) => this.rolV(v)); break;
      case 0x2e: this.rmw(this.amAbsolute(), L, (v) => this.rolV(v)); break;
      case 0x36: this.rmw(this.amDirectIndexed(this.x), B0, (v) => this.rolV(v)); break;
      case 0x3e: this.rmw(this.amAbsoluteIndexed(this.x, true), L, (v) => this.rolV(v)); break;
      case 0x2a: this.bus.idle(); this.setA_M(this.rolV(this.getA_M())); break;

      case 0x66: this.rmw(this.amDirect(), B0, (v) => this.rorV(v)); break;
      case 0x6e: this.rmw(this.amAbsolute(), L, (v) => this.rorV(v)); break;
      case 0x76: this.rmw(this.amDirectIndexed(this.x), B0, (v) => this.rorV(v)); break;
      case 0x7e: this.rmw(this.amAbsoluteIndexed(this.x, true), L, (v) => this.rorV(v)); break;
      case 0x6a: this.bus.idle(); this.setA_M(this.rorV(this.getA_M())); break;

      case 0xc6: this.rmw(this.amDirect(), B0, (v) => this.nzM(v - 1)); break;
      case 0xce: this.rmw(this.amAbsolute(), L, (v) => this.nzM(v - 1)); break;
      case 0xd6: this.rmw(this.amDirectIndexed(this.x), B0, (v) => this.nzM(v - 1)); break;
      case 0xde: this.rmw(this.amAbsoluteIndexed(this.x, true), L, (v) => this.nzM(v - 1)); break;
      case 0x3a: this.bus.idle(); this.setA_M(this.nzM(this.getA_M() - 1)); break;

      case 0xe6: this.rmw(this.amDirect(), B0, (v) => this.nzM(v + 1)); break;
      case 0xee: this.rmw(this.amAbsolute(), L, (v) => this.nzM(v + 1)); break;
      case 0xf6: this.rmw(this.amDirectIndexed(this.x), B0, (v) => this.nzM(v + 1)); break;
      case 0xfe: this.rmw(this.amAbsoluteIndexed(this.x, true), L, (v) => this.nzM(v + 1)); break;
      case 0x1a: this.bus.idle(); this.setA_M(this.nzM(this.getA_M() + 1)); break;

      case 0xe8: this.bus.idle(); this.x = this.nzX(this.x + 1); break; // INX
      case 0xc8: this.bus.idle(); this.y = this.nzX(this.y + 1); break; // INY
      case 0xca: this.bus.idle(); this.x = this.nzX(this.x - 1); break; // DEX
      case 0x88: this.bus.idle(); this.y = this.nzX(this.y - 1); break; // DEY

      // ---- flag ops / フラグの操作 ----------------------------------------------------
      case 0x18: this.bus.idle(); this.p &= ~P.C; break; // CLC
      case 0x38: this.bus.idle(); this.p |= P.C; break; // SEC
      case 0x58: this.bus.idle(); this.p &= ~P.I; break; // CLI
      case 0x78: this.bus.idle(); this.p |= P.I; break; // SEI
      case 0xb8: this.bus.idle(); this.p &= ~P.V; break; // CLV
      case 0xd8: this.bus.idle(); this.p &= ~P.D; break; // CLD
      case 0xf8: this.bus.idle(); this.p |= P.D; break; // SED

      // REP and SEP clear and set any flags, but are mostly used to change M
      // and X: REP #$30 makes everything 16 bits wide, SEP #$20 only the
      // accumulator 8.
      // REP と SEP はどのフラグでもクリアやセットができるが、主に M と X を
      // 変えるために使う。REP #$30 ですべてが 16 ビットになり、SEP #$20 で
      // アキュムレータだけが 8 ビットになる。
      case 0xc2: { // REP
        const m = this.fetch();
        this.bus.idle();
        this.p &= ~m;
        this.applyWidthConstraints();
        break;
      }
      case 0xe2: { // SEP
        const m = this.fetch();
        this.bus.idle();
        this.p |= m;
        this.applyWidthConstraints();
        break;
      }
      // The E flag has no instruction of its own. Games start with CLC, XCE:
      // the chip wakes up as a 6502 and this switches it to native mode.
      // E フラグだけを変える命令はない。ゲームは CLC、XCE で始まる。電源投入時
      // のチップは 6502 として動き、これでネイティブモードに切り替わる。
      case 0xfb: { // XCE: swap carry and emulation / XCE: キャリーと E を入れ替える
        this.bus.idle();
        const c = (this.p & P.C) !== 0;
        this.p = (this.p & ~P.C) | (this.e ? P.C : 0);
        this.e = c;
        this.applyWidthConstraints();
        break;
      }

      // ---- transfers / レジスタ間の転送 -------------------------------------------------
      case 0xaa: this.bus.idle(); this.x = this.nzX(this.a); break; // TAX
      case 0xa8: this.bus.idle(); this.y = this.nzX(this.a); break; // TAY
      case 0x8a: this.bus.idle(); this.setA_M(this.nzM(this.x)); break; // TXA
      case 0x98: this.bus.idle(); this.setA_M(this.nzM(this.y)); break; // TYA
      case 0x9b: this.bus.idle(); this.y = this.nzX(this.x); break; // TXY
      case 0xbb: this.bus.idle(); this.x = this.nzX(this.y); break; // TYX
      case 0xba: // TSX
        this.bus.idle();
        this.x = this.nzX(this.s);
        break;
      case 0x9a: // TXS: no flags; E pins the high byte
                 // TXS: フラグは変わらない。E モードでは上位バイトを固定
        this.bus.idle();
        this.s = this.e ? 0x0100 | (this.x & 0xff) : this.x;
        break;
      case 0x5b: this.bus.idle(); this.d = this.setNZ16(this.a); break; // TCD
      case 0x7b: this.bus.idle(); this.a = this.setNZ16(this.d); break; // TDC
      case 0x1b: // TCS: no flags / TCS: フラグは変わらない
        this.bus.idle();
        this.s = this.e ? 0x0100 | (this.a & 0xff) : this.a;
        break;
      case 0x3b: this.bus.idle(); this.a = this.setNZ16(this.s); break; // TSC
      case 0xeb: { // XBA: swap accumulator bytes; NZ from the new low
                   // XBA: アキュムレータの上下のバイトを入れ替える。NZ は新しい下位で決まる
        this.bus.idle();
        this.bus.idle();
        this.a = ((this.a & 0xff) << 8) | (this.a >> 8);
        this.setNZ8(this.a & 0xff);
        break;
      }

      // ---- stack ops / スタックの操作 -----------------------------------------------------
      case 0x48: this.bus.idle(); this.pushM(this.getA_M()); break; // PHA
      case 0xda: this.bus.idle(); this.pushX(this.x); break; // PHX
      case 0x5a: this.bus.idle(); this.pushX(this.y); break; // PHY
      case 0x08: { // PHP
        this.bus.idle();
        let flags = this.p;
        if (this.e) flags = (flags & ~0x30) | 0x30;
        this.push8(flags);
        break;
      }
      case 0x8b: this.bus.idle(); this.push8Linear(this.dbr); this.repinStack(); break; // PHB
      case 0x0b: this.bus.idle(); this.push16Linear(this.d); this.repinStack(); break; // PHD
      case 0x4b: this.bus.idle(); this.push8(this.pbr); break; // PHK

      case 0x68: // PLA
        this.bus.idle();
        this.bus.idle();
        this.setA_M(this.nzM(this.pullM()));
        break;
      case 0xfa: this.bus.idle(); this.bus.idle(); this.x = this.nzX(this.pullX()); break; // PLX
      case 0x7a: this.bus.idle(); this.bus.idle(); this.y = this.nzX(this.pullX()); break; // PLY
      case 0x28: // PLP
        this.bus.idle();
        this.bus.idle();
        this.p = this.pull8();
        this.applyWidthConstraints();
        break;
      case 0xab: // PLB (linear stack even in E mode) / PLB（E モードでもスタックはページ内で折り返さない）
        this.bus.idle();
        this.bus.idle();
        this.dbr = this.setNZ8(this.pull8Linear());
        this.repinStack();
        break;
      case 0x2b: // PLD (linear stack even in E mode) / PLD（E モードでもスタックはページ内で折り返さない）
        this.bus.idle();
        this.bus.idle();
        this.d = this.setNZ16(this.pull16Linear());
        this.repinStack();
        break;

      case 0xf4: { // PEA: push an immediate 16-bit value / PEA: 16 ビットの即値を積む
        const v = this.fetch16();
        this.push16Linear(v);
        this.repinStack();
        break;
      }
      case 0xd4: { // PEI: push a 16-bit value from the direct page
                   // PEI: ダイレクトページの 16 ビットの値を積む
        const off = this.fetch();
        this.dpExtra();
        const v = this.dpPointer16((this.d + off) & 0xffff);
        this.push16Linear(v);
        this.repinStack();
        break;
      }
      case 0x62: { // PER: push PC-relative address / PER: PC 相対のアドレスを積む
        const disp = this.fetch16();
        this.bus.idle();
        this.push16Linear((this.pc + disp) & 0xffff);
        this.repinStack();
        break;
      }

      // ---- jumps & calls / ジャンプと呼び出し ------------------------------------------------
      case 0x4c: this.pc = this.fetch16(); break; // JMP abs
      case 0x5c: { // JMP long
        const target = this.fetch16();
        this.pbr = this.fetch();
        this.pc = target;
        break;
      }
      case 0x6c: { // JMP (abs): pointer in bank 0, no NMOS page bug
                   // JMP (abs): ポインタはバンク 0。NMOS のページ境界のバグはない
        const ptr = this.fetch16();
        this.pc = this.readBank0_16(ptr);
        break;
      }
      case 0x7c: { // JMP (abs,X): pointer in the program bank / JMP (abs,X): ポインタはプログラムバンクにある
        const base = this.fetch16();
        this.bus.idle();
        const ptr = (base + this.x) & 0xffff;
        const lo = this.bus.read((this.pbr << 16) | ptr);
        const hi = this.bus.read((this.pbr << 16) | ((ptr + 1) & 0xffff));
        this.pc = lo | (hi << 8);
        break;
      }
      case 0xdc: { // JMP [abs]: 24-bit pointer in bank 0 / JMP [abs]: バンク 0 にある 24 ビットのポインタ
        const ptr = this.fetch16();
        const lo = this.bus.read(ptr);
        const mid = this.bus.read((ptr + 1) & 0xffff);
        const hi = this.bus.read((ptr + 2) & 0xffff);
        this.pc = lo | (mid << 8);
        this.pbr = hi;
        break;
      }
      case 0x20: { // JSR abs: pushes the address of its own last byte
                   // JSR abs: 自分自身の最後のバイトのアドレスを積む
        const target = this.fetch16();
        this.bus.idle();
        this.push16((this.pc - 1) & 0xffff);
        this.pc = target;
        break;
      }
      case 0xfc: { // JSR (abs,X): unusual, it pushes between its operand fetches
                   // JSR (abs,X): 変わった命令で、オペランドを読む途中で積む
        const lo = this.fetch();
        this.push16Linear(this.pc); // return address = last operand byte / 戻りアドレス = オペランドの最後のバイト
        this.repinStack();
        const hi = this.bus.read((this.pbr << 16) | this.pc);
        this.bus.idle();
        const ptr = ((lo | (hi << 8)) + this.x) & 0xffff;
        const tLo = this.bus.read((this.pbr << 16) | ptr);
        const tHi = this.bus.read((this.pbr << 16) | ((ptr + 1) & 0xffff));
        this.pc = tLo | (tHi << 8);
        break;
      }
      case 0x22: { // JSL: long call (linear stack even in E mode)
                   // JSL: ロング呼び出し（E モードでもスタックはページ内で折り返さない）
        const lo = this.fetch();
        const hi = this.fetch();
        this.push8Linear(this.pbr);
        this.bus.idle();
        const bank = this.fetch();
        this.push16Linear((this.pc - 1) & 0xffff);
        this.repinStack();
        this.pc = lo | (hi << 8);
        this.pbr = bank;
        break;
      }
      case 0x60: { // RTS
        this.bus.idle();
        this.bus.idle();
        this.pc = (this.pull16() + 1) & 0xffff;
        this.bus.idle();
        break;
      }
      case 0x6b: { // RTL (linear stack even in E mode) / RTL（E モードでもスタックはページ内で折り返さない）
        this.bus.idle();
        this.bus.idle();
        this.pc = (this.pull16Linear() + 1) & 0xffff;
        this.pbr = this.pull8Linear();
        this.repinStack();
        break;
      }
      case 0x40: { // RTI
        this.bus.idle();
        this.bus.idle();
        this.p = this.pull8();
        this.pc = this.pull16();
        if (!this.e) this.pbr = this.pull8();
        this.applyWidthConstraints();
        break;
      }

      // ---- branches / 分岐 -----------------------------------------------------------------------
      case 0x10: this.branch((this.p & P.N) === 0); break; // BPL
      case 0x30: this.branch((this.p & P.N) !== 0); break; // BMI
      case 0x50: this.branch((this.p & P.V) === 0); break; // BVC
      case 0x70: this.branch((this.p & P.V) !== 0); break; // BVS
      case 0x90: this.branch((this.p & P.C) === 0); break; // BCC
      case 0xb0: this.branch((this.p & P.C) !== 0); break; // BCS
      case 0xd0: this.branch((this.p & P.Z) === 0); break; // BNE
      case 0xf0: this.branch((this.p & P.Z) !== 0); break; // BEQ
      case 0x80: this.branch(true); break; // BRA
      case 0x82: { // BRL: 16-bit relative, never pays a cross penalty
                   // BRL: 16 ビット相対。ページをまたいでも余分なサイクルはない
        const disp = this.fetch16();
        this.bus.idle();
        this.pc = (this.pc + ((disp << 16) >> 16)) & 0xffff;
        break;
      }

      // ---- block moves / ブロック転送 -------------------------------------------------------------
      // MVP/MVN move one byte per execution and set PC back to repeat, until A
      // (always 16-bit here) wraps from 0. So they can be interrupted between
      // bytes, as on hardware.
      // MVP/MVN は、1 回の実行で 1 バイトを移し、PC を戻して自分を繰り返す。A
      // （ここでは常に 16 ビット）が 0 から折り返すと終わる。そのため、
      // ハードウェアと同じようにバイトとバイトの間で割り込みを受け付けられる。
      case 0x54: { // MVN: ascending / MVN: アドレスが増える向き
        const dstBank = this.fetch();
        const srcBank = this.fetch();
        this.dbr = dstBank;
        const v = this.bus.read((srcBank << 16) | this.x);
        this.bus.write((dstBank << 16) | this.y, v);
        this.bus.idle();
        this.bus.idle();
        this.a = (this.a - 1) & 0xffff;
        this.x = this.x8() ? (this.x + 1) & 0xff : (this.x + 1) & 0xffff;
        this.y = this.x8() ? (this.y + 1) & 0xff : (this.y + 1) & 0xffff;
        if (this.a !== 0xffff) this.pc = (this.pc - 3) & 0xffff;
        break;
      }
      case 0x44: { // MVP: descending / MVP: アドレスが減る向き
        const dstBank = this.fetch();
        const srcBank = this.fetch();
        this.dbr = dstBank;
        const v = this.bus.read((srcBank << 16) | this.x);
        this.bus.write((dstBank << 16) | this.y, v);
        this.bus.idle();
        this.bus.idle();
        this.a = (this.a - 1) & 0xffff;
        this.x = this.x8() ? (this.x - 1) & 0xff : (this.x - 1) & 0xffff;
        this.y = this.x8() ? (this.y - 1) & 0xff : (this.y - 1) & 0xffff;
        if (this.a !== 0xffff) this.pc = (this.pc - 3) & 0xffff;
        break;
      }

      // ---- software interrupts & misc / ソフトウェア割り込みとその他 ---------------------------------
      case 0x00: { // BRK
        this.fetch(); // signature byte / 識別用のバイト
        this.interrupt(this.e ? 0xfffe : 0xffe6, true, true);
        break;
      }
      case 0x02: { // COP
        this.fetch();
        this.interrupt(this.e ? 0xfff4 : 0xffe4, true, true);
        break;
      }
      case 0xea: this.bus.idle(); break; // NOP
      case 0x42: // WDM: reserved, a NOP of 2 bytes / WDM: 予約済み。2 バイトの NOP
        // The operand byte is skipped in an internal cycle, without a read on
        // the bus.
        // オペランドのバイトは内部サイクルで読み飛ばされ、バスでは読み込みが起
        // きない。
        this.bus.idle();
        this.pc = (this.pc + 1) & 0xffff;
        break;
      case 0xcb: // WAI: 4 cycles, then waits for an interrupt line / WAI: 4 サイクルのあと、割り込み線を待つ
        this.bus.idle();
        this.bus.idle();
        this.bus.idle();
        this.waiting = true;
        break;
      case 0xdb: // STP: 4 cycles, then stopped until RESET / STP: 4 サイクルのあと、RESET まで止まる
        this.bus.idle();
        this.bus.idle();
        this.bus.idle();
        this.stopped = true;
        break;

      default:
        // All 256 opcodes are defined on the 65816; getting here is a bug.
        // 65816 では 256 個のオペコードがすべて定義されている。ここに来たら
        // バグ。
        throw new Error(`unimplemented 65816 opcode ${op.toString(16)}`);
    }
  }

  // ---- tiny op helpers (kept after execute for readability) / 演算の補助関数（読みやすさのため後ろに置く） ---

  private immM(): number {
    const lo = this.fetch();
    return this.m8() ? lo : lo | (this.fetch() << 8);
  }

  private immX(): number {
    const lo = this.fetch();
    return this.x8() ? lo : lo | (this.fetch() << 8);
  }

  private ora(v: number): void {
    this.setA_M(this.nzM(this.getA_M() | v));
  }

  private and(v: number): void {
    this.setA_M(this.nzM(this.getA_M() & v));
  }

  private eor(v: number): void {
    this.setA_M(this.nzM(this.getA_M() ^ v));
  }

  private lda(v: number): void {
    this.setA_M(this.nzM(v));
  }

  /**
   * Test and set / test and reset bits: change the bits in A's pattern and
   * report through Z whether any were set before.
   *
   * ビットを調べてセットする、または調べてクリアする命令。A のパターンにあたる
   * ビットを変え、その前に 1 つでも立っていたかを Z で知らせる。
   */
  private tsb(v: number): number {
    const a = this.getA_M();
    this.p = (this.p & ~P.Z) | ((a & v) === 0 ? P.Z : 0);
    return v | a;
  }

  private trb(v: number): number {
    const a = this.getA_M();
    this.p = (this.p & ~P.Z) | ((a & v) === 0 ? P.Z : 0);
    return v & ~a;
  }

  private pushM(v: number): void {
    if (this.m8()) this.push8(v);
    else this.push16(v);
  }

  private pullM(): number {
    return this.m8() ? this.pull8() : this.pull16();
  }

  private pushX(v: number): void {
    if (this.x8()) this.push8(v);
    else this.push16(v);
  }

  private pullX(): number {
    return this.x8() ? this.pull8() : this.pull16();
  }
}
