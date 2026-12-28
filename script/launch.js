/* eslint-disable no-console */
/**
 * launch.js
 *
 * Single-command launch orchestrator. Composes the existing scripts in the
 * recommended order, with explicit safety gates between stages:
 *
 *   1. preflight  — env + RPC + balance + addresses sanity (refuses on EOA recovery)
 *   2. compile    — hardhat compile
 *   3. test       — hardhat test (full suite; aborts on any failure)
 *   4. deploy     — runs script/deploy.js to deploy the core protocol
 *   5. extensions — runs script/deploy-extensions.js (FeeSplitter + StrategicReserve)
 *   6. summary    — prints next-step checklist
 *
 * It DOES NOT:
 *   - Add liquidity. Liquidity must be added explicitly (script/bootstrap-liquidity.js
 *     or your custom routine) once you've verified contracts on the explorer
 *     and reviewed deployed addresses with your auditor.
 *   - Configure the LiquidityManager's emergency window. That is left as an
 *     explicit follow-up so the LP custody decision is made deliberately,
 *     not as a side-effect of "launch".
 *   - Renounce ownership. Renounce is a destructive one-way operation and
 *     is handled by a separate script invoked manually.
 *
 * Required env:
 *   NETWORK_KEY                  e.g. baseSepolia
 *   DEPLOYER_PRIVATE_KEY
 *   RPC_URL
 *   GOVERNOR                     multisig recommended
 *
 * Optional env:
 *   SKIP_TESTS=1                 skip step 3 (NOT recommended)
 *   SKIP_EXTENSIONS=1            skip step 5 (deploy only core)
 *   CORE_ARTIFACT                override path to core deploy artifact
 *
 * Usage:
 *   npx hardhat run script/launch.js --network baseSepolia
 *
 * Exit codes:
 *   0  success
 *   2  preflight failure
 *   3  test failure
 *   4  deploy failure
 *   5  extensions failure
 */

const { execSync, spawnSync } = require("child_process");
const path = require("path");
const fs   = require("fs");
require("dotenv").config({ quiet: true });

function step(n, label) {
  const bar = "═".repeat(60);
  console.log("");
  console.log(`\x1b[1m${bar}\x1b[0m`);
  console.log(`\x1b[1m STEP ${n}: ${label}\x1b[0m`);
  console.log(`\x1b[1m${bar}\x1b[0m`);
}

function run(label, cmd, args, exitCodeOnFail) {
  console.log(`\n$ ${cmd} ${args.join(" ")}`);
  const r = spawnSync(cmd, args, { stdio: "inherit", env: process.env });
  if (r.status !== 0) {
    console.error(`\n\x1b[31m✗ ${label} failed (exit ${r.status})\x1b[0m`);
    process.exit(exitCodeOnFail);
  }
  console.log(`\n\x1b[32m✓ ${label} ok\x1b[0m`);
}

async function main() {
  const networkKey = process.env.NETWORK_KEY;
  if (!networkKey) {
    console.error("NETWORK_KEY env var is required.");
    process.exit(1);
  }

  const t0 = Date.now();
  console.log(`\n\x1b[1mLaunch starting on network: ${networkKey}\x1b[0m`);
  console.log(`Started: ${new Date().toISOString()}`);

  // ── 1. PREFLIGHT ────────────────────────────────────────────────────
  step(1, "Preflight checks");
  run(
    "preflight",
    "npx",
    ["hardhat", "run", "script/preflight.js", "--network", networkKey],
    2
  );

  // ── 2. COMPILE ──────────────────────────────────────────────────────
  step(2, "Compile contracts");
  run(
    "compile",
    "npx",
    ["hardhat", "compile"],
    3
  );

  // ── 3. TEST ─────────────────────────────────────────────────────────
  if (process.env.SKIP_TESTS === "1") {
    step(3, "Tests SKIPPED (SKIP_TESTS=1) — NOT RECOMMENDED");
  } else {
    step(3, "Run full test suite");
    run(
      "tests",
      "npx",
      ["hardhat", "test"],
      3
    );
  }

  // ── 4. DEPLOY CORE ──────────────────────────────────────────────────
  step(4, "Deploy core protocol");
  run(
    "deploy",
    "npx",
    ["hardhat", "run", "script/deploy.js", "--network", networkKey],
    4
  );

  // After deploy.js writes its artifact, locate it for the extensions step.
  const defaultArtifact = path.resolve(process.cwd(), `deployments/${networkKey}.json`);
  const artifactPath    = process.env.CORE_ARTIFACT || defaultArtifact;
  if (!fs.existsSync(artifactPath)) {
    console.warn(`\n\x1b[33m⚠ Core artifact not found at ${artifactPath}. Extensions step needs it.\x1b[0m`);
  }

  // ── 5. EXTENSIONS (FeeSplitter + StrategicReserve) ──────────────────
  if (process.env.SKIP_EXTENSIONS === "1") {
    step(5, "Extensions SKIPPED (SKIP_EXTENSIONS=1)");
  } else {
    step(5, "Deploy extensions (FeeSplitter + StrategicReserve)");
    process.env.CORE_ARTIFACT = artifactPath;
    run(
      "extensions",
      "npx",
      ["hardhat", "run", "script/deploy-extensions.js", "--network", networkKey],
      5
    );
  }

  // ── 6. SUMMARY ──────────────────────────────────────────────────────
  step(6, "Summary & next steps");
  const dt = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`Total elapsed: ${dt}s`);
  console.log("");
  console.log("Next steps (manual, in order):");
  console.log("");
  console.log("  a. Verify all contracts on the block explorer.");
  console.log("     The deploy artifacts include the exact `npx hardhat verify`");
  console.log("     command lines; run them now.");
  console.log("");
  console.log("  b. Cross-check the deployed addresses in:");
  console.log(`       ${artifactPath}`);
  console.log(`       ${path.dirname(artifactPath)}/${networkKey}.extensions.json`);
  console.log("");
  console.log("  c. Configure the LP custody decision EXPLICITLY before adding");
  console.log("     liquidity. Decide on RECOVERY_RECEIVER (multisig vs. vault");
  console.log("     vs. EOA-with-refund-script) — do not let this default.");
  console.log("");
  console.log("  d. Add liquidity via the bootstrap script of your choice,");
  console.log("     using the explicit RECOVERY_RECEIVER value.");
  console.log("");
  console.log("  e. After confirmed stability, point LiquidityManager.feeReceiver");
  console.log("     at the FeeSplitter address so V3 fees route to the new flow:");
  console.log("       POINT_LIQUIDITY_MANAGER=1 npx hardhat run script/deploy-extensions.js");
  console.log("     (or call setFeeReceiver from your multisig).");
  console.log("");
  console.log("  f. Lock the LP (LiquidityManager.lockUntil) ONCE you are satisfied.");
  console.log("");
  console.log("Launch script done.");
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
