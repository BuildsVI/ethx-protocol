// SPDX-License-Identifier: MIT
//
// Emergency operations for the ETHR / ETHX protocol.
//
// Usage:
//   ACTION=remove-liquidity npx hardhat run script/emergency.js --network base
//   ACTION=pause-ethx       npx hardhat run script/emergency.js --network base
//   ACTION=pause-issuer     npx hardhat run script/emergency.js --network base
//   ACTION=disable-peg      npx hardhat run script/emergency.js --network base
//
// The signer must be the guardian or governor (depending on action).
// Always dry-run first with HARDHAT_LOG=1 npx hardhat node + a fork.

const fs   = require("fs");
const path = require("path");
const { ethers, network } = require("hardhat");

function load(net) {
  const p = path.join(__dirname, "..", "deployments", `${net}.json`);
  if (!fs.existsSync(p)) throw new Error(`deployments/${net}.json not found`);
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

async function removeLiquidity(d) {
  if (!d.addrs.LiquidityManager) throw new Error("No LiquidityManager deployed");
  const lm = await ethers.getContractAt("LiquidityManager", d.addrs.LiquidityManager);

  const locked = await lm.isLocked();
  if (locked) {
    const until = await lm.lockedUntil();
    throw new Error(`LP is LOCKED until ${new Date(Number(until) * 1000).toISOString()}. Cannot remove.`);
  }

  const slippageBps = Number(process.env.MIN_AMOUNT_SLIPPAGE_BPS ?? 500); // 5% default
  const liq = await lm.positionLiquidity();
  console.log("Position liquidity:", liq.toString());
  console.log("Removing ALL liquidity to recoveryReceiver", await lm.recoveryReceiver());

  // We don't have a perfect quote of expected out without an external Quoter,
  // so set min amounts to 0 with explicit consent via env var:
  if (process.env.ACCEPT_ZERO_SLIPPAGE_GUARD !== "1") {
    throw new Error(
      "ACCEPT_ZERO_SLIPPAGE_GUARD=1 required: this call uses amount0Min=amount1Min=0. " +
      "Set ACCEPT_ZERO_SLIPPAGE_GUARD=1 to confirm you accept that risk (no slippage guard).",
    );
  }
  const deadline = Math.floor(Date.now() / 1000) + 600;
  const tx = await lm.emergencyRemoveLiquidity(0, 0, deadline);
  const rcpt = await tx.wait();
  console.log("✓ removeLiquidity tx:", rcpt.hash);
}

async function pauseEthx(d) {
  const ethx = await ethers.getContractAt("ETHX", d.addrs.ETHX);
  // ETHX exposes guardian-callable pause(). Errors out if not guardian.
  const tx = await ethx.pause();
  const rcpt = await tx.wait();
  console.log("✓ ETHX paused tx:", rcpt.hash);
}

async function pauseIssuer(d) {
  if (!d.addrs.Issuer) throw new Error("No Issuer deployed");
  const issuer = await ethers.getContractAt("Issuer", d.addrs.Issuer);
  const tx = await issuer.pause();
  const rcpt = await tx.wait();
  console.log("✓ Issuer paused tx:", rcpt.hash);
}

async function disablePeg(d) {
  const peg = await ethers.getContractAt("PegController", d.addrs.PegController);
  // Specific to PegController API — adjust if needed.
  const tx = await peg.setEnabled(false);
  const rcpt = await tx.wait();
  console.log("✓ PegController disabled tx:", rcpt.hash);
}

async function main() {
  const action = process.env.ACTION;
  if (!action) {
    console.error("Set ACTION=remove-liquidity | pause-ethx | pause-issuer | disable-peg");
    process.exit(1);
  }
  const d = load(network.name);
  const [signer] = await ethers.getSigners();
  console.log("Network:", network.name, "| Signer:", signer.address, "| Action:", action);

  switch (action) {
    case "remove-liquidity": return removeLiquidity(d);
    case "pause-ethx":       return pauseEthx(d);
    case "pause-issuer":     return pauseIssuer(d);
    case "disable-peg":      return disablePeg(d);
    default:
      console.error("Unknown ACTION:", action);
      process.exit(1);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
