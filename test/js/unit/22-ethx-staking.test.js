// SPDX-License-Identifier: MIT
// Unit tests for ETHXStaking (periphery/ETHXStaking.sol).

const { expect } = require("chai");
const { ethers } = require("hardhat");

const WAD = 10n ** 18n;
const REWARD_DURATION = 7n * 86_400n;

async function setup() {
  const [deployer, owner, distributor, alice, bob, carol] = await ethers.getSigners();
  const ERC = await ethers.getContractFactory("MockERC20");
  const ethx   = await ERC.deploy("ETHX", "ETHX", 18); await ethx.waitForDeployment();
  const weth   = await ERC.deploy("WETH", "WETH", 18); await weth.waitForDeployment();

  const ETHXStaking = await ethers.getContractFactory("ETHXStaking");
  const staking = await ETHXStaking.deploy(
    await ethx.getAddress(),
    await weth.getAddress(),
    owner.address,
    distributor.address,
    REWARD_DURATION,
  );
  await staking.waitForDeployment();

  // Seed users with ETHX and distributor with WETH
  for (const u of [alice, bob, carol]) {
    await ethx.mint(u.address, 1_000n * WAD);
    await ethx.connect(u).approve(await staking.getAddress(), ethers.MaxUint256);
  }
  await weth.mint(distributor.address, 1_000n * WAD);

  return { deployer, owner, distributor, alice, bob, carol, ethx, weth, staking };
}

describe("ETHXStaking", () => {
  it("deploys with correct config", async () => {
    const s = await setup();
    expect(await s.staking.stakingToken()).to.eq(await s.ethx.getAddress());
    expect(await s.staking.rewardToken()).to.eq(await s.weth.getAddress());
    expect(await s.staking.distributor()).to.eq(s.distributor.address);
    expect(await s.staking.rewardsDuration()).to.eq(REWARD_DURATION);
    expect(await s.staking.name()).to.eq("Staked ETHX");
    expect(await s.staking.symbol()).to.eq("sETHX");
  });

  it("stake / unstake: 1:1 receipt", async () => {
    const s = await setup();
    await s.staking.connect(s.alice).stake(100n * WAD);
    expect(await s.staking.balanceOf(s.alice.address)).to.eq(100n * WAD);
    expect(await s.ethx.balanceOf(await s.staking.getAddress())).to.eq(100n * WAD);

    await s.staking.connect(s.alice).unstake(40n * WAD);
    expect(await s.staking.balanceOf(s.alice.address)).to.eq(60n * WAD);
    expect(await s.ethx.balanceOf(s.alice.address)).to.eq(940n * WAD); // 1000 - 100 + 40
  });

  it("sETHX is non-transferable", async () => {
    const s = await setup();
    await s.staking.connect(s.alice).stake(50n * WAD);
    await expect(s.staking.connect(s.alice).transfer(s.bob.address, 1n * WAD)).to.be.reverted;
  });

  it("notifyRewardAmount: distributor must pre-transfer rewards", async () => {
    const s = await setup();
    await s.staking.connect(s.alice).stake(100n * WAD);

    // Distributor transfers WETH first, then notifies
    await s.weth.connect(s.distributor).transfer(await s.staking.getAddress(), 7n * WAD);
    await s.staking.connect(s.distributor).notifyRewardAmount(7n * WAD);

    const rate = await s.staking.rewardRate();
    expect(rate).to.be.gt(0n);
    expect(rate * REWARD_DURATION).to.be.lte(7n * WAD); // honors RewardTooHigh guard
  });

  it("notifyRewardAmount: reverts if not enough balance (anti-phantom)", async () => {
    const s = await setup();
    await s.staking.connect(s.alice).stake(10n * WAD);
    // No WETH transferred → notify with phantom amount should revert
    await expect(
      s.staking.connect(s.distributor).notifyRewardAmount(1n * WAD),
    ).to.be.revertedWithCustomError(s.staking, "RewardTooHigh");
  });

  it("only distributor or owner can notifyRewardAmount", async () => {
    const s = await setup();
    await s.weth.mint(s.alice.address, 100n * WAD);
    await s.weth.connect(s.alice).transfer(await s.staking.getAddress(), 1n * WAD);

    await expect(
      s.staking.connect(s.alice).notifyRewardAmount(1n * WAD),
    ).to.be.revertedWithCustomError(s.staking, "NotDistributor");
  });

  it("linear vesting: earned() grows over time, fully claimable after period", async () => {
    const s = await setup();
    await s.staking.connect(s.alice).stake(100n * WAD);

    const reward = 7n * WAD;
    await s.weth.connect(s.distributor).transfer(await s.staking.getAddress(), reward);
    await s.staking.connect(s.distributor).notifyRewardAmount(reward);

    // Half period
    await ethers.provider.send("evm_increaseTime", [Number(REWARD_DURATION) / 2]);
    await ethers.provider.send("evm_mine", []);
    const half = await s.staking.earned(s.alice.address);
    expect(half).to.be.gt((reward * 45n) / 100n); // ≥ 45%
    expect(half).to.be.lt((reward * 55n) / 100n); // ≤ 55%

    // Full period
    await ethers.provider.send("evm_increaseTime", [Number(REWARD_DURATION) / 2 + 60]);
    await ethers.provider.send("evm_mine", []);
    const full = await s.staking.earned(s.alice.address);
    expect(full).to.be.gte((reward * 99n) / 100n);
  });

  it("multi-user: rewards split pro-rata to stake", async () => {
    const s = await setup();
    await s.staking.connect(s.alice).stake(100n * WAD);
    await s.staking.connect(s.bob).stake(300n * WAD);

    const reward = 4n * WAD; // chosen for clean division
    await s.weth.connect(s.distributor).transfer(await s.staking.getAddress(), reward);
    await s.staking.connect(s.distributor).notifyRewardAmount(reward);

    await ethers.provider.send("evm_increaseTime", [Number(REWARD_DURATION) + 60]);
    await ethers.provider.send("evm_mine", []);

    const aliceEarned = await s.staking.earned(s.alice.address);
    const bobEarned   = await s.staking.earned(s.bob.address);
    // alice:bob = 100:300 = 1:3
    expect(bobEarned).to.be.gt(aliceEarned * 29n / 10n);
    expect(bobEarned).to.be.lt(aliceEarned * 31n / 10n);
  });

  it("claim() pays out WETH and zeros user reward", async () => {
    const s = await setup();
    await s.staking.connect(s.alice).stake(100n * WAD);

    const reward = 5n * WAD;
    await s.weth.connect(s.distributor).transfer(await s.staking.getAddress(), reward);
    await s.staking.connect(s.distributor).notifyRewardAmount(reward);

    await ethers.provider.send("evm_increaseTime", [Number(REWARD_DURATION) + 60]);
    await ethers.provider.send("evm_mine", []);

    const before = await s.weth.balanceOf(s.alice.address);
    await s.staking.connect(s.alice).claim();
    const after = await s.weth.balanceOf(s.alice.address);
    expect(after - before).to.be.gt(0n);
    expect(await s.staking.earned(s.alice.address)).to.eq(0n);
  });

  it("exit() unstakes all + claims rewards atomically", async () => {
    const s = await setup();
    await s.staking.connect(s.alice).stake(100n * WAD);

    const reward = 3n * WAD;
    await s.weth.connect(s.distributor).transfer(await s.staking.getAddress(), reward);
    await s.staking.connect(s.distributor).notifyRewardAmount(reward);

    await ethers.provider.send("evm_increaseTime", [Number(REWARD_DURATION) + 60]);
    await ethers.provider.send("evm_mine", []);

    await s.staking.connect(s.alice).exit();
    expect(await s.staking.balanceOf(s.alice.address)).to.eq(0n);
    expect(await s.ethx.balanceOf(s.alice.address)).to.eq(1_000n * WAD);
    expect(await s.weth.balanceOf(s.alice.address)).to.be.gt(0n);
  });

  it("stakeFor: zapper-style staking on behalf of user", async () => {
    const s = await setup();
    await s.ethx.mint(s.deployer.address, 50n * WAD);
    await s.ethx.connect(s.deployer).approve(await s.staking.getAddress(), 50n * WAD);
    await s.staking.connect(s.deployer).stakeFor(s.alice.address, 50n * WAD);
    expect(await s.staking.balanceOf(s.alice.address)).to.eq(50n * WAD);
  });

  it("setRewardsDuration: only while no active period", async () => {
    const s = await setup();
    await s.staking.connect(s.alice).stake(10n * WAD);

    // Start period
    await s.weth.connect(s.distributor).transfer(await s.staking.getAddress(), 1n * WAD);
    await s.staking.connect(s.distributor).notifyRewardAmount(1n * WAD);

    await expect(
      s.staking.connect(s.owner).setRewardsDuration(14n * 86_400n),
    ).to.be.revertedWithCustomError(s.staking, "PeriodActive");

    // After period
    await ethers.provider.send("evm_increaseTime", [Number(REWARD_DURATION) + 60]);
    await ethers.provider.send("evm_mine", []);
    await s.staking.connect(s.owner).setRewardsDuration(14n * 86_400n);
    expect(await s.staking.rewardsDuration()).to.eq(14n * 86_400n);
  });

  it("setDistributor: owner can rotate", async () => {
    const s = await setup();
    await s.staking.connect(s.owner).setDistributor(s.alice.address);
    expect(await s.staking.distributor()).to.eq(s.alice.address);
  });

  it("rescue: cannot drain committed rewards", async () => {
    const s = await setup();
    await s.staking.connect(s.alice).stake(10n * WAD);
    await s.weth.connect(s.distributor).transfer(await s.staking.getAddress(), 7n * WAD);
    await s.staking.connect(s.distributor).notifyRewardAmount(7n * WAD);

    // Trying to rescue more than uncommitted should revert
    await expect(
      s.staking.connect(s.owner).rescue(await s.weth.getAddress(), s.owner.address, 10n * WAD),
    ).to.be.revertedWithCustomError(s.staking, "RewardTooHigh");
  });

  it("rescue: blocks staking token entirely", async () => {
    const s = await setup();
    await s.staking.connect(s.alice).stake(10n * WAD);
    await expect(
      s.staking.connect(s.owner).rescue(await s.ethx.getAddress(), s.owner.address, 1n * WAD),
    ).to.be.revertedWithCustomError(s.staking, "ZeroAmount"); // sentinel for "blocked"
  });
});
