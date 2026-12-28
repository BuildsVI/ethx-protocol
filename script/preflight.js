/* eslint-disable no-console */
/**
 * preflight.js
 *
 * Sanity-check the environment BEFORE any deploy or launch is run. Catches
 * the most common categories of pre-deploy failure:
 *
 *   1. Missing or malformed .env values
 *   2. RPC unreachable or wrong chain
 *   3. Deployer wallet underfunded
 *   4. RECOVERY_RECEIVER is an EOA (warned loudly, refused unless override)
 *   5. Required addresses (WETH, NPM, swap router) are present for the chain
 *   6. Hardhat compile succeeds
 *
 * Usage:
 *   NETWORK_KEY=baseSepolia node script/preflight.js
 *   NETWORK_KEY=base       npx hardhat run script/preflight.js --network base
 *
 * Exits non-zero on any blocking failure.
 */

const fs   = require("fs");
const path = require("path");
const hre  = require("hardhat");
const { ethers } = hre;
require("dotenv").config({ quiet: true });

const REQUIRED_ENV = [
  "NETWORK_KEY",
  "DEPLOYER_PRIVATE_KEY",
  "RPC_URL",
];

const OPTIONAL_BUT_WARNED = [
  "GOVERNOR",
  "LP_RECOVERY_RECEIVER",
  "LP_EMERGENCY_WINDOW_SECONDS",
  "FEE_SPLITTER_BPS",
  "RESERVE_EXEC_DELAY",
];

const MIN_BALANCE_WEI = ethers.parseEther("0.05"); // 0.05 ETH minimum

function bold(s)  { return `\x1b[1m${s}\x1b[0m`; }
function red(s)   { return `\x1b[31m${s}\x1b[0m`; }
function yellow(s){ return `\x1b[33m${s}\x1b[0m`; }
function green(s) { return `\x1b[32m${s}\x1b[0m`; }
function dim(s)   { return `\x1b[2m${s}\x1b[0m`; }

const results = [];
function pass(msg) { results.push({ ok: true, msg }); console.log(`  ${green("✓")} ${msg}`); }
function warn(msg) { results.push({ ok: true, warn: true, msg }); console.log(`  ${yellow("⚠")} ${msg}`); }
function fail(msg) { results.push({ ok: false, msg }); console.log(`  ${red("✗")} ${msg}`); }

async function isContract(provider, addr) {
  if (!addr || !ethers.isAddress(addr)) return false;
  const code = await provider.getCode(addr);
  return code && code !== "0x";
}

async function main() {
  console.log("");
  console.log(bold("┌─ Preflight ─────────────────────────────────────────"));
  console.log(bold(`│ ${new Date().toISOString()}`));
  console.log(bold("└─────────────────────────────────────────────────────"));

  // 1. Required env vars present.
  console.log("\n" + bold("1. Environment variables"));
  for (const k of REQUIRED_ENV) {
    if (k === "RPC_URL") {
      // hardhat.config.js resolves the provider from <NETWORK>_RPC_URL
      // (e.g. MAINNET_RPC_URL), so accept any of those as satisfying "an RPC
      // is configured". A bare RPC_URL is also fine.
      const nk = (process.env.NETWORK_KEY || "").toUpperCase();
      const rpc =
        process.env.RPC_URL ||
        process.env.MAINNET_RPC_URL ||
        process.env[`${nk}_RPC_URL`];
      if (rpc) pass(`RPC endpoint configured (RPC_URL / ${nk}_RPC_URL)`);
      else fail(`No RPC endpoint set (RPC_URL or ${nk}_RPC_URL / MAINNET_RPC_URL)`);
      continue;
    }
    if (process.env[k]) pass(`${k} is set`);
    else fail(`${k} is missing`);
  }
  for (const k of OPTIONAL_BUT_WARNED) {
    if (process.env[k]) pass(`${dim(k)} = ${process.env[k]}`);
    else warn(`${k} is not set (will use defaults — verify intent)`);
  }

  // 2. Network reachability + chainId sanity.
  console.log("\n" + bold("2. Network"));
  let net, blockNum;
  try {
    net = await ethers.provider.getNetwork();
    blockNum = await ethers.provider.getBlockNumber();
    pass(`RPC reachable; chainId = ${net.chainId}, head block = ${blockNum}`);
  } catch (e) {
    fail(`RPC unreachable: ${e.message}`);
  }

  // 3. Deployer wallet existence + balance.
  console.log("\n" + bold("3. Deployer wallet"));
  let signer, addr, bal;
  try {
    [signer] = await ethers.getSigners();
    addr = signer.address;
    bal  = await ethers.provider.getBalance(addr);
    pass(`address: ${addr}`);
    pass(`balance: ${ethers.formatEther(bal)} ETH`);
    if (bal < MIN_BALANCE_WEI) {
      fail(`balance below safe minimum (${ethers.formatEther(MIN_BALANCE_WEI)} ETH)`);
    }
  } catch (e) {
    fail(`Cannot derive deployer: ${e.message}`);
  }

  // 4. RECOVERY_RECEIVER analysis.
  console.log("\n" + bold("4. LP recovery receiver"));
  const lpRecv = process.env.LP_RECOVERY_RECEIVER;
  if (!lpRecv) {
    warn("LP_RECOVERY_RECEIVER not set. The deploy script will refuse to use the deployer EOA as a default. Set this explicitly to either:");
    warn("  - a multisig (Safe) address, or");
    warn("  - a deployed timelock / RefundVault contract.");
  } else if (!ethers.isAddress(lpRecv)) {
    fail(`LP_RECOVERY_RECEIVER is not a valid address: ${lpRecv}`);
  } else {
    pass(`address: ${lpRecv}`);
    const isC = await isContract(ethers.provider, lpRecv);
    const ackEoa = ["1", "true", "yes"].includes(
      (process.env.ALLOW_EOA_LP_RECOVERY || "").toLowerCase()
    );
    if (isC) {
      pass(`is a contract (good — bytecode present)`);
    } else if (lpRecv.toLowerCase() === addr?.toLowerCase()) {
      if (ackEoa) {
        warn(`LP_RECOVERY_RECEIVER == deployer EOA — ACKNOWLEDGED via ALLOW_EOA_LP_RECOVERY=1. This is the deliberate "deployer owns everything" model (Option C). LP custody sits on the deployer hot wallet during the emergency window; after mustLockBy it is permanently dead. See docs/GOVERNANCE.md.`);
      } else {
        fail(`LP_RECOVERY_RECEIVER == deployer EOA. This concentrates LP custody on the deployer's hot wallet. If this is intentional (deployer-owns-all model), set ALLOW_EOA_LP_RECOVERY=1 to acknowledge; otherwise use a multisig or vault contract.`);
      }
    } else {
      warn(`address has no bytecode (EOA). Acceptable ONLY if it is a known multisig that has not deployed yet. Confirm before proceeding.`);
    }
  }

  // 5. Required chain-specific external addresses (WETH, NPM, swap router).
  console.log("\n" + bold("5. Chain dependencies"));
  const addresses = (() => {
    try {
      const p = path.join(__dirname, "addresses.js");
      if (!fs.existsSync(p)) { fail(`script/addresses.js not found`); return null; }
      // eslint-disable-next-line import/no-dynamic-require, global-require
      return require(p);
    } catch (e) { fail(`addresses.js failed to load: ${e.message}`); return null; }
  })();

  const networkKey = process.env.NETWORK_KEY;
  let chainCfg = null;
  if (addresses && networkKey) {
    chainCfg = addresses[networkKey] || addresses.networks?.[networkKey] || null;
    if (!chainCfg) {
      fail(`No config in addresses.js for network "${networkKey}"`);
    } else {
      pass(`Loaded config for ${networkKey}`);
      for (const k of ["weth", "nonfungiblePositionManager"]) {
        const v = chainCfg[k];
        if (v && ethers.isAddress(v)) {
          const ok = await isContract(ethers.provider, v);
          if (ok) pass(`  ${k}: ${v} (contract ✓)`);
          else    fail(`  ${k}: ${v} has NO bytecode on this RPC`);
        } else {
          fail(`  ${k} missing or invalid`);
        }
      }
      if (chainCfg.swapRouter) {
        const ok = await isContract(ethers.provider, chainCfg.swapRouter);
        if (ok) pass(`  swapRouter: ${chainCfg.swapRouter} (contract ✓)`);
        else    warn(`  swapRouter set but no bytecode — ETHXZapper deploy will be skipped`);
      } else {
        warn(`  swapRouter not configured — ETHXZapper deploy will be skipped`);
      }
    }
  }

  // 6. Hardhat compile (cheap if cached).
  console.log("\n" + bold("6. Compile"));
  try {
    await hre.run("compile", { quiet: true });
    pass("hardhat compile succeeded");
  } catch (e) {
    fail(`hardhat compile failed: ${e.message}`);
  }

  // Summary
  console.log("");
  const failures = results.filter(r => !r.ok);
  const warnings = results.filter(r => r.ok && r.warn);
  console.log(bold(`Summary: ${results.filter(r => r.ok && !r.warn).length} ok, ${warnings.length} warnings, ${failures.length} failures`));

  if (failures.length > 0) {
    console.log(red("\nPreflight FAILED. Fix the above before running deploy."));
    process.exit(2);
  }
  if (warnings.length > 0) {
    console.log(yellow("\nPreflight passed with warnings. Review carefully before deploying."));
    process.exit(0);
  }
  console.log(green("\nPreflight clean. Safe to proceed."));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
