const { expect } = require("chai");
const { ethers } = require("hardhat");

// Integration test with the REAL ETHXStaking + StrategicReserve + FeeSplitter
// (no mock staking). Guards two production-wiring facts that the unit tests
// (which use a mock distributor) cannot see:
//
//   1. FeeSplitter's constructor calls stakingDest.rewardsToken(). The shipped
//      ETHXStaking exposes `rewardsToken()` as an alias of `rewardToken`, so
//      the deploy must NOT revert.
//   2. FeeSplitter.distribute() calls ETHXStaking.notifyRewardAmount(), which
//      is gated to distributor|owner. So the FeeSplitter must be set as the
//      staking distributor (deploy-extensions.js does this) or distribute()
//      reverts.

describe("FeeSplitter ↔ ETHXStaking integration (real contracts)", function () {
  let deployer, ops, reserveGov, staker;
  let weth, ethx, staking, reserve;

  const STAKING_BPS = 6000; // 60%
  const OPS_BPS     = 1500; // 15% (reserve 25%)
  const MIN_DIST    = ethers.parseEther("0.001");
  const DAY = 86400;

  async function deploySplitter() {
    const Splitter = await ethers.getContractFactory("FeeSplitter");
    return Splitter.deploy(
      await weth.getAddress(),
      await ethx.getAddress(),
      await staking.getAddress(),
      ops.address,
      await reserve.getAddress(),
      STAKING_BPS,
      OPS_BPS,
      MIN_DIST
    );
  }

  beforeEach(async function () {
    [deployer, ops, reserveGov, staker] = await ethers.getSigners();

    const MockERC20 = await ethers.getContractFactory("MockERC20");
    weth = await MockERC20.deploy("Wrapped Ether", "WETH", 18);
    ethx = await MockERC20.deploy("ETHX", "ETHX", 18);

    const Staking = await ethers.getContractFactory("ETHXStaking");
    staking = await Staking.deploy(
      await ethx.getAddress(),  // stakingToken
      await weth.getAddress(),  // rewardToken
      deployer.address,         // owner
      deployer.address,         // distributor (initial)
      7 * DAY
    );

    const Reserve = await ethers.getContractFactory("StrategicReserve");
    reserve = await Reserve.deploy(reserveGov.address, 2 * DAY, 7 * DAY, 1000);
  });

  it("rewardsToken() alias resolves to WETH so FeeSplitter deploys", async function () {
    expect(await staking.rewardsToken()).to.equal(await weth.getAddress());
    expect(await staking.rewardToken()).to.equal(await weth.getAddress());
    const splitter = await deploySplitter(); // ctor calls rewardsToken() — must not revert
    expect(await splitter.stakingDest()).to.equal(await staking.getAddress());
    expect(await splitter.opsDest()).to.equal(ops.address);
  });

  it("distribute() reverts until FeeSplitter is the distributor, then splits 60/15/25", async function () {
    const splitter = await deploySplitter();
    const splitterAddr = await splitter.getAddress();

    // A real staker so totalSupply > 0.
    await ethx.mint(staker.address, ethers.parseEther("100"));
    await ethx.connect(staker).approve(await staking.getAddress(), ethers.parseEther("100"));
    await staking.connect(staker).stake(ethers.parseEther("100"));

    // Before wiring: distribute() reverts inside notifyRewardAmount (atomic).
    await weth.mint(splitterAddr, ethers.parseEther("10"));
    await expect(splitter.distribute()).to.be.reverted;
    // Nothing moved.
    expect(await weth.balanceOf(splitterAddr)).to.equal(ethers.parseEther("10"));

    // deploy-extensions.js wires this:
    await staking.setDistributor(splitterAddr);

    const stakingAddr = await staking.getAddress();
    const reserveAddr = await reserve.getAddress();
    const opsBefore = await weth.balanceOf(ops.address);

    await expect(splitter.distribute()).to.emit(splitter, "Distributed");

    // 10 WETH -> 6 staking / 1.5 ops / 2.5 reserve
    expect(await weth.balanceOf(stakingAddr)).to.equal(ethers.parseEther("6"));
    expect((await weth.balanceOf(ops.address)) - opsBefore).to.equal(ethers.parseEther("1.5"));
    expect(await weth.balanceOf(reserveAddr)).to.equal(ethers.parseEther("2.5"));

    // notify advanced the reward period and set a positive rate.
    expect(await staking.periodFinish()).to.be.greaterThan(0n);
    expect(await staking.rewardRate()).to.be.greaterThan(0n);
  });
});
