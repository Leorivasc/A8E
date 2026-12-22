# Rapidus (65C816 accelerator): research notes

Status: research only, deferred (2026-12-22). Nothing is implemented in A8E.
A8E emulates only the 6502C and has no PBI bus (`$D1FF`).

## What it is

Rapidus is a third-party accelerator card for Atari XL/XE, sold by Lotharek
(Poland). It goes in the CPU socket. It holds a WDC 65C816 at about 20 MHz,
managed by a Xilinx Spartan-6 FPGA and an XC95XL CPLD, plus fast SRAM, SDRAM
and flash. It keeps the original 6502C: the card always cold-boots on the
6502, and the user switches to the 65C816. Switching CPU resets the machine.

## Sources

There is no public register document. The vendor publishes only an
installation manual. The behaviour below comes from Altirra's emulation,
which its author checked against real hardware.

- Altirra source (GPL v2), read from the AltirraSDL fork:
  - <https://raw.githubusercontent.com/ilmenit/AltirraSDL/main/src/Altirra/source/rapidus.cpp>
  - <https://raw.githubusercontent.com/ilmenit/AltirraSDL/main/src/Altirra/h/rapidus.h>
  - <https://raw.githubusercontent.com/ilmenit/AltirraSDL/main/src/Altirra/source/pbi.cpp>
- Calypsi 65816 board support; `include/atari/rapidus.h` agrees with Altirra
  on the main registers: <https://github.com/slaapliedje/Calypsi-65816-Atari>
- atari-800-skills PR #8 (notes on Rapidus programming):
  <https://github.com/ilmenit/atari-800-skills/pull/8>
- Vendor manual (could not be read, server timed out):
  <https://lotharek.pl/files/rapidus/rapidus.pdf>
- AHRM: Rapidus is not covered. The 65C816 itself is covered in
  `AHRM/3. CPU/7. 65C816 compatibility.md` and
  `AHRM/3. CPU/8. 65C816 new features.md`.

Licence: Altirra is GPL v2. Reimplement from the behaviour described here;
do not copy its code.

## PBI identity

- PBI device ID `$01`: selected when the highest set bit written to `$D1FF`
  is bit 0. `$D1FF` resets to 0 on cold and warm reset. No PBI IRQ.
- When selected, it maps its `$D1xx` registers and a 2 KB PBI ROM at
  `$D800-$DFFF`. That ROM comes from flash offset `$1D800` in 6502 mode, or
  from a separate 2 KB "core PBI" image in 65C816 mode.
- Selection is ignored when `$FF0084` bit 1 is set.

## Registers, 6502 side (`$D190-$D1A0`, PBI selected)

| Addr | Name | Behaviour |
|---|---|---|
| `$D190` | FPGA bank | 6502 mode only (read and write); value `& $1F`. Bit 4 enables a 16 KB flash window at `$4000`; flash offset = `(bank & $0F) << 14`. Altirra notes the datasheet has bits 3 and 4 swapped. |
| `$D191` | FPGA config | Writable only in 6502 mode; writable bits 0, 1, 6. Bit 6: 1 = 6502 runs, 0 = 65C816. A change of bit 6 switches CPU (reset). Writing bit 2 clears bit 7 ("configured"). Always readable. Cold reset value `$40`. |
| `$D192` | FPGA data | Reads `$FF`. Altirra simplifies FPGA loading: in 6502 mode a write while `(config & 3) == 1` sets config bit 7. |
| `$D193` | signal disable | Write ignored, reads `$FF`. |
| `$D1A0` | MCR | Read and write only in 65C816 mode. |

## Registers, bank `$FF` (65C816 only, any `$FFxxxx`, decoded by `addr & $FFFF`)

| Addr | Name | Behaviour |
|---|---|---|
| `$FF0000-07` | signature | `"6S9038E "` (Spartan-6, version 0.38, external clock). |
| `$FF0080` | MCR | Memory control, see below. |
| `$FF0081` | CMCR | Bit 6: window 0 (`$0000-$3FFF`) writes stay in SRAM (no write-through). Bit 5: bank-zero wrap (HMA). Bits 0-1: ANTIC/CPU extension flags (only shown in Altirra's status dump). |
| `$FF0082` | SCR | Bits 0-1: SDRAM bank; bit 2: enables the banked SDRAM window; bit 7: stored only (cache off per Calypsi). Reset `$FF`. |
| `$FF0083` | AR | Stores `value & 3`. |
| `$FF0084` | 6502 CR | Writing bit 1 switches back to the 6502 (reset). |
| `$FF008C` | I2C data | Read/write. |
| `$FF008D` | I2C command | Write only. Start = bit 2, write = bit 4. |
| `$FF008E` | I2C status | Reads 0. |
| `$FF0090` | HPCR | I/O protect. Bit 0: protect reads, bit 1: protect writes of `$00:D000-$D7FF` (raises ABORT, reads `$FF`). Bit 2: abort flag, cleared on read. Writes change only bits 0-1. |
| `$FFD000-D7FF` | I/O mirror | Goes to `$00:D000 + (addr & $7FF)`. |

Other `$FFxx` reads return `$FF`. The I2C bus has a 256-byte configuration
EEPROM at address `$A0`.

### MCR bits

| Bit | Meaning |
|---|---|
| 0 | `$0000-$3FFF` on the 1.79 MHz motherboard bus (SRAM window off) |
| 1 | `$4000-$7FFF` on the motherboard bus |
| 2 | `$8000-$BFFF` on the motherboard bus |
| 3 | `$C000-$FFFF` on the motherboard bus |
| 5 | Write-through: fast-window writes also go to the motherboard |
| 6 | `$D000-$D7FF` is hardware (moves the split of the `$C000` window at `$D8`) |
| 7 | Base OS. When 0 with the 65C816 active, the kernel comes from flash `$0C000-$0FFFF` ("RapidOS") |

Reset: cold `$FF`; warm `MCR |= $7F` (bit 7 kept so RapidOS can warm-start).
In 6502 mode the effective MCR is forced to `$8F`.

## Memory map (24-bit)

| Range | Contents |
|---|---|
| `$00:0000-$FFFF` | Four 16 KB windows over SRAM `$00000-$0FFFF`, each switchable by MCR bits 0-3; `$4000-$7FFF` follows the PIA (130XE banking) state |
| `$01:0000-$07:FFFF` | SRAM (448 KB; SRAM is 1 MB in total) |
| `$08:0000-$EF:FFFF` | SDRAM (about 14.5 MB, linear) |
| `$80:0000-$BF:FFFF` | Banked SDRAM window (4 x 4 MB), bank = SCR bits 0-1, on when SCR bit 2 is set |
| `$F0:0000-$F7:FFFF` | Flash, 512 KB (SST39SF040), read window; writes go to the flash command logic |
| `$FF:0000-$FFFF` | Rapidus registers, I/O mirror |

Notes from PR #8 (checked on a real 130XE with Rapidus, Ultimate 1MB and
VBXE):

- Bank `$00` runs at 1.79 MHz by default.
- A window in fast mode never reaches the motherboard bus, so EXTSEL never
  fires and a VBXE MEMAC window in that range is invisible.
- A bare `CLC`/`XCE` crashes: native mode takes NMI/IRQ from `$FFEA`/`$FFEE`,
  and the Atari OS ROM fills only the emulation-mode vectors.

## Reset and CPU switch

- Cold reset: config `$40` (6502), MCR `$FF`, 6502 CR 0, then a warm reset.
- Warm reset: bank `$00`; MCR `|= $7F`; CMCR, AR, HPCR and the I2C
  registers 0; SCR `$FF`. The CPU choice is kept.
- Switch (`$D191` bit 6 change, or `$FF0084` bit 1): reload the PBI ROM,
  deselect the PBI device, rebuild the memory windows, kernel and I/O
  protect, then reset the CPU.
- Calypsi startup sets `COLDST` before switching, so the OS treats the reset
  as a cold start and the DOS runs its start-up file again.

## Timing

Altirra runs the 65C816 with a speed setting of 11, or 23 with its "40 MHz"
option, against 1 for the 6502. The fast layers are flagged "fast bus".
Not checked: how Altirra turns that into cycles, the wait states for
motherboard-bus accesses, and how ANTIC DMA cycle stealing is handled while
the CPU runs fast. Read Altirra's `cpu65c816.cpp`, the memory manager and
the system controller (`OverrideCPUMode`) before implementing.

## Firmware

Altirra needs two images from the user and does not include them:

- Rapidus flash, 512 KB (6502 PBI ROM at offset `$1D800`, RapidOS at
  `$0C000`, setup menu).
- Rapidus core PBI, 2 KB (PBI ROM in 65C816 mode).

They come from the vendor and are not public. Without them the hardware can
be emulated but nothing boots it.

## Work needed in A8E (when resumed)

1. A full 65C816 core: emulation and native modes, 24-bit addressing,
   ABORT, the cross-bank indexing quirk (AHRM 3.7). Useful on its own for
   simple 65816 boards at 1.79 MHz.
2. A PBI bus: `$D1FF` select, `$D1xx` device registers, `$D800` ROM overlay.
3. Memory routing per 16 KB window (fast SRAM against the motherboard bus,
   write-through) that works with the existing 130XE / U1MB / VBXE banking.
4. A mixed clock model: fast CPU cycles, slow bus accesses, ANTIC DMA.
5. Loading the two firmware images, plus the I2C EEPROM.
