// SPDX-License-Identifier: MIT
// Unit tests for the LiquidityManager (periphery/LiquidityManager.sol).

const { expect } = require("chai");
const { ethers } = require("hardhat");

const WAD = 10n ** 18n;
const FEE = 3000; // 0.30%
const DAY = 86_400;

async function blockTime() {
  return (await ethers.provider.getBlock("latest")).timestamp;
}

async function setup({ windowSec = 24 * 3600 } = {}) {
  const [deployer, governor, guardian, recovery, feeReceiver, attacker] =
    await ethers.getSigners();

  const NPM = await ethers.getContractFactory("MockNonfungiblePositionManager");
  const npm = await NPM.deploy();
  await npm.waitForDeployment();

  const ERC = await ethers.getContractFactory("MockERC20");
  const token0 = await ERC.deploy("Token0", "TK0", 18);
  const token1 = await ERC.deploy("Token1", "TK1", 18);
  await token0.waitForDeployment();
  await token1.waitForDeployment();

  const now = await blockTime();
  const mustLockBy = now + windowSec;

  const LM = await ethers.getContractFactory("LiquidityManager");
  const lm = await LM.deploy(
    await npm.getAddress(),
    await token0.getAddress(),
    await token1.getAddress(),
    FEE,
    governor.address,
    guardian.address,
    recovery.address,
    feeReceiver.address,
    mustLockBy,
  );
  await lm.waitForDeployment();

  // Mint test tokens
  await token0.mint(governor.address, 1_000_000n * WAD);
  await token1.mint(governor.address, 1_000_000n * WAD);

  return { deployer, governor, guardian, recovery, feeReceiver, attacker,
           npm, token0, token1, lm, mustLockBy };
}

async function fundAndSeed(s) {
  const { governor, lm, token0, token1 } = s;
  await token0.connect(governor).transfer(await lm.getAddress(), 100n * WAD);
  await token1.connect(governor).transfer(await lm.getAddress(), 100n * WAD);
  const deadline = (await blockTime()) + 3600;
  await lm.connect(governor).seed(-887220, 887220, 100n * WAD, 100n * WAD, 0, 0, deadline);
}

describe("LiquidityManager", () => {
  it("deploys with correct config", async () => {
    const s = await setup();
    expect(await s.lm.guardian()).to.eq(s.guardian.address);
    expect(await s.lm.recoveryReceiver()).to.eq(s.recovery.address);
    expect(await s.lm.feeReceiver()).to.eq(s.feeReceiver.address);
    expect(await s.lm.tokenId()).to.eq(0n);
    expect(await s.lm.lockedUntil()).to.eq(0n);
    expect(await s.lm.isLocked()).to.eq(false);
    expect(await s.lm.mustLockBy()).to.eq(BigInt(s.mustLockBy));
    expect(await s.lm.emergencyWindowOpen()).to.eq(true);
    expect(await s.lm.secondsUntilDeadline()).to.be.gt(0n);
  });

  it("constructor rejects past mustLockBy", async () => {
    const [, governor, guardian, recovery, feeReceiver] = await ethers.getSigners();
    const NPM = await ethers.getContractFactory("MockNonfungiblePositionManager");
    const npm = await NPM.deploy();
    const ERC = await ethers.getContractFactory("MockERC20");
    const t0 = await ERC.deploy("T0","T0",18);
    const t1 = await ERC.deploy("T1","T1",18);
    const LM = await ethers.getContractFactory("LiquidityManager");
    const past = (await blockTime()) - 1;
    await expect(LM.deploy(
      await npm.getAddress(), await t0.getAddress(), await t1.getAddress(),
      FEE, governor.address, guardian.address, recovery.address, feeReceiver.address,
      past,
    )).to.be.revertedWithCustomError(LM, "InvalidEmergencyWindow");
  });

  it("constructor rejects mustLockBy > 7 days in future", async () => {
    const [, governor, guardian, recovery, feeReceiver] = await ethers.getSigners();
    const NPM = await ethers.getContractFactory("MockNonfungiblePositionManager");
    const npm = await NPM.deploy();
    const ERC = await ethers.getContractFactory("MockERC20");
    const t0 = await ERC.deploy("T0","T0",18);
    const t1 = await ERC.deploy("T1","T1",18);
    const LM = await ethers.getContractFactory("LiquidityManager");
    const tooLong = (await blockTime()) + 8 * DAY;
    await expect(LM.deploy(
      await npm.getAddress(), await t0.getAddress(), await t1.getAddress(),
      FEE, governor.address, guardian.address, recovery.address, feeReceiver.address,
      tooLong,
    )).to.be.revertedWithCustomError(LM, "InvalidEmergencyWindow");
  });

  it("seed: creates V3 position; tokenId stored; liquidity matches", async () => {
    const s = await setup();
    await fundAndSeed(s);
    expect(await s.lm.tokenId()).to.be.gt(0n);
    expect(await s.lm.positionLiquidity()).to.eq(100n * WAD);
  });

  it("seed: reverts on second call", async () => {
    const s = await setup();
    await fundAndSeed(s);
    await s.token0.connect(s.governor).transfer(await s.lm.getAddress(), 10n * WAD);
    await s.token1.connect(s.governor).transfer(await s.lm.getAddress(), 10n * WAD);
    const deadline = (await blockTime()) + 3600;
    await expect(
      s.lm.connect(s.governor).seed(-887220, 887220, 10n * WAD, 10n * WAD, 0, 0, deadline),
    ).to.be.revertedWithCustomError(s.lm, "AlreadySeeded");
  });

  it("increase: adds liquidity (allowed even after lock)", async () => {
    const s = await setup();
    await fundAndSeed(s);
    await s.token0.connect(s.governor).transfer(await s.lm.getAddress(), 50n * WAD);
    await s.token1.connect(s.governor).transfer(await s.lm.getAddress(), 50n * WAD);
    const deadline = (await blockTime()) + 3600;
    await s.lm.connect(s.governor).increase(50n * WAD, 50n * WAD, 0, 0, deadline);
    expect(await s.lm.positionLiquidity()).to.eq(150n * WAD);
  });

  it("guardian can emergencyRemove while unlocked → funds go to recovery", async () => {
    const s = await setup();
    await fundAndSeed(s);
    const deadline = (await blockTime()) + 3600;

    expect(await s.token0.balanceOf(s.recovery.address)).to.eq(0n);
    await s.lm.connect(s.guardian).emergencyRemoveLiquidity(0, 0, deadline);

    expect(await s.token0.balanceOf(s.recovery.address)).to.be.gt(0n);
    expect(await s.token1.balanceOf(s.recovery.address)).to.be.gt(0n);
    expect(await s.lm.positionLiquidity()).to.eq(0n);
  });

  it("owner (governor) can also emergencyRemove while unlocked", async () => {
    const s = await setup();
    await fundAndSeed(s);
    const deadline = (await blockTime()) + 3600;
    await s.lm.connect(s.governor).emergencyRemoveLiquidity(0, 0, deadline);
    expect(await s.token0.balanceOf(s.recovery.address)).to.be.gt(0n);
  });

  it("non-guardian / non-owner cannot emergencyRemove", async () => {
    const s = await setup();
    await fundAndSeed(s);
    const deadline = (await blockTime()) + 3600;
    await expect(
      s.lm.connect(s.attacker).emergencyRemoveLiquidity(0, 0, deadline),
    ).to.be.revertedWithCustomError(s.lm, "NotGuardian");
  });

  it("emergencyRemove reverts after mustLockBy deadline (auto-expires)", async () => {
    const s = await setup({ windowSec: 60 });
    await fundAndSeed(s);
    // Fast-forward past the window
    await ethers.provider.send("evm_increaseTime", [120]);
    await ethers.provider.send("evm_mine", []);
    expect(await s.lm.emergencyWindowOpen()).to.eq(false);
    expect(await s.lm.secondsUntilDeadline()).to.eq(0n);
    const deadline = (await blockTime()) + 3600;
    await expect(
      s.lm.connect(s.guardian).emergencyRemoveLiquidity(0, 0, deadline),
    ).to.be.revertedWithCustomError(s.lm, "EmergencyWindowExpired");
    await expect(
      s.lm.connect(s.governor).emergencyRemoveLiquidity(0, 0, deadline),
    ).to.be.revertedWithCustomError(s.lm, "EmergencyWindowExpired");
  });

  it("lockUntil: rejects past timestamps", async () => {
    const s = await setup();
    await fundAndSeed(s);
    const now = await blockTime();
    await expect(s.lm.connect(s.governor).lockUntil(now)).to.be.revertedWithCustomError(s.lm, "InvalidLockTime");
  });

  it("after lockUntil: emergencyRemove reverts even for guardian/owner", async () => {
    const s = await setup();
    await fundAndSeed(s);
    const now = await blockTime();
    const unlock = now + 365 * DAY;
    await s.lm.connect(s.governor).lockUntil(unlock);

    expect(await s.lm.isLocked()).to.eq(true);

    const deadline = (await blockTime()) + 3600;
    await expect(
      s.lm.connect(s.guardian).emergencyRemoveLiquidity(0, 0, deadline),
    ).to.be.revertedWithCustomError(s.lm, "Locked_");
    await expect(
      s.lm.connect(s.governor).emergencyRemoveLiquidity(0, 0, deadline),
    ).to.be.revertedWithCustomError(s.lm, "Locked_");
  });

  it("lockUntil cannot be called twice (must redeploy to re-lock)", async () => {
    const s = await setup();
    await fundAndSeed(s);
    const now = await blockTime();
    await s.lm.connect(s.governor).lockUntil(now + 100);
    await expect(
      s.lm.connect(s.governor).lockUntil(now + 1000),
    ).to.be.revertedWithCustomError(s.lm, "AlreadyLocked");
  });

  it("recoverAfterUnlock: works only after lockedUntil timestamp", async () => {
    const s = await setup();
    await fundAndSeed(s);
    const now = await blockTime();
    await s.lm.connect(s.governor).lockUntil(now + 100);

    const deadline = (await blockTime()) + 7200;
    await expect(
      s.lm.connect(s.governor).recoverAfterUnlock(s.recovery.address, 0, 0, deadline),
    ).to.be.revertedWithCustomError(s.lm, "LockNotExpired");

    // Advance past unlock
    await ethers.provider.send("evm_increaseTime", [200]);
    await ethers.provider.send("evm_mine", []);

    const deadline2 = (await blockTime()) + 7200;
    await s.lm.connect(s.governor).recoverAfterUnlock(s.recovery.address, 0, 0, deadline2);
    expect(await s.token0.balanceOf(s.recovery.address)).to.be.gt(0n);
    expect(await s.lm.positionLiquidity()).to.eq(0n);
  });

  it("collectFees: anyone can poke; funds go to feeReceiver", async () => {
    const s = await setup();
    await fundAndSeed(s);

    // Mock fee accrual via the test helper.
    await s.npm.accrueFees(await s.lm.tokenId(), 5n * WAD, 7n * WAD);

    expect(await s.token0.balanceOf(s.feeReceiver.address)).to.eq(0n);
    await s.lm.connect(s.attacker).collectFees(); // permissionless
    expect(await s.token0.balanceOf(s.feeReceiver.address)).to.eq(5n * WAD);
    expect(await s.token1.balanceOf(s.feeReceiver.address)).to.eq(7n * WAD);
  });

  it("collectFees works even when locked", async () => {
    const s = await setup();
    await fundAndSeed(s);
    const now = await blockTime();
    await s.lm.connect(s.governor).lockUntil(now + 365 * DAY);

    await s.npm.accrueFees(await s.lm.tokenId(), 1n * WAD, 1n * WAD);
    await s.lm.connect(s.attacker).collectFees();
    expect(await s.token0.balanceOf(s.feeReceiver.address)).to.eq(1n * WAD);
  });

  it("recoveryReceiver is immutable: no setter exists", async () => {
    const s = await setup();
    // The setter was removed by design; calling it should fail at the ABI level.
    expect((s.lm.interface).fragments.find((f) => f.name === "setRecoveryReceiver"))
      .to.eq(undefined);
  });

  it("admin setters: guardian/feeReceiver rotation (onlyOwner)", async () => {
    const s = await setup();
    const newG = s.attacker.address;
    await s.lm.connect(s.governor).setGuardian(newG);
    expect(await s.lm.guardian()).to.eq(newG);

    await s.lm.connect(s.governor).setFeeReceiver(newG);
    expect(await s.lm.feeReceiver()).to.eq(newG);

    // non-owner blocked
    await expect(s.lm.connect(s.attacker).setGuardian(s.attacker.address)).to.be.reverted;
  });
});
