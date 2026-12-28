/* eslint-disable no-console */
/**
 * deploy-extensions.js
 *
 * Standalone deploy script for the two protocol extensions added in v1.0:
 *   - FeeSplitter:     routes WETH from Uniswap V3 LP fees to ETHXStaking +
 *                      StrategicReserve, no operator trust.
 *   - StrategicReserve: immutable, governor-timelocked reserve modelled on
 *                      the MSTR/STRC pattern.
 *
 * This script intentionally does NOT modify the core deploy.js. Run it AFTER
 * the core protocol is deployed. It reads addresses from your existing
 * artifact file and wires the extensions in via constructor.
 *
 * Required env:
 *   NETWORK_KEY=baseSepolia          (matches keys used by script/addresses.js)
 *   CORE_ARTIFACT=./deployments/baseSepolia.json
 *   GOVERNOR=0x...                   (multisig recommended)
 *   STAKING_BPS=7000                 (70% of fees to staking, 30% to reserve)
 *   MIN_DISTRIBUTE_WEI=1000000000000000   (0.001 WETH default minimum)
 *   RESERVE_EXEC_DELAY=172800        (48h default, must be >= 86400)
 *   RESERVE_GRACE=604800             (7d default)
 *   RESERVE_CAP_BPS=1000             (10% default, hard cap per single execute)
 *
 * Optional env:
 *   DRY_RUN=1                        (compute config, log, do not deploy)
 *   POINT_LIQUIDITY_MANAGER=1        (after deploy, call LM.setFeeReceiver(FeeSplitter))
 *   EXTENSION_ARTIFACT=./deployments/baseSepolia.extensions.json (override path)
 */

const fs       = require("fs");
const path     = require("path");
const hre      = require("hardhat");
const { ethers } = hre;
require("dotenv").config({ quiet: true });

function need(name) {
  const v = process.env[name];
  if (!v) {
    console.error(`Missing required env: ${name}`);
    process.exit(1);
  }
  return v;
}
function envInt(name, def) {
  const v = process.env[name];
  if (v === undefined || v === "") return def;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`Env ${name} is not a number`);
  return n;
}
function envBool(name) {
  const v = (process.env[name] || "").toLowerCase();
  return v === "1" || v === "true" || v === "yes";
}

async function main() {
  const networkKey      = need("NETWORK_KEY");
  const coreArtifactPath = need("CORE_ARTIFACT");
  const governor        = need("GOVERNOR");
  const stakingBps      = envInt("STAKING_BPS", 6_000);          // 60% staking
  const opsBps          = envInt("OPS_BPS",     1_500);          // 15% ops
  const opsDest         = need("OPS_DEST");                       // ops wallet
  const minDistribute   = BigInt(process.env.MIN_DISTRIBUTE_WEI || "1000000000000000");
  const execDelay       = envInt("RESERVE_EXEC_DELAY", 2 * 24 * 60 * 60);
  const grace           = envInt("RESERVE_GRACE",       7 * 24 * 60 * 60);
  const capBps          = envInt("RESERVE_CAP_BPS",     1_000);
  const dryRun          = envBool("DRY_RUN");
  const pointLM         = envBool("POINT_LIQUIDITY_MANAGER");

  // Validate sanely so a misconfigured caller doesn't get past the gate.
  if (!ethers.isAddress(governor)) throw new Error(`GOVERNOR is not a valid address: ${governor}`);
  if (!ethers.isAddress(opsDest))  throw new Error(`OPS_DEST is not a valid address: ${opsDest}`);
  if (stakingBps + opsBps > 10_000) throw new Error("STAKING_BPS + OPS_BPS must be <= 10000");
  if (execDelay < 86_400)  throw new Error("RESERVE_EXEC_DELAY must be >= 24h (86400)");
  if (execDelay > 14 * 86_400) throw new Error("RESERVE_EXEC_DELAY must be <= 14 days");
  if (grace    < 3_600)    throw new Error("RESERVE_GRACE must be >= 1h");
  if (grace    > 30 * 86_400) throw new Error("RESERVE_GRACE must be <= 30 days");
  if (capBps   === 0 || capBps > 10_000) throw new Error("RESERVE_CAP_BPS must be in (0, 10000]");

  // Load the core artifact written by deploy.js so we can find WETH, ETHX,
  // ETHXStaking, LiquidityManager.
  const artifactAbs = path.resolve(coreArtifactPath);
  if (!fs.existsSync(artifactAbs)) {
    throw new Error(`Core artifact not found at ${artifactAbs}`);
  }
  const core = JSON.parse(fs.readFileSync(artifactAbs, "utf8"));

  // Pull the needed addresses. deploy.js writes contract addresses under
  // `addrs.*` and the external integration map under `external.*`; prefer
  // those, then fall back to older/variant shapes.
  const weth = core.external?.weth || core.addrs?.WETH || core.weth || core.WETH || core.addresses?.weth;
  const ethx = core.addrs?.ETHX || core.ethx || core.ETHX || core.addresses?.ethx;
  const ethxStaking = core.addrs?.ETHXStaking || core.ethxStaking || core.ETHXStaking || core.addresses?.ethxStaking;
  const liquidityManager = core.addrs?.LiquidityManager
    || (typeof core.liquidityManager === "string" ? core.liquidityManager : core.liquidityManager?.address)
    || core.LiquidityManager
    || core.addresses?.liquidityManager;

  if (!weth || !ethxStaking) {
    throw new Error("Core artifact missing weth or ethxStaking address");
  }
  if (pointLM && !liquidityManager) {
    throw new Error("POINT_LIQUIDITY_MANAGER=1 but liquidityManager not in core artifact");
  }

  const [signer] = await ethers.getSigners();
  const chainId  = (await ethers.provider.getNetwork()).chainId;

  console.log("");
  console.log("┌─ deploy-extensions ───────────────────────────────────────");
  console.log(`│ network:           ${networkKey} (chainId ${chainId})`);
  console.log(`│ signer:            ${signer.address}`);
  console.log(`│ governor:          ${governor}`);
  console.log(`│ weth:              ${weth}`);
  console.log(`│ ethx:              ${ethx ?? "(not set — secondaryAsset will be zero)"}`);
  console.log(`│ ethxStaking:       ${ethxStaking}`);
  console.log(`│ liquidityManager:  ${liquidityManager ?? "(none)"}`);
  console.log(`│ stakingBps:        ${stakingBps} (${stakingBps/100}%)`);
  console.log(`│ opsBps:            ${opsBps} (${opsBps/100}%)`);
  console.log(`│ reserveBps:        ${10000-stakingBps-opsBps} (${(10000-stakingBps-opsBps)/100}%)`);
  console.log(`│ opsDest:           ${opsDest}`);
  console.log(`│ minDistribute:     ${ethers.formatEther(minDistribute)} WETH`);
  console.log(`│ reserve delay:     ${execDelay}s (${(execDelay/3600).toFixed(1)}h)`);
  console.log(`│ reserve grace:     ${grace}s (${(grace/3600).toFixed(1)}h)`);
  console.log(`│ reserve cap:       ${capBps} bps (${capBps/100}% per execute)`);
  console.log(`│ dry run:           ${dryRun}`);
  console.log(`│ point LM:          ${pointLM}`);
  console.log("└───────────────────────────────────────────────────────────");
  console.log("");

  if (dryRun) {
    console.log("DRY_RUN=1 — exiting without deploying.");
    process.exit(0);
  }

  // 1. Deploy StrategicReserve first (FeeSplitter wires its address).
  console.log("Deploying StrategicReserve…");
  const Reserve = await ethers.getContractFactory("StrategicReserve");
  const reserve = await Reserve.deploy(governor, execDelay, grace, capBps);
  await reserve.waitForDeployment();
  const reserveAddr = await reserve.getAddress();
  console.log(`  → StrategicReserve: ${reserveAddr}`);

  // 2. Deploy FeeSplitter pointing at ETHXStaking + StrategicReserve.
  //    The FeeSplitter constructor cross-checks that ETHXStaking.rewardsToken() == WETH.
  console.log("Deploying FeeSplitter…");
  const Splitter = await ethers.getContractFactory("FeeSplitter");
  const splitter = await Splitter.deploy(
    weth,
    ethx ?? ethers.ZeroAddress,
    ethxStaking,
    opsDest,
    reserveAddr,
    stakingBps,
    opsBps,
    minDistribute
  );
  await splitter.waitForDeployment();
  const splitterAddr = await splitter.getAddress();
  console.log(`  → FeeSplitter:      ${splitterAddr}`);

  // 2b. Wire the FeeSplitter as the ETHXStaking distributor. Without this,
  //     FeeSplitter.distribute() -> ETHXStaking.notifyRewardAmount() reverts
  //     (notify is gated to distributor|owner). setDistributor is onlyOwner.
  try {
    const stakingAbi = [
      "function distributor() view returns (address)",
      "function owner() view returns (address)",
      "function setDistributor(address) external",
    ];
    const staking = new ethers.Contract(ethxStaking, stakingAbi, signer);
    const stakingOwner = await staking.owner();
    if (stakingOwner.toLowerCase() !== signer.address.toLowerCase()) {
      console.warn(`  ! Signer is not ETHXStaking owner (${stakingOwner}).`);
      console.warn(`  ! Have the owner run: ETHXStaking(${ethxStaking}).setDistributor(${splitterAddr})`);
    } else {
      const cur = await staking.distributor();
      if (cur.toLowerCase() === splitterAddr.toLowerCase()) {
        console.log("  ETHXStaking.distributor already = FeeSplitter");
      } else {
        console.log("  Setting ETHXStaking.distributor → FeeSplitter …");
        const dtx = await staking.setDistributor(splitterAddr);
        console.log(`  tx: ${dtx.hash}`);
        await dtx.wait();
        console.log(`  distributor now: ${await staking.distributor()}`);
      }
    }
  } catch (e) {
    console.warn("  ! Could not set ETHXStaking distributor:", (e.message || String(e)).split("\n")[0]);
    console.warn(`  ! Run manually: ETHXStaking(${ethxStaking}).setDistributor(${splitterAddr})`);
  }

  // 3. Optionally wire LiquidityManager.feeReceiver → FeeSplitter.
  //    This is the step that converts collected V3 fees into the new flow.
  if (pointLM) {
    console.log(`Pointing LiquidityManager.feeReceiver → FeeSplitter…`);
    const lmAbi = [
      "function setFeeReceiver(address r) external",
      "function feeReceiver() view returns (address)",
      "function owner() view returns (address)",
    ];
    const lm = new ethers.Contract(liquidityManager, lmAbi, signer);
    const owner = await lm.owner();
    if (owner.toLowerCase() !== signer.address.toLowerCase()) {
      console.warn(`  ! Signer (${signer.address}) is not LiquidityManager owner (${owner}).`);
      console.warn(`  ! Skipping setFeeReceiver. Have the owner run it manually:`);
      console.warn(`      LiquidityManager(${liquidityManager}).setFeeReceiver(${splitterAddr})`);
    } else {
      const tx = await lm.setFeeReceiver(splitterAddr);
      console.log(`  tx: ${tx.hash}`);
      await tx.wait();
      const after = await lm.feeReceiver();
      console.log(`  feeReceiver now: ${after}`);
    }
  }

  // 4. Write extension artifact next to the core artifact so other tooling
  //    (UI, monitoring) can pick the addresses up automatically.
  const extPath = process.env.EXTENSION_ARTIFACT
    ?? path.join(path.dirname(artifactAbs), `${networkKey}.extensions.json`);
  const extArtifact = {
    network: networkKey,
    chainId: Number(chainId),
    deployedAt: new Date().toISOString(),
    deployer: signer.address,
    governor,
    contracts: {
      strategicReserve: reserveAddr,
      feeSplitter: splitterAddr,
    },
    config: {
      stakingBps,
      opsBps,
      reserveBps: 10_000 - stakingBps - opsBps,
      opsDest,
      minDistributeWei: minDistribute.toString(),
      reserveExecutionDelaySeconds: execDelay,
      reserveGraceSeconds: grace,
      reserveCapBps: capBps,
    },
    references: {
      weth, ethx, ethxStaking, liquidityManager,
      coreArtifact: artifactAbs,
    },
  };
  fs.mkdirSync(path.dirname(extPath), { recursive: true });
  fs.writeFileSync(extPath, JSON.stringify(extArtifact, null, 2));
  console.log(`\nWrote extension artifact: ${extPath}`);

  // 5. Verification reminder.
  console.log("\nVerify on the explorer:");
  console.log(`  npx hardhat verify --network ${networkKey} ${reserveAddr} ${governor} ${execDelay} ${grace} ${capBps}`);
  console.log(`  npx hardhat verify --network ${networkKey} ${splitterAddr} ${weth} ${ethx ?? ethers.ZeroAddress} ${ethxStaking} ${opsDest} ${reserveAddr} ${stakingBps} ${opsBps} ${minDistribute}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
