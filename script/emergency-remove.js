// SPDX-License-Identifier: MIT
//
// ⛑  EMERGENCY BUTTON — full halt.
//
// One command. Pulls 100% of the Uniswap V3 liquidity back to the deployer
// (recoveryReceiver) so trading stops, and (by default) pauses the Issuer and
// the Zapper so no user entrypoint keeps running on a buggy protocol.
//
//   npx hardhat run script/emergency-remove.js --network mainnet
//
// What it does, in order:
//   1. emergencyRemoveLiquidity(0,0,deadline)  -> ALL LP tokens (ETHX+WETH+
//      uncollected fees) go to recoveryReceiver = deployer EOA. amount*Min=0
//      on purpose: this is an emergency, we accept any price and guarantee the
//      pull lands. Removing liquidity halts pool trading (swaps revert / hit
//      catastrophic slippage with ~0 liquidity).
//   2. Issuer.pause()   (unless LIQUIDITY_ONLY=1)  -> stops ETH->ETHR->sETHR.
//   3. ETHXZapper.pause() (unless LIQUIDITY_ONLY=1) -> stops ETH->ETHX->stake.
//
// It does NOT pause ETHXStaking: stakers must remain able to unstake/claim.
//
// Env:
//   LIQUIDITY_ONLY=1   only pull liquidity, skip the pauses (fastest, 1 tx)
//   PRIORITY_GWEI=5    optional priority-fee bump so the tx lands fast
//   DEADLINE_SECS=600  tx deadline window (default 10 min)
//
// Preconditions (the script checks and fails fast with a clear message):
//   - position is seeded, NOT locked, and still inside the emergency window
//     (block.timestamp < mustLockBy). After mustLockBy the primitive is dead.
//   - signer is the LiquidityManager owner or guardian (the deployer is both).
//
// After this runs, funds are at the deployer. Do the pro-rata refund with
// script/refund.js (see docs/EMERGENCY.md).

const fs   = require("fs");
const path = require("path");
const { ethers, network } = require("hardhat");

function load(net) {
  const p = path.join(__dirname, "..", "deployments", `${net}.json`);
  if (!fs.existsSync(p)) throw new Error(`deployments/${net}.json not found — nothing deployed on ${net}`);
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

function overrides() {
  const o = {};
  if (process.env.PRIORITY_GWEI) {
    const gwei = ethers.parseUnits(process.env.PRIORITY_GWEI, "gwei");
    o.maxPriorityFeePerGas = gwei;
  }
  return o;
}

async function main() {
  const t0 = Date.now();
  const d = load(network.name);
  const [signer] = await ethers.getSigners();
  const deadline = Math.floor(Date.now() / 1000) + Number(process.env.DEADLINE_SECS ?? 600);
  const liquidityOnly = process.env.LIQUIDITY_ONLY === "1";

  const lmAddr = d.addrs?.LiquidityManager;
  if (!lmAddr) throw new Error("No LiquidityManager in the deployment artifact");
  const lm = await ethers.getContractAt("LiquidityManager", lmAddr);

  const ethxAddr = d.addrs?.ETHX;
  const wethAddr = d.external?.weth;
  const erc20 = (a) => new ethers.Contract(a, ["function balanceOf(address) view returns (uint256)", "function symbol() view returns (string)"], ethers.provider);

  console.log("\n⛑  ================= EMERGENCY FULL HALT =================");
  console.log(`network: ${network.name}   signer: ${signer.address}`);

  // ---- Read + print status --------------------------------------------------
  const [tokenId, locked, lockedUntil, mustLockBy, recovery, owner, guardian, liq] = await Promise.all([
    lm.tokenId(), lm.isLocked(), lm.lockedUntil(), lm.mustLockBy(),
    lm.recoveryReceiver(), lm.owner(), lm.guardian(), lm.positionLiquidity(),
  ]);
  const now = Math.floor(Date.now() / 1000);
  console.log(`tokenId:          ${tokenId}`);
  console.log(`positionLiquidity:${liq}`);
  console.log(`recoveryReceiver: ${recovery}  ${recovery.toLowerCase() === signer.address.toLowerCase() ? "(= signer ✓)" : ""}`);
  console.log(`locked:           ${locked}${lockedUntil > 0n ? " until " + new Date(Number(lockedUntil)*1000).toISOString() : ""}`);
  console.log(`mustLockBy:       ${new Date(Number(mustLockBy)*1000).toISOString()}  (${((Number(mustLockBy)-now)/3600).toFixed(1)}h left)`);

  // ---- Guard rails ----------------------------------------------------------
  if (tokenId === 0n) throw new Error("Position not seeded — nothing to remove.");
  if (locked) throw new Error(`LP is LOCKED until ${new Date(Number(lockedUntil)*1000).toISOString()} — emergencyRemove is disabled. (After unlock use recoverAfterUnlock.)`);
  if (BigInt(now) >= mustLockBy) throw new Error(`Emergency window EXPIRED at ${new Date(Number(mustLockBy)*1000).toISOString()} — emergencyRemove is permanently dead on-chain.`);
  const isAuth = signer.address.toLowerCase() === owner.toLowerCase() || signer.address.toLowerCase() === guardian.toLowerCase();
  if (!isAuth) throw new Error(`Signer ${signer.address} is neither owner (${owner}) nor guardian (${guardian}).`);

  // ---- Snapshot balances before --------------------------------------------
  let ethxBefore = 0n, wethBefore = 0n;
  if (ethxAddr) ethxBefore = await erc20(ethxAddr).balanceOf(recovery).catch(() => 0n);
  if (wethAddr) wethBefore = await erc20(wethAddr).balanceOf(recovery).catch(() => 0n);

  // ---- 1. PULL ALL LIQUIDITY -----------------------------------------------
  console.log(`\n[1] emergencyRemoveLiquidity(0,0) → ${recovery} …`);
  const tx1 = await lm.emergencyRemoveLiquidity(0, 0, deadline, overrides());
  console.log(`    tx: ${tx1.hash}`);
  const r1 = await tx1.wait();
  console.log(`    ✓ mined in block ${r1.blockNumber}`);

  // ---- Confirm funds landed -------------------------------------------------
  let ethxAfter = ethxBefore, wethAfter = wethBefore;
  if (ethxAddr) ethxAfter = await erc20(ethxAddr).balanceOf(recovery).catch(() => ethxBefore);
  if (wethAddr) wethAfter = await erc20(wethAddr).balanceOf(recovery).catch(() => wethBefore);
  console.log(`    recovered to deployer:  +${ethers.formatEther(ethxAfter - ethxBefore)} ETHX   +${ethers.formatEther(wethAfter - wethBefore)} WETH`);

  // ---- 2/3. PAUSE ENTRYPOINTS ----------------------------------------------
  if (!liquidityOnly) {
    for (const [name, key] of [["Issuer", "Issuer"], ["ETHXZapper", "ETHXZapper"]]) {
      const addr = d.addrs?.[key];
      if (!addr) { console.log(`[pause] ${name}: not deployed, skip`); continue; }
      try {
        const c = await ethers.getContractAt(name, addr);
        if (await c.paused()) { console.log(`[pause] ${name} already paused`); continue; }
        console.log(`[pause] ${name}.pause() …`);
        const tx = await c.pause(overrides());
        await tx.wait();
        console.log(`    ✓ ${name} paused (${tx.hash})`);
      } catch (e) {
        console.warn(`    ! could not pause ${name}: ${(e.message||String(e)).split("\n")[0]}`);
      }
    }
  } else {
    console.log("[pause] skipped (LIQUIDITY_ONLY=1)");
  }

  console.log(`\n✅ TRADING HALTED. Liquidity is back at the deployer ${recovery}.`);
  console.log(`   Elapsed ${(Date.now()-t0)/1000}s. Next: run the pro-rata refund (script/refund.js, see docs/EMERGENCY.md).`);
}

main().catch((e) => { console.error("\n✗ EMERGENCY SCRIPT FAILED:\n" + (e.message || e)); process.exit(1); });
