# CLAUDE.md

## Engineering Guidelines
- No external dependencies.
- Use the current coding standards.
- Keep code simple, readable, and easy to maintain.
- Prefer the standard library and existing project code over adding new tooling.
- Make small, focused changes and avoid unnecessary abstractions.
- Read `implementation/NOTES.md` before planning any improvement.
- Keep `implementation/NOTES.md` updated after each code improvement.
- Use the `AHRM` as a reference before implementing any Atari 800 XL PAL/NTSC machine related hardware emulation.
- For any fixes related to software compatibility, make sure to use generic fixes that benefit the emulator, never patch for a particular application or game
- Shell fixes go to all three projects. The web shell in `jsA8E/` (library, sync, proxy, worker, renderer, automation) also lives in the sibling projects `../pce_ST` and `../pce_MAC`. When given a bug in the shell, find the same code in the other two and say if it is affected. If it is, apply the fix there too, changed for that project's names and with its own regression test, `NOTES.md` entry and test run. Follow the rules of each project's own `CLAUDE.md`. Never push or merge unless asked.
