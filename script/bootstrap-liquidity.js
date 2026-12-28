// SPDX-License-Identifier: MIT
//
// Bootstrap initial Uniswap V3 liquidity for ETHX/WETH via the
// LiquidityManager deployed by script/deploy.js.
//
// Usage:
//   ETHX_AMOUNT=100000          # ETHX wei (in WAD units, so 100k = 100000e18 → set INITIAL_ETHX_HUMAN below instead)
//   WETH_AMOUNT=30              # WETH (human, will be ×1e18)
//   INITIAL_PRICE_USD=1.00      # implied ETHX/USD start price (informational only;
//                               #   actual implied price comes from amounts ratio)
//   TICK_LOWER=-887220          # full range default
//   TICK_UPPER=887220
//
// IMPORTANT:
//   This script ONLY works if you ran script/deploy.js first and have
//   deployments/<network>.json with `LiquidityManager` populated. It also
//   requires that the deployer holds the ETHX float to seed and the WETH
//   counterparty, OR that the governor multisig executes the same calls
//   manually if the deployer is not the governor.

const fs = require("fs");
const path = require("path");
const { ethers, network } = require("hardhat");

const WAD = 10n ** 18n;

function parseHuman(amountStr, decimals = 18) {
  // accepts "1.5" or "100000" — returns BigInt scaled to `decimals`
  return ethers.parseUnits(String(amountStr), decimals);
}

async function main() {
  const [signer] = await ethers.getSigners();
  console.log("Signer:", signer.address);
  console.log("Network:", network.name);

  const depPath = path.join(__dirname, "..", "deployments", `${network.name}.json`);
  if (!fs.existsSync(depPath)) {
    throw new Error(`deployments/${network.name}.json not found — run script/deploy.js first`);
  }
  const dep = JSON.parse(fs.readFileSync(depPath, "utf8"));
  if (!dep.addrs.LiquidityManager) throw new Error("LiquidityManager not deployed for this network");

  const lm = await ethers.getContractAt("LiquidityManager", dep.addrs.LiquidityManager);
  const ethx = await ethers.getContractAt("ETHX", dep.addrs.ETHX);
  const weth = await ethers.getContractAt("IERC20", dep.external.weth);

  // ---- Inputs -------------------------------------------------------------
  const ethxHuman = process.env.INITIAL_ETHX_HUMAN ?? "100000"; // 100k ETHX float
  const wethHuman = process.env.INITIAL_WETH_HUMAN ?? "30";     // ~30 WETH counterparty
  const tickLower = Number(process.env.TICK_LOWER ?? -887220);
  const tickUpper = Number(process.env.TICK_UPPER ?? 887220);
  const minAmountSlippageBps = Number(process.env.MIN_AMOUNT_SLIPPAGE_BPS ?? 100); // 1% default

  const ethxAmt = parseHuman(ethxHuman);
  const wethAmt = parseHuman(wethHuman);
  const ethxMin = ethxAmt - (ethxAmt * BigInt(minAmountSlippageBps)) / 10_000n;
  const wethMin = wethAmt - (wethAmt * BigInt(minAmountSlippageBps)) / 10_000n;

  console.log("Seeding LiquidityManager", dep.addrs.LiquidityManager);
  console.log("  ETHX:", ethxHuman, "(min", ethers.formatEther(ethxMin), ")");
  console.log("  WETH:", wethHuman, "(min", ethers.formatEther(wethMin), ")");
  console.log("  range: tick", tickLower, "→", tickUpper);

  // ---- Funding step -------------------------------------------------------
  // Signer must already hold the ETHX and WETH. Transfer them in.
  const ethxBal = await ethx.balanceOf(signer.address);
  const wethBal = await weth.balanceOf(signer.address);
  if (ethxBal < ethxAmt) throw new Error(`Signer holds only ${ethers.formatEther(ethxBal)} ETHX, needs ${ethxHuman}`);
  if (wethBal < wethAmt) throw new Error(`Signer holds only ${ethers.formatEther(wethBal)} WETH, needs ${wethHuman}`);

  console.log("Transferring funds to LiquidityManager …");
  await (await ethx.transfer(dep.addrs.LiquidityManager, ethxAmt)).wait();
  await (await weth.transfer(dep.addrs.LiquidityManager, wethAmt)).wait();
  console.log("  ✓ funds in place");

  // ---- Determine seed parameter order --------------------------------------
  // LiquidityManager has fixed (token0, token1) based on lexicographic order.
  const token0 = await lm.token0();
  const isEthxToken0 = token0.toLowerCase() === dep.addrs.ETHX.toLowerCase();
  const a0Desired = isEthxToken0 ? ethxAmt : wethAmt;
  const a1Desired = isEthxToken0 ? wethAmt : ethxAmt;
  const a0Min     = isEthxToken0 ? ethxMin : wethMin;
  const a1Min     = isEthxToken0 ? wethMin : ethxMin;

  const deadline = Math.floor(Date.now() / 1000) + 1800;
  console.log("Calling LiquidityManager.seed() …");
  const tx = await lm.seed(tickLower, tickUpper, a0Desired, a1Desired, a0Min, a1Min, deadline);
  const receipt = await tx.wait();

  // Parse Seeded event
  const seededEvt = receipt.logs
    .map((l) => { try { return lm.interface.parseLog(l); } catch { return null; } })
    .find((p) => p && p.name === "Seeded");
  if (seededEvt) {
    console.log("\n✓ Position seeded!");
    console.log("  tokenId:    ", seededEvt.args.tokenId.toString());
    console.log("  liquidity:  ", seededEvt.args.liquidity.toString());
    console.log("  amount0:    ", ethers.formatEther(seededEvt.args.amount0), isEthxToken0 ? "ETHX" : "WETH");
    console.log("  amount1:    ", ethers.formatEther(seededEvt.args.amount1), isEthxToken0 ? "WETH" : "ETHX");
  } else {
    console.log("\n✓ Seed tx mined (txHash:", tx.hash, ") but Seeded event not parsed — verify on explorer.");
  }

  console.log(`
==================================================================
 Liquidity is LIVE. Trades against ETHX/WETH can occur from now.

 EMERGENCY PATH (while unlocked):
   guardian/governor → LiquidityManager.emergencyRemoveLiquidity()
   Funds will route to the recoveryReceiver
   (${await lm.recoveryReceiver()}).

 LOCK PATH (when satisfied):
   governor → LiquidityManager.lockUntil(<unix timestamp>)
   After lock, NO removal is possible until that timestamp.
==================================================================
  `);
}

main().catch((e) => { console.error(e); process.exit(1); });
