// SPDX-License-Identifier: MIT
//
// Hardhat deploy script for the ETHR / ETHX protocol.
//
// Usage:
//   npx hardhat run script/deploy.js --network mainnet
//   npx hardhat run script/deploy.js --network base
//   npx hardhat run script/deploy.js --network baseSepolia
//   npx hardhat run script/deploy.js   (defaults to in-process hardhat node)
//
// Env vars (read from .env via hardhat-toolbox):
//   PRIVATE_KEY            deployer key for the target network
//   ETHERSCAN_API_KEY      optional; triggers auto-verify if set
//   AUTO_POST_DEPLOY=1     if set AND the deployer == governor, the script
//                          will execute the post-deploy actions
//                          (whitelist Issuer, add adapter, etc).
//
// External addresses live in `script/addresses.js`. Edit before running.

const fs   = require("fs");
const path = require("path");
const { ethers, network, run } = require("hardhat");
const ADDR = require("./addresses");

const WAD = 10n ** 18n;

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log("Deployer:", deployer.address);
  console.log("Network: ", network.name);

  const chainCfg = ADDR[network.name];
  if (!chainCfg) {
    throw new Error(`No external addresses configured for network "${network.name}". ` +
                    `Edit script/addresses.js`);
  }
  console.log("Using external addresses:", chainCfg);

  // ---- Sub-deployers ------------------------------------------------------
  console.log("\n[1/5] Deploying sub-deployers …");
  const [ETHXDep, TDep, EDep, SDep, EngDep, SupDep] = await Promise.all([
    ethers.getContractFactory("ETHXDeployer"),
    ethers.getContractFactory("TreasuryDeployer"),
    ethers.getContractFactory("ETHRDeployer"),
    ethers.getContractFactory("SETHRDeployer"),
    ethers.getContractFactory("EngineDeployer"),
    ethers.getContractFactory("SupportDeployer"),
  ]);

  const ethxDep     = await ETHXDep.deploy();     await ethxDep.waitForDeployment();
  const treasuryDep = await TDep.deploy();        await treasuryDep.waitForDeployment();
  const ethrDep     = await EDep.deploy();        await ethrDep.waitForDeployment();
  const sethrDep    = await SDep.deploy();        await sethrDep.waitForDeployment();
  const engineDep   = await EngDep.deploy();      await engineDep.waitForDeployment();
  const supportDep  = await SupDep.deploy();      await supportDep.waitForDeployment();

  const subDeployers = {
    ETHXDeployer:     await ethxDep.getAddress(),
    TreasuryDeployer: await treasuryDep.getAddress(),
    ETHRDeployer:     await ethrDep.getAddress(),
    SETHRDeployer:    await sethrDep.getAddress(),
    EngineDeployer:   await engineDep.getAddress(),
    SupportDeployer:  await supportDep.getAddress(),
  };
  console.log(subDeployers);

  // ---- ProtocolFactory ----------------------------------------------------
  console.log("\n[2/5] Deploying ProtocolFactory …");
  const PF = await ethers.getContractFactory("ProtocolFactory");
  const pf = await PF.deploy(
    subDeployers.ETHXDeployer,
    subDeployers.TreasuryDeployer,
    subDeployers.ETHRDeployer,
    subDeployers.SETHRDeployer,
    subDeployers.EngineDeployer,
    subDeployers.SupportDeployer,
  );
  await pf.waitForDeployment();
  const pfAddr = await pf.getAddress();
  console.log("  ProtocolFactory:", pfAddr);

  // ---- Build deploy params ------------------------------------------------
  const params = {
    ethxName:   "ETHX",
    ethxSymbol: "ETHX",
    ethrName:   "ETHR",
    ethrSymbol: "ETHR",
    sEthrName:  "Staked ETHR",
    sEthrSymbol:"sETHR",

    governor:        chainCfg.governor,
    guardian:        chainCfg.guardian,
    perfFeeReceiver: chainCfg.perfFeeReceiver,

    weth:           chainCfg.weth,
    aaveV3Pool:     chainCfg.aaveV3Pool,
    ethUsdFeed:     chainCfg.ethUsdFeed,
    swapRouter:     chainCfg.swapRouter,
    bufferReserve:  chainCfg.bufferReserve,

    pegEpochLength:     86_400n,        // 1 day
    initialDividendBps: 350,            // 3.5%
    atmEpochLength:     86_400n,        // 1 day
    atmEpochIssueCap:   10_000n * WAD,  // 10k ETHX/day
    sethrCooldown:      7n * 86_400n,   // 7d
    sethrVesting:       14n * 86_400n,  // 14d
    bufferTargetMonths: 6,

    ethxInitialHolders: chainCfg.ethxInitialHolders,
    ethxInitialAmounts: chainCfg.ethxInitialAmounts.map((x) => BigInt(x)),
  };

  // ---- Fire factory.deploy() ----------------------------------------------
  console.log("\n[3/5] Calling ProtocolFactory.deploy() …");
  const tx = await pf.deploy(params);
  const receipt = await tx.wait();
  const evt = receipt.logs
    .map((l) => { try { return pf.interface.parseLog(l); } catch { return null; } })
    .find((p) => p && p.name === "Deployed");
  if (!evt) throw new Error("Deployed event not emitted");
  const d = evt.args.d;
  console.log("  Core modules deployed:");
  console.log("    ETHX:            ", d.ethx);
  console.log("    Treasury:        ", d.treasury);
  console.log("    ETHR:            ", d.ethr);
  console.log("    sETHR:           ", d.sETHR);
  console.log("    YieldDistributor:", d.yieldDistributor);
  console.log("    PegController:   ", d.pegController);
  console.log("    JuniorATM:       ", d.juniorATM);
  console.log("    NAVOracle:       ", d.navOracle);
  console.log("    Buffer:          ", d.buffer);
  console.log("    AaveV3Adapter:   ", d.aaveAdapter);

  // ---- Periphery: Issuer + ETHXStaking + ETHXZapper + LiquidityManager ----
  console.log("\n[4/5] Deploying periphery (Issuer + ETHXStaking + ETHXZapper + LiquidityManager) …");

  const Issuer = await ethers.getContractFactory("Issuer");
  const issuer = await Issuer.deploy(chainCfg.weth, d.ethr, d.sETHR, chainCfg.governor);
  await issuer.waitForDeployment();
  const issuerAddr = await issuer.getAddress();
  console.log("    Issuer:           ", issuerAddr);

  // ETHXStaking — Synthetix-style rewards vault for ETHX holders.
  // Rewards are paid in WETH funded by performance fees + ATM income.
  const ETHXStaking = await ethers.getContractFactory("ETHXStaking");
  const stakingDist = chainCfg.ethxStakingDistributor ?? chainCfg.governor;
  const stakingDur  = BigInt(chainCfg.ethxStakingRewardsDuration ?? 7 * 86_400);
  const staking = await ETHXStaking.deploy(
    d.ethx,
    chainCfg.weth,
    chainCfg.governor,
    stakingDist,
    stakingDur,
  );
  await staking.waitForDeployment();
  const stakingAddr = await staking.getAddress();
  console.log("    ETHXStaking:      ", stakingAddr);

  // ETHXZapper — atomic UniV3 buy + stake. Requires the V3 pool to exist
  // *and* a configured swap router; skipped otherwise (deploy later).
  let zapperAddr = null;
  if (chainCfg.swapRouter) {
    const Zapper = await ethers.getContractFactory("ETHXZapper");
    const zapper = await Zapper.deploy(
      chainCfg.weth,
      d.ethx,
      chainCfg.swapRouter,
      stakingAddr,
      chainCfg.lpFeeTier ?? 3000,
      chainCfg.governor,
    );
    await zapper.waitForDeployment();
    zapperAddr = await zapper.getAddress();
    console.log("    ETHXZapper:       ", zapperAddr);
  } else {
    console.log("    ETHXZapper:        (skipped — no swapRouter in addresses.js)");
  }

  let lmAddr  = null;
  let lmMustLockBy = 0n;
  let lmRecoveryReceiver = null;
  if (chainCfg.nonfungiblePositionManager) {
    const LM = await ethers.getContractFactory("LiquidityManager");
    // token0 / token1 ordering required: lexicographic by address (Uniswap convention).
    const [t0, t1] = [d.ethx, chainCfg.weth].sort((a, b) => a.toLowerCase() < b.toLowerCase() ? -1 : 1);

    // Emergency window: hard bound, on-chain. Default 24h, configurable via
    // LP_EMERGENCY_WINDOW_SECONDS env var (or chainCfg.lpEmergencyWindowSeconds).
    // Hard cap inside the contract is 7 days.
    const windowSec = BigInt(
      process.env.LP_EMERGENCY_WINDOW_SECONDS
      ?? chainCfg.lpEmergencyWindowSeconds
      ?? 24 * 3600,
    );
    const nowSec = BigInt(Math.floor(Date.now() / 1000));
    lmMustLockBy = nowSec + windowSec;

    // Recovery destination: deployer EOA by default (user explicitly chose
    // this for fast-refund UX). Immutable in the contract — no setter.
    // Override only via addresses.js if you want to pin to a different
    // address (multisig, RefundVault, etc).
    lmRecoveryReceiver = chainCfg.lpRecoveryReceiver ?? deployer.address;

    console.log("    LiquidityManager config:");
    console.log("      recoveryReceiver:", lmRecoveryReceiver, "(immutable)");
    console.log("      mustLockBy:      ", new Date(Number(lmMustLockBy) * 1000).toISOString());
    console.log("      window:          ", `${Number(windowSec) / 3600}h`);

    const lm = await LM.deploy(
      chainCfg.nonfungiblePositionManager,
      t0,
      t1,
      chainCfg.lpFeeTier ?? 3000,            // 0.3% default
      chainCfg.governor,                     // owner
      chainCfg.guardian,                     // emergency
      lmRecoveryReceiver,                    // immutable recovery destination
      chainCfg.lpFeeReceiver ?? d.treasury,  // fees → Treasury by default
      lmMustLockBy,                          // hard emergency-window deadline
    );
    await lm.waitForDeployment();
    lmAddr = await lm.getAddress();
    console.log("    LiquidityManager: ", lmAddr);
  } else {
    console.log("    LiquidityManager:  (skipped — no nonfungiblePositionManager in addresses.js)");
  }

  // ---- Optional auto post-deploy ------------------------------------------
  const isDeployerGovernor =
    deployer.address.toLowerCase() === chainCfg.governor.toLowerCase();

  if (process.env.AUTO_POST_DEPLOY === "1" && isDeployerGovernor) {
    console.log("\n[4b/5] AUTO_POST_DEPLOY=1 and deployer==governor → executing setup tx …");
    const ETHR = await ethers.getContractAt("ETHR", d.ethr);
    const Treasury = await ethers.getContractAt("Treasury", d.treasury);

    console.log("  → ETHR.setWhitelist(Issuer)");
    await (await ETHR.setWhitelist(issuerAddr, true)).wait();
    console.log("  → ETHR.setWhitelist(YieldDistributor)");
    await (await ETHR.setWhitelist(d.yieldDistributor, true)).wait();
    console.log("  → Treasury.addAdapter(AaveV3Adapter, 10_000)");
    await (await Treasury.addAdapter(d.aaveAdapter, 10_000)).wait();
    console.log("  ✓ Post-deploy actions executed.");
  }

  // ---- Persist artifact ---------------------------------------------------
  console.log("\n[5/5] Persisting deployment artifact …");
  const deployment = {
    network:  network.name,
    deployer: deployer.address,
    governor: chainCfg.governor,
    guardian: chainCfg.guardian,
    txHash:   tx.hash,
    timestamp: new Date().toISOString(),
    factory:  pfAddr,
    addrs: {
      ETHX:             d.ethx,
      Treasury:         d.treasury,
      ETHR:             d.ethr,
      sETHR:            d.sETHR,
      YieldDistributor: d.yieldDistributor,
      PegController:    d.pegController,
      JuniorATM:        d.juniorATM,
      NAVOracle:        d.navOracle,
      Buffer:           d.buffer,
      AaveV3Adapter:    d.aaveAdapter,
      Issuer:           issuerAddr,
      ETHXStaking:      stakingAddr,
      ETHXZapper:       zapperAddr,
      LiquidityManager: lmAddr,
    },
    liquidityManager: lmAddr ? {
      recoveryReceiver: lmRecoveryReceiver,
      mustLockBy:       lmMustLockBy.toString(),
      mustLockByISO:    new Date(Number(lmMustLockBy) * 1000).toISOString(),
    } : null,
    subDeployers,
    external: chainCfg,
    params: {
      ...params,
      atmEpochIssueCap:   params.atmEpochIssueCap.toString(),
      pegEpochLength:     params.pegEpochLength.toString(),
      atmEpochLength:     params.atmEpochLength.toString(),
      sethrCooldown:      params.sethrCooldown.toString(),
      sethrVesting:       params.sethrVesting.toString(),
      ethxInitialAmounts: params.ethxInitialAmounts.map((x) => x.toString()),
    },
  };

  const outDir  = path.join(__dirname, "..", "deployments");
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir);
  const outPath = path.join(outDir, `${network.name}.json`);
  fs.writeFileSync(outPath, JSON.stringify(deployment, null, 2));
  console.log("  Written to", outPath);

  // ---- Auto verify (best effort) ------------------------------------------
  if (process.env.ETHERSCAN_API_KEY && network.name !== "hardhat" && network.name !== "localhost") {
    console.log("\n[verify] ETHERSCAN_API_KEY detected → triggering Etherscan verification …");
    const verify = async (address, constructorArgs) => {
      try {
        await run("verify:verify", { address, constructorArguments: constructorArgs });
        console.log("  ✓ verified", address);
      } catch (e) {
        console.log("  ⚠️  verify failed for", address, "—", e.message.split("\n")[0]);
      }
    };
    await verify(pfAddr, [
      subDeployers.ETHXDeployer, subDeployers.TreasuryDeployer,
      subDeployers.ETHRDeployer, subDeployers.SETHRDeployer,
      subDeployers.EngineDeployer, subDeployers.SupportDeployer,
    ]);
    // The protocol modules themselves were deployed by the sub-deployers via
    // CREATE; constructor args are encoded in their bytecode. Etherscan
    // verification of these is best done after the fact via the per-module
    // verify scripts (see script/verify.js).
    await verify(issuerAddr, [chainCfg.weth, d.ethr, d.sETHR, chainCfg.governor]);
    await verify(stakingAddr, [
      d.ethx, chainCfg.weth, chainCfg.governor, stakingDist, stakingDur,
    ]);
    if (zapperAddr) {
      await verify(zapperAddr, [
        chainCfg.weth, d.ethx, chainCfg.swapRouter,
        stakingAddr, chainCfg.lpFeeTier ?? 3000, chainCfg.governor,
      ]);
    }
    if (lmAddr) {
      const [t0, t1] = [d.ethx, chainCfg.weth].sort((a, b) => a.toLowerCase() < b.toLowerCase() ? -1 : 1);
      await verify(lmAddr, [
        chainCfg.nonfungiblePositionManager, t0, t1,
        chainCfg.lpFeeTier ?? 3000, chainCfg.governor, chainCfg.guardian,
        lmRecoveryReceiver,
        chainCfg.lpFeeReceiver ?? d.treasury,
        lmMustLockBy,
      ]);
    }
  }

  // ---- Post-deploy reminder ----------------------------------------------
  console.log(`
==================================================================
 ✅ Deployment complete.
==================================================================`);

  if (!isDeployerGovernor) {
    console.log(`
 The deployer is NOT the governor — the following actions must
 be executed by the governor multisig (${chainCfg.governor}):

   1. ETHR.setWhitelist(${issuerAddr}, true)       // Issuer
   2. ETHR.setWhitelist(${d.yieldDistributor}, true) // YieldDistributor
   3. Treasury.addAdapter(${d.aaveAdapter}, 10_000)
   4. (after Uniswap V3 pool exists)
        NAVOracle.setEthxProvider(<UniV3 TWAP wrapper>)
        NAVOracle.setEthrProvider(<UniV3 TWAP wrapper>)
   5. Top up Buffer with USDC ≥ targetMonths of dividend.
   6. Fund ETHXStaking with WETH rewards and call
        ETHXStaking.notifyRewardAmount(amount)
      to begin the first epoch (distributor = ${stakingDist}).
   7. Send ETHX (junior float) + WETH to LiquidityManager,
      then call LiquidityManager.seed(...) with the desired
      initial price band (use script/bootstrap-liquidity.js).
   8. Monitor for the launch window. If something is wrong:
        LiquidityManager.emergencyRemoveLiquidity(...)  (guardian/owner)
        ETHX.pause()                                    (guardian)
   9. Once stable: LiquidityManager.lockUntil(<timestamp>).

 ⏱  Emergency window:
       deadline (mustLockBy): ${lmMustLockBy ? new Date(Number(lmMustLockBy) * 1000).toISOString() : "n/a"}
       After this timestamp, emergencyRemoveLiquidity reverts on-chain.
       recoveryReceiver (immutable): ${lmRecoveryReceiver ?? "n/a"}
       If emergency is invoked, the refund process to holders is in
       script/refund.js (run from the recoveryReceiver wallet).
==================================================================`);
  } else {
    console.log(`
 The deployer == governor; pass AUTO_POST_DEPLOY=1 to skip the
 manual step. If you didn't, run script/post-deploy.js next.
==================================================================`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
