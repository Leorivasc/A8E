/* global __dirname, console, require */
"use strict";

// A8EAssemblerCore.tokenizeLine: the colored runs of one source line. classic.html
// (assembler_ui.js) and the deck ASSEMBLER panel draw their colors from these runs.
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const vm = require("node:vm");

function loadAssembler() {
  const rootDir = path.resolve(__dirname, "..");
  const context = vm.createContext({});
  context.window = context;
  context.self = context;
  context.globalThis = context;
  const scripts = [
    "js/core/cpu_tables.js",
    "js/core/assembler/shared.js",
    "js/core/assembler/lexer.js",
    "js/core/assembler/preprocessor.js",
    "js/core/assembler/parser.js",
    "js/core/assembler/object_writer.js",
    "js/core/assembler/assembler.js",
    "js/core/assembler_core.js",
  ];
  for (const rel of scripts) {
    vm.runInContext(fs.readFileSync(path.join(rootDir, rel), "utf8"), context, { filename: rel });
  }
  return context.A8EAssemblerCore;
}

const asm = loadAssembler();

// Returns "kind:text" for each run, so a failure shows the text of the run.
function runs(line) {
  return JSON.parse(JSON.stringify(asm.tokenizeLine(line))).map(function (run) {
    return run.kind + ":" + line.substring(run.start, run.end);
  });
}

// Instruction, number, comment; the spaces and "#" are plain.
assert.deepEqual(runs("  LDA #$0F ; load"), ["mnemonic:LDA", "number:$0F", "comment:; load"]);

// A label with a colon; the colon is plain. A label without a colon is plain text.
assert.deepEqual(runs("loop: STA $D01A,X"), ["label:loop", "mnemonic:STA", "number:$D01A", "register:X"]);
assert.deepEqual(runs("START   JMP START"), ["mnemonic:JMP"]);

// Directives: a word with a dot, and a directive keyword without a dot.
assert.deepEqual(runs(".ORG $2000"), ["directive:.ORG", "number:$2000"]);
assert.deepEqual(runs("        RUN START"), ["directive:RUN"]);

// Numbers: binary, decimal, 0x hex.
assert.deepEqual(runs(" .BYTE %0101, 12, 0x1F"), ["directive:.BYTE", "number:%0101", "number:12", "number:0x1F"]);

// A ";" in a string is not a comment; an escaped quote stays in the string.
assert.deepEqual(runs(" .BYTE \"a;b\", 'c' ; end"), ["directive:.BYTE", "string:\"a;b\"", "string:'c'", "comment:; end"]);
assert.deepEqual(runs(" .BYTE \"say \\\"hi\\\"\""), ["directive:.BYTE", "string:\"say \\\"hi\\\"\""]);

// An open string goes to the end of the line, also over a ";".
assert.deepEqual(runs("  LDA #'A ; c"), ["mnemonic:LDA", "string:'A ; c"]);

// Case does not matter for keywords; registers A, X, Y.
assert.deepEqual(runs("  asl a"), ["mnemonic:asl", "register:a"]);

// Runs are in column order and do not overlap.
const sample = "lbl: LDA (PTR),Y ; x";
let column = 0;
for (const run of asm.tokenizeLine(sample)) {
  assert.ok(run.start >= column && run.end > run.start, JSON.stringify(run));
  column = run.end;
}
assert.deepEqual(runs(""), []);

console.log("assembler_tokenize.test.js passed");
