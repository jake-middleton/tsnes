# tsnes

English | [日本語](README.ja.md)

An emulator for the NES, SNES, N64, GameCube, Game Boy, Game Boy Color and Game
Boy Advance that runs in the browser. It is written in TypeScript, and written to
be **read**: the source explains how these consoles work, at the place where each
piece of hardware is implemented, and test ROMs check that it is right. Comments
and documents are in English and Japanese.

**[Try it here](https://jake-middleton.github.io/tsnes/)** with a ROM of your
own, on a computer or a phone. Nothing is uploaded; the emulator runs
entirely on your device.

| Console | Approach | Where it stands |
|---|---|---|
| [NES](src/cores/nes/README.md) | Cycle-accurate | Passes all 147 AccuracyCoin tests, nestest and blargg's suites. Runs six cartridge types, which cover most licensed games. |
| [SNES](src/cores/snes/README.md) | Exact CPUs, picture drawn line by line | Both CPUs pass every SingleStepTests vector. No games with extra chips in the cartridge, no high-resolution modes. |
| [N64](src/cores/n64/README.md) | Low-level, compiled to WebAssembly while it runs | Built for the whole standard cartridge library, without per-game hacks. Instruction timing is approximate. |
| [GameCube](src/cores/gamecube/README.md) | Processor compiled to WebAssembly, pictures drawn by the graphics chip | **Experimental.** Super Smash Bros. Melee and the beginning of The Wind Waker are playable at full speed on a phone. No other game has been tried yet. |
| [Game Boy, Game Boy Color](src/cores/gameboy/README.md) | Cycle-accurate | Passes every SM83 vector, blargg's suites and Mooneye. Runs the four common cartridge chips, with clock and rumble. No link cable, no Super Game Boy. |
| [Game Boy Advance](src/cores/gba/README.md) | Cycle-accurate, with a BIOS of our own | **New.** Passes nearly all of the test ROMs used here, for processor, timing and picture. The beginnings of Pokémon Emerald, Golden Sun: The Lost Age and Metroid Fusion run at full speed on a computer. No other game has been tried yet. |

Each core has a README with what it covers, what it leaves out, and how it is
tested.

## How this is made

tsnes is developed with **heavy use of AI coding agents, and always with a
human in the loop**. The agents write most of the code and comments. A person
decides what gets built and how exact it has to be, plays the games, tries
them on real phones, and has the last word on what goes in. If you would
rather not use software made this way, this project isn't for you.

It is also why the tests matter so much here. Code that looks right proves
little, whoever wrote it, so the cores are checked against test ROMs and
recorded results made by other people, many of them measured on real consoles.
And none of it would exist without the people who took these machines apart
and wrote down what they found: see [Credits](#credits).

## Quick start

Needs Node 22 or newer, and Node 24 or newer for the tests.

```sh
npm install
npm run dev    # then drop a .nes, .sfc, .z64, .gb, .gbc, .gba or GameCube .iso or .dol file onto the page
```

To run the tests, download the test ROMs first. They are not in the
repository, and tests whose files are missing are skipped.

```sh
npm run download-roms           # NES test ROMs
npm run download-65816          # SNES CPU test vectors (about 600 MB)
npm run download-spc700         # SNES sound CPU test vectors
npm run download-snes-tests     # SNES test ROMs
npm run download-n64-tests      # N64 test ROMs (about 300 MB)
npm run download-gameboy-tests  # Game Boy test ROMs and CPU vectors (about 170 MB)
npm run download-arm7tdmi       # Game Boy Advance CPU test vectors (about 400 MB)
npm run download-gba-tests      # Game Boy Advance test ROMs
npm test                        # about 3,900 tests, no browser needed
```

The GameCube's tests need no downloads.

GitHub runs all of them for every pull request, and again after each commit to
it: [tests.yml](.github/workflows/tests.yml).

## Features

These sit above the common [`Machine`](src/cores/machine.ts) interface, so
all consoles have them. There are two exceptions on the GameCube: plugins can't
read the game's memory yet, and movies can't be made into videos.

- **Savestates**: four slots in the browser, plus export to a file. In-game
  saves are kept too.
- **TAS tools**: record and replay movies, advance frame by frame, and
  re-record from a savestate. The cores are deterministic, so a movie plays
  back bit for bit. NES movies import and export as FM2 (FCEUX); the other
  consoles use a text format of their own, `.tsm`.
- **Input viewer**: the controllers over the game, with the buttons lit that are
  pressed, whether by you, a plugin or a movie. Switch it on with *Inputs*.
- **Videos of movies**: *Video…* makes an MP4 file from the movie that was
  recorded or played last, right in the browser. It has every frame, with the
  sound in step, and the picture filter and the inputs if they are on. It usually
  takes less time than the movie lasts, and the game can go on meanwhile. Needs a
  browser with WebCodecs, such as a current Chrome or Safari.
- **Cheats**: Game Genie and raw addresses on the NES and SNES (there also as
  Pro Action Replay codes), GameShark on the N64, Game Genie, GameShark and raw
  addresses on the Game Boy, CodeBreaker, GameShark and Action Replay on the Game
  Boy Advance, and Gecko and Action Replay codes on the GameCube.
- **Controllers**: keyboard and gamepads, all remappable. Two players on the
  NES and SNES, four on the N64 and GameCube, one on the handhelds. Rumble where
  the console or the cartridge has it, except on the Game Boy Advance.
- **Picture filters**: smooth and soft, scanlines and CRT for the consoles that
  were made for a TV set, LCD for the handhelds. The GameCube also has
  anti-aliasing, and the filter against flickering that the console had for old
  televisions. All are off by default.
- **Performance monitor**: frames per second, time per frame with a graph, and
  what each part of the console takes, in the corner of the picture. Off by
  default. Choose *small* or *full* in Settings or the phone menu.
- **Plugins**: small TypeScript programs that read the game's memory, press
  buttons, draw over the game, and have a panel next to the screen. Four
  examples are included, among them an auto-tracker for the A Link to the Past
  randomizer.
  [How to write one](docs/PLUGINS.md).

## Controls

These are the defaults. Change them in Settings.

| | NES, Game Boy | SNES | N64 | GameCube | Game Boy Advance |
|---|---|---|---|---|---|
| Arrow keys | D-pad | D-pad | Analog stick (hold left Shift to walk) | Stick (hold left Shift to walk) | D-pad |
| X / Z | A / B | A / B | A / B | A / B | A / B |
| S | | X | | Y | |
| A | | Y | | | |
| Q / W | | L / R | L / R | L / R | L / R |
| C | | | Z | X | |
| D | | | | Z | |
| I J K L | | | C buttons | C stick | |
| T F G H | | | D-pad | D-pad | |
| B | | | GameShark button | | |
| Enter | Start | Start | Start | Start | Start |
| Right Shift | Select | Select | | | Select |

For every console: `P` pauses, `\` advances one frame, and holding `Tab` fast
forwards. `F1`-`F4` save a state and `F5`-`F8` load it.

## GameCube discs

A disc has 1.4 GB, so it isn't loaded as a whole. Open an `.iso`, `.gcm` or
`.ciso` file, and tick **Keep on this device** if there is space: the browser
then stores a copy, which it reads much faster than the file. Next time, you can
start the game without choosing the file. Without the tick, the game is played
from the file, and nothing is copied. Programs that people write for the
GameCube at home are single `.dol` files, and open in the same way.

The first minute stutters, because the game is being translated for your device.
That is remembered, so later starts are smoother. If a game is slow all the
time, check that the browser is allowed to optimize JavaScript (JIT). Some
privacy-minded browsers turn that off.

## On a phone

Phones get their own landscape layout: the game on the left, a plugin on the
right if you want one, and a ☰ menu for everything else. A phone clipped to a
Bluetooth controller works best. Without a controller, buttons appear on the
screen.

1. Pair the controller, if you have one, in the phone's Bluetooth settings.
2. Open the site. On Android, Continue and Resume go full screen. On an
   iPhone, use Share → Add to Home Screen.
3. Open a ROM. Plugins such as `alttp-tracker` are under Side panel in the
   menu.

Continue picks up where you left off, even if the phone closed the page in
the meantime. If an N64 game stutters, try fast mode in the menu: it leaves
out pictures when the phone can't keep up. `?ui=mobile` and `?ui=desktop` at
the end of the address force either layout.

## Reading the code

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) is the place to start: a tour
  of the NES in the order the code runs, then the frontend.
- [docs/GAMEBOY.md](docs/GAMEBOY.md) is the same for the Game Boy, with what
  makes it different from a NES. It has a small program to try things with.
- [docs/GBA.md](docs/GBA.md) follows a game on the Game Boy Advance through one
  frame.
- The core READMEs say where to begin in each one:
  [NES](src/cores/nes/README.md), [SNES](src/cores/snes/README.md),
  [N64](src/cores/n64/README.md), [GameCube](src/cores/gamecube/README.md),
  [Game Boy](src/cores/gameboy/README.md),
  [Game Boy Advance](src/cores/gba/README.md).
- [docs/WEBASSEMBLY.md](docs/WEBASSEMBLY.md) explains what WebAssembly is good
  for, and how the N64 core generates it while a game runs. The GameCube core
  works alike.
- [docs/PLUGINS.md](docs/PLUGINS.md) is the plugin API.
- [AGENTS.md](AGENTS.md) has the rules for changing the code. They are written
  for AI agents, and hold for people too.

## Deploying

Every push to `main` is tested, built and published to GitHub Pages by
[pages.yml](.github/workflows/pages.yml). If a test fails, nothing is published.
In a fork, first set Settings → Pages → Source to "GitHub Actions". ROMs are
never published.

## Credits

tsnes rests on work by others:

- **Documentation**: the [NESDev wiki](https://www.nesdev.org/wiki/), nocash's
  fullsnes and [GBATEK](https://problemkaputt.de/gbatek.htm), the
  [N64brew](https://n64brew.dev/) community, the
  [Pan Docs](https://gbdev.io/pandocs/), Gekkio's
  [Game Boy: Complete Technical Reference](https://gekkio.fi/files/gb-docs/gbctr.pdf),
  and the measurements of the Game Boy Advance's picture chip in
  [hw-docs](https://github.com/nba-emu/hw-docs).
- **Tests**: kevtris (nestest); blargg and others, collected in
  [nes-test-roms](https://github.com/christopherpow/nes-test-roms);
  [AccuracyCoin](https://github.com/100thCoin/AccuracyCoin);
  [SingleStepTests](https://github.com/SingleStepTests); PeterLemon's
  [SNES](https://github.com/PeterLemon/SNES) and
  [N64](https://github.com/PeterLemon/N64) ROMs;
  [nemu64-test](https://github.com/thelemmy/nemu64-test). For the Game Boy, the
  [collection by c-sp](https://github.com/c-sp/game-boy-test-roms), with ROMs by
  blargg, Gekkio (Mooneye), Wilbert Pol, Matt Currie (Mealybug Tearoom and the
  acid tests), Austin Appleby (GBMicrotest), Lior Halphon (SameSuite),
  Christoph Sprenger (AGE), sinamas (Gambatte) and others. For the Game Boy
  Advance, [mGBA's test suite](https://github.com/mgba-emu/suite), hw-test by the
  author of NanoBoyAdvance, [FuzzARM](https://github.com/DenSinH/FuzzARM), and the
  tests by [jsmolka](https://github.com/jsmolka/gba-tests) and
  [alyosha](https://github.com/alyosha-tas/gba-tests).
- **Reference emulators**: ares, angrylion's RDP, parallel-rdp, snes9x, bsnes,
  blargg's snes_spc, [Dolphin](https://dolphin-emu.org/) for the GameCube, and
  [SameBoy](https://sameboy.github.io/) for the Game Boy. Where a table or list
  was taken from one of them, the file that has it says so.

No games are included. Bring your own.
