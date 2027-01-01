(function () {
  "use strict";

  const root = typeof window !== "undefined" ? window : globalThis;
  const ns = root.A8EAssemblerModules;
  const REGISTER_TOKENS = new Set(["A", "X", "Y"]);

  // Splits one source line into colored runs for the editors (classic.html and the
  // deck). Returns [{ start, end, kind }] with columns from 0 and end not included.
  // kind: "comment", "string", "number", "label", "mnemonic", "directive", "register".
  // Text outside the runs is plain.
  function tokenizeLine(line, mnemonics, directives) {
    const text = String(line || "");
    const runs = [];
    const push = function (start, end, kind) { runs.push({ start: start, end: end, kind: kind }); };
    let i = 0;
    while (i < text.length) {
      const ch = text[i];
      if (ch === ";") {
        push(i, text.length, "comment");
        break;
      }
      if (ch === "'" || ch === "\"") {
        const start = i;
        i++;
        while (i < text.length) {
          const c = text[i];
          i++;
          if (c === "\\") {
            if (i < text.length) i++;
            continue;
          }
          if (c === ch) break;
        }
        push(start, i, "string");
        continue;
      }
      if (ch === "$" || ch === "%") {
        const start = i;
        const digit = ch === "$" ? /[0-9a-fA-F]/ : /[01]/;
        i++;
        while (i < text.length && digit.test(text[i])) i++;
        push(start, i, "number");
        continue;
      }
      if (ch >= "0" && ch <= "9") {
        const start = i;
        if (ch === "0" && (text[i + 1] === "x" || text[i + 1] === "X")) {
          i += 2;
          while (i < text.length && /[0-9a-fA-F]/.test(text[i])) i++;
        } else {
          i++;
          while (i < text.length && /[0-9]/.test(text[i])) i++;
        }
        push(start, i, "number");
        continue;
      }
      if (/[A-Za-z_.@]/.test(ch)) {
        const start = i;
        i++;
        while (i < text.length && /[A-Za-z0-9_.@]/.test(text[i])) i++;
        const word = text.substring(start, i);
        const upper = word.toUpperCase();
        if (text[i] === ":") push(start, i, "label");
        else if (word[0] === ".") push(start, i, "directive");
        else if (mnemonics.has(upper)) push(start, i, "mnemonic");
        else if (directives.has(upper)) push(start, i, "directive");
        else if (REGISTER_TOKENS.has(upper)) push(start, i, "register");
        if (text[i] === ":") i++;
        continue;
      }
      i++;
    }
    return runs;
  }

  if (!ns || typeof ns.buildOpcodeMap !== "function" || typeof ns.assembleToXex !== "function") {
    root.A8EAssemblerCore = {
      assembleToXex: function assembleToXex() {
        return { ok: false, error: "Assembler modules unavailable." };
      },
      assembleToObject: function assembleToObject() {
        return { ok: false, error: "Assembler modules unavailable." };
      },
      mnemonicKeywords: [],
      directiveKeywords: [],
      tokenizeLine: function (line) {
        return tokenizeLine(line, new Set(), new Set());
      },
    };
    return;
  }

  const opcodes = ns.buildOpcodeMap();
  const mnemonicKeywords = opcodes ? Object.keys(opcodes) : [];
  const directiveKeywords = Array.isArray(ns.DIRECTIVE_KEYWORDS)
    ? ns.DIRECTIVE_KEYWORDS.slice()
    : [];
  if (ns.PREPROCESSOR_DIRECTIVES && typeof ns.PREPROCESSOR_DIRECTIVES.forEach === "function") {
    ns.PREPROCESSOR_DIRECTIVES.forEach(function (name) {
      if (directiveKeywords.indexOf(name) < 0) directiveKeywords.push(name);
    });
  }

  const context = {
    opcodes: opcodes,
    mnemonicKeywords: new Set(mnemonicKeywords),
    directiveKeywords: new Set(directiveKeywords),
  };

  root.A8EAssemblerCore = {
    assembleToXex: function assembleToXex(sourceText, options) {
      return ns.assembleToXex(sourceText, context, options || {});
    },
    assembleToObject: function assembleToObject(sourceText, options) {
      if (typeof ns.assembleToObject !== "function") {
        return { ok: false, error: "Object assembler unavailable." };
      }
      return ns.assembleToObject(sourceText, context, options || {});
    },
    mnemonicKeywords: mnemonicKeywords,
    directiveKeywords: directiveKeywords,
    tokenizeLine: function (line) {
      return tokenizeLine(line, context.mnemonicKeywords, context.directiveKeywords);
    },
  };
})();
