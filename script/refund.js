// SPDX-License-Identifier: MIT
//
// Emergency refund script.
//
// Use case: governor has called `LiquidityManager.emergencyRemoveLiquidity()`.
// The underlying tokens (ETHX + WETH) are now sitting at the
// recoveryReceiver address (typically the deployer EOA — see deploy.js).
//
// This script takes a JSON file describing how much WETH each holder is
// owed and transfers it from the recoveryReceiver wallet. Every transaction
// is logged to `refunds/<timestamp>.json` and to stdout so the refund is
// auditable on-chain AND off-chain.
//
// Usage:
//   HOLDERS_FILE=refund-input.json \
//   DRY_RUN=1 \
//   npx hardhat run script/refund.js --network base
//
//   (drop DRY_RUN to broadcast)
//
// Input file format (refund-input.json):
//   {
//     "snapshotBlock": 12345678,
//     "lpRemovalTx":   "0x...",
//     "totalDueWeth":  "10.500000000000000000",
//     "holders": [
//       { "address": "0xabc...", "wethDue": "1.234567" },
//       { "address": "0xdef...", "wethDue": "0.890123" }
//     ]
//   }
//
// Output file (refunds/<timestamp>.json):
//   {
//     "network":      "base",
//     "executedAt":   "2026-06-23T...",
//     "executedBy":   "0xdeadbeef...",        // signer address
//     "snapshotBlock": 12345678,
//     "lpRemovalTx":   "0x...",
//     "totalSent":    "10.500000000000000000",
//     "transfers": [
//       { "address": "0xabc...", "wethDue": "1.234567", "txHash": "0x...",
//         "status": "ok" },
//       ...
//     ]
//   }

const fs   = require("fs");
const path = require("path");
const { ethers, network } = require("hardhat");

async function main() {
  const [signer] = await ethers.getSigners();
  const holdersFile = process.env.HOLDERS_FILE;
  const dryRun      = process.env.DRY_RUN === "1";

  if (!holdersFile) {
    throw new Error("HOLDERS_FILE env var required");
  }
  if (!fs.existsSync(holdersFile)) {
    throw new Error(`HOLDERS_FILE not found: ${holdersFile}`);
  }

  const input = JSON.parse(fs.readFileSync(holdersFile, "utf8"));
  if (!input.holders || !Array.isArray(input.holders) || input.holders.length === 0) {
    throw new Error("Input file must contain a non-empty `holders` array");
  }

  // Load chain-specific WETH address.
  const ADDR = require("./addresses");
  const chainCfg = ADDR[network.name];
  if (!chainCfg) throw new Error(`No addresses configured for network ${network.name}`);
  const wethAddr = chainCfg.weth;
  const weth = await ethers.getContractAt(
    ["function transfer(address to, uint256 amount) external returns (bool)",
     "function balanceOf(address a) external view returns (uint256)",
     "function withdraw(uint256) external"],
    wethAddr,
  );

  // Sanity: signer balance covers total due.
  const totalDue = input.holders.reduce(
    (acc, h) => acc + ethers.parseEther(h.wethDue),
    0n,
  );
  const sigBal = await weth.balanceOf(signer.address);
  console.log("Network:           ", network.name);
  console.log("Signer:            ", signer.address);
  console.log("Holders to refund: ", input.holders.length);
  console.log("Total WETH due:    ", ethers.formatEther(totalDue));
  console.log("Signer WETH bal:   ", ethers.formatEther(sigBal));
  console.log("Mode:              ", dryRun ? "DRY-RUN (no broadcast)" : "BROADCAST");

  if (sigBal < totalDue) {
    throw new Error(
      `Insufficient WETH balance on signer. Have ${ethers.formatEther(sigBal)}, ` +
      `need ${ethers.formatEther(totalDue)}. If the recovery sweep included ETHX, ` +
      `swap or refund ETHX separately before running this script.`,
    );
  }

  const transfers = [];
  let totalSent = 0n;
  for (let i = 0; i < input.holders.length; i++) {
    const h = input.holders[i];
    const amount = ethers.parseEther(h.wethDue);
    if (!ethers.isAddress(h.address)) {
      console.log(`  [${i}] SKIP invalid address: ${h.address}`);
      transfers.push({ address: h.address, wethDue: h.wethDue, status: "skipped-invalid-address" });
      continue;
    }
    if (amount === 0n) {
      transfers.push({ address: h.address, wethDue: h.wethDue, status: "skipped-zero" });
      continue;
    }

    if (dryRun) {
      console.log(`  [${i}] DRY  ${h.address}  →  ${h.wethDue} WETH`);
      transfers.push({ address: h.address, wethDue: h.wethDue, status: "dry-run" });
      continue;
    }

    try {
      const tx = await weth.transfer(h.address, amount);
      const rcpt = await tx.wait();
      totalSent += amount;
      console.log(`  [${i}] OK   ${h.address}  →  ${h.wethDue} WETH  tx=${rcpt.hash}`);
      transfers.push({
        address: h.address, wethDue: h.wethDue, txHash: rcpt.hash, status: "ok",
      });
    } catch (e) {
      console.log(`  [${i}] FAIL ${h.address}  →  ${h.wethDue}  reason: ${e.message.split("\n")[0]}`);
      transfers.push({
        address: h.address, wethDue: h.wethDue, status: "failed", error: e.message.split("\n")[0],
      });
    }
  }

  // Persist a transparent refund log.
  const outDir  = path.join(__dirname, "..", "refunds");
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir);
  const ts = new Date().toISOString().replace(/[:.]/g, "-");
  const outPath = path.join(outDir, `${network.name}-${ts}.json`);
  fs.writeFileSync(outPath, JSON.stringify({
    network:       network.name,
    executedAt:    new Date().toISOString(),
    executedBy:    signer.address,
    dryRun,
    snapshotBlock: input.snapshotBlock ?? null,
    lpRemovalTx:   input.lpRemovalTx ?? null,
    totalDue:      ethers.formatEther(totalDue),
    totalSent:     ethers.formatEther(totalSent),
    transfers,
  }, null, 2));
  console.log("\nRefund log written to", outPath);

  // Surface a summary at the end so it's visible in CI logs.
  const ok      = transfers.filter((t) => t.status === "ok").length;
  const failed  = transfers.filter((t) => t.status === "failed").length;
  const skipped = transfers.length - ok - failed;
  console.log("\nSummary: ok=%d  failed=%d  skipped=%d  total=%d", ok, failed, skipped, transfers.length);

  if (failed > 0 && !dryRun) {
    console.log("\n⚠️  Some transfers failed. Inspect the log and re-run with a corrected");
    console.log("   input file excluding the OK rows, OR investigate the failed addresses");
    console.log("   manually before re-broadcasting.");
    process.exit(2);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
