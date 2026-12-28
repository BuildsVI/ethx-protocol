#!/usr/bin/env node
/*
 * Minimal compile-check using solc-js. Walks src/ recursively, feeds every
 * .sol file to the compiler, and reports errors/warnings. Resolves
 * @openzeppelin imports from node_modules.
 *
 * Usage: node scripts/compile.js [--ignore-warnings]
 */
const fs   = require("fs");
const path = require("path");
const solc = require("solc");

const ROOT = path.resolve(__dirname, "..");
const SRC  = path.join(ROOT, "src");

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith(".sol")) out.push(p);
  }
  return out;
}

function relSrc(p) {
  return path.relative(ROOT, p).replace(/\\/g, "/");
}

function resolveImport(importPath) {
  // OpenZeppelin remapping
  if (importPath.startsWith("@openzeppelin/")) {
    const full = path.join(ROOT, "node_modules", importPath);
    try {
      return { contents: fs.readFileSync(full, "utf8") };
    } catch (e) {
      return { error: `Not found: ${full}` };
    }
  }
  // Local relative — resolved by solc relative to importer; if absolute path
  // is provided we read it directly.
  const candidates = [
    path.join(ROOT, importPath),
    importPath,
  ];
  for (const c of candidates) {
    try {
      return { contents: fs.readFileSync(c, "utf8") };
    } catch {}
  }
  return { error: `Not found: ${importPath}` };
}

const sources = {};
for (const f of walk(SRC)) {
  sources[relSrc(f)] = { content: fs.readFileSync(f, "utf8") };
}

const input = {
  language: "Solidity",
  sources,
  settings: {
    optimizer: { enabled: true, runs: 200 },
    evmVersion: "cancun",
    outputSelection: {
      "*": { "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object"] },
    },
    remappings: [
      "@openzeppelin/contracts/=node_modules/@openzeppelin/contracts/",
    ],
  },
};

const out = JSON.parse(solc.compile(JSON.stringify(input), { import: resolveImport }));

let nErr = 0, nWarn = 0;
if (out.errors) {
  for (const e of out.errors) {
    if (e.severity === "error") {
      nErr++;
      console.error("[ERROR]", e.formattedMessage);
    } else {
      nWarn++;
      if (process.argv.includes("--show-warnings")) {
        console.warn("[WARN]", e.formattedMessage);
      }
    }
  }
}

if (nErr > 0) {
  console.error(`\n${nErr} error(s), ${nWarn} warning(s).`);
  process.exit(1);
}

// Print contract sizes (deployedBytecode is the runtime size).
const sizes = [];
for (const file in out.contracts) {
  for (const name in out.contracts[file]) {
    const bc = out.contracts[file][name].evm.deployedBytecode.object;
    const bytes = bc.length / 2;
    if (bytes > 0) sizes.push({ file, name, bytes });
  }
}
sizes.sort((a, b) => b.bytes - a.bytes);
console.log("\n=== Deployed contract sizes (top) ===");
console.log("limit: 24576 bytes (EIP-170)");
for (const s of sizes.slice(0, 25)) {
  const flag = s.bytes > 24576 ? " ⚠" : "";
  console.log(`  ${String(s.bytes).padStart(6)} bytes  ${s.file}:${s.name}${flag}`);
}
console.log(`\n${nErr} error(s), ${nWarn} warning(s). OK.`);
