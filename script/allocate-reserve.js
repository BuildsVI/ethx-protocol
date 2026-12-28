// SPDX-License-Identifier: MIT
//
// allocate-reserve.js
//
// Transfers the 500,000,000 ETHX StrategicReserve allocation from the deployer
// to the deployed StrategicReserve. This is the "second 50%" of the 1B genesis
// supply (the first 50% is the LP seed). It MUST run AFTER
// script/deploy-extensions.js has deployed the StrategicReserve (its address
// does not exist before that).
//
// Genesis mints the full 1B to the deployer (ETHX has no post-finalize mint
// path and the reserve doesn't exist at core-deploy time), so this plain ERC20
// transfer is how the reserve gets funded. See script/addresses.js.
//
// Usage:
//   NETWORK_KEY=mainnet npx hardhat run script/allocate-reserve.js --network mainnet
//
// Env:
//   RESERVE_ETHX_AMOUNT   optional override (wei). Defaults to
//                         addresses.js -> <net>.ethxStrategicReserveAmount.
//
// Safe to re-run: if the reserve already holds >= the target amount, it does
// nothing.

const fs   = require("fs");
const path = require("path");
const { ethers, network } = require("hardhat");
const ADDR = require("./addresses");

async function main() {
  const [signer] = await ethers.getSigners();
  console.log("Signer: ", signer.address);
  console.log("Network:", network.name);

  const chainCfg = ADDR[network.name];
  if (!chainCfg) throw new Error(`No addresses.js config for "${network.name}"`);

  // ---- Locate the deployed ETHX + StrategicReserve ------------------------
  const corePath = path.join(__dirname, "..", "deployments", `${network.name}.json`);
  const extPath  = path.join(__dirname, "..", "deployments", `${network.name}.extensions.json`);
  if (!fs.existsSync(corePath)) throw new Error(`Missing ${corePath} — run script/deploy.js first`);
  if (!fs.existsSync(extPath))  throw new Error(`Missing ${extPath} — run script/deploy-extensions.js first`);

  const core = JSON.parse(fs.readFileSync(corePath, "utf8"));
  const ext  = JSON.parse(fs.readFileSync(extPath, "utf8"));

  const ethxAddr    = core.addrs?.ETHX;
  const reserveAddr = ext.contracts?.strategicReserve;
  if (!ethxAddr)    throw new Error("ETHX address not found in core artifact");
  if (!reserveAddr) throw new Error("strategicReserve address not found in extensions artifact");

  // ---- Amount -------------------------------------------------------------
  const amount = BigInt(
    process.env.RESERVE_ETHX_AMOUNT ||
    chainCfg.ethxStrategicReserveAmount ||
    "0"
  );
  if (amount === 0n) {
    throw new Error("No reserve allocation amount (set ethxStrategicReserveAmount in addresses.js or RESERVE_ETHX_AMOUNT)");
  }

  const ethx = await ethers.getContractAt("ETHX", ethxAddr);

  console.log(`\nStrategicReserve: ${reserveAddr}`);
  console.log(`ETHX:             ${ethxAddr}`);
  console.log(`Target allocation: ${ethers.formatEther(amount)} ETHX`);

  // ---- Idempotency: skip if already funded --------------------------------
  const already = await ethx.balanceOf(reserveAddr);
  if (already >= amount) {
    console.log(`\n✓ Reserve already holds ${ethers.formatEther(already)} ETHX (>= target). Nothing to do.`);
    return;
  }
  const toSend = amount - already;

  // ---- Balance check ------------------------------------------------------
  const bal = await ethx.balanceOf(signer.address);
  console.log(`Signer ETHX balance: ${ethers.formatEther(bal)}`);
  console.log(`Reserve currently holds: ${ethers.formatEther(already)} ETHX; sending ${ethers.formatEther(toSend)} more.`);
  if (bal < toSend) {
    throw new Error(`Signer holds ${ethers.formatEther(bal)} ETHX but needs ${ethers.formatEther(toSend)}. ` +
      `Make sure you have NOT already used the reserve allocation for the LP seed.`);
  }

  // ---- Transfer -----------------------------------------------------------
  console.log(`\nTransferring ${ethers.formatEther(toSend)} ETHX → StrategicReserve …`);
  const tx = await ethx.transfer(reserveAddr, toSend);
  console.log(`  tx: ${tx.hash}`);
  await tx.wait();

  const after = await ethx.balanceOf(reserveAddr);
  console.log(`\n✓ Done. StrategicReserve now holds ${ethers.formatEther(after)} ETHX.`);
  if (after < amount) {
    console.warn(`⚠ Reserve balance ${ethers.formatEther(after)} is still below target ${ethers.formatEther(amount)} — check for other transfers.`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
