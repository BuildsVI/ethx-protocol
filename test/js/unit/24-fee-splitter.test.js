const { expect } = require("chai");
const { ethers } = require("hardhat");

// FeeSplitter unit tests.
// Uses test/mocks/MockERC20.sol for WETH/ETHX stand-ins and
// test/mocks/MockRewardsDistributor.sol for the staking destination, which
// records what FeeSplitter pushed and notified.
//
// FeeSplitter is the shipped 3-leg router:
//   constructor(feeAsset, secondaryAsset, stakingDest, opsDest, reserveDest,
//               stakingBps, opsBps, minDistribute)
// Reserve receives the remainder (10000 - stakingBps - opsBps).

describe("FeeSplitter", function () {
  let deployer, user, reserve, ops;
  let weth, ethx, splitter, staking;

  const STAKING_BPS = 6_000; // 60%
  const OPS_BPS      = 1_500; // 15%  (reserve = 25%)
  const MIN_DIST     = ethers.parseEther("0.001");

  before(async function () {
    [deployer, user, reserve, ops] = await ethers.getSigners();

    const MockERC20 = await ethers.getContractFactory("MockERC20");
    weth = await MockERC20.deploy("Wrapped Ether", "WETH", 18);
    ethx = await MockERC20.deploy("ETHX", "ETHX", 18);

    const StakingFactory = await ethers.getContractFactory("MockRewardsDistributor");
    staking = await StakingFactory.deploy(await weth.getAddress());
  });

  beforeEach(async function () {
    // Reset the staking mock's revert flag between tests.
    await staking.setShouldRevertOnNotify(false);

    // Fresh FeeSplitter per test so balances and observed state don't leak.
    const Splitter = await ethers.getContractFactory("FeeSplitter");
    splitter = await Splitter.deploy(
      await weth.getAddress(),
      await ethx.getAddress(),
      await staking.getAddress(),
      ops.address,                // opsDest
      reserve.address,            // reserveDest may be EOA for unit tests
      STAKING_BPS,                // 60% to staking
      OPS_BPS,                    // 15% to ops (25% to reserve)
      MIN_DIST                    // minDistribute
    );
  });

  describe("constructor", function () {
    it("rejects zero feeAsset", async function () {
      const Splitter = await ethers.getContractFactory("FeeSplitter");
      await expect(
        Splitter.deploy(
          ethers.ZeroAddress,
          await ethx.getAddress(),
          await staking.getAddress(),
          ops.address,
          reserve.address,
          STAKING_BPS,
          OPS_BPS,
          0
        )
      ).to.be.revertedWithCustomError(Splitter, "ZeroAddress");
    });

    it("rejects zero stakingDest", async function () {
      const Splitter = await ethers.getContractFactory("FeeSplitter");
      await expect(
        Splitter.deploy(
          await weth.getAddress(),
          await ethx.getAddress(),
          ethers.ZeroAddress,
          ops.address,
          reserve.address,
          STAKING_BPS,
          OPS_BPS,
          0
        )
      ).to.be.revertedWithCustomError(Splitter, "ZeroAddress");
    });

    it("rejects zero opsDest", async function () {
      const Splitter = await ethers.getContractFactory("FeeSplitter");
      await expect(
        Splitter.deploy(
          await weth.getAddress(),
          await ethx.getAddress(),
          await staking.getAddress(),
          ethers.ZeroAddress,
          reserve.address,
          STAKING_BPS,
          OPS_BPS,
          0
        )
      ).to.be.revertedWithCustomError(Splitter, "ZeroAddress");
    });

    it("rejects zero reserveDest", async function () {
      const Splitter = await ethers.getContractFactory("FeeSplitter");
      await expect(
        Splitter.deploy(
          await weth.getAddress(),
          await ethx.getAddress(),
          await staking.getAddress(),
          ops.address,
          ethers.ZeroAddress,
          STAKING_BPS,
          OPS_BPS,
          0
        )
      ).to.be.revertedWithCustomError(Splitter, "ZeroAddress");
    });

    it("rejects stakingBps + opsBps > 10000", async function () {
      const Splitter = await ethers.getContractFactory("FeeSplitter");
      await expect(
        Splitter.deploy(
          await weth.getAddress(),
          await ethx.getAddress(),
          await staking.getAddress(),
          ops.address,
          reserve.address,
          9_000,
          2_000, // 9000 + 2000 = 11000 > 10000
          0
        )
      ).to.be.revertedWithCustomError(Splitter, "InvalidBps");
    });

    it("rejects staking dest whose rewardsToken != feeAsset", async function () {
      const MockERC20 = await ethers.getContractFactory("MockERC20");
      const wrongToken = await MockERC20.deploy("Other", "OTH", 18);
      const StakingFactory = await ethers.getContractFactory("MockRewardsDistributor");
      const badStaking = await StakingFactory.deploy(await wrongToken.getAddress());
      const Splitter = await ethers.getContractFactory("FeeSplitter");
      await expect(
        Splitter.deploy(
          await weth.getAddress(),
          await ethx.getAddress(),
          await badStaking.getAddress(),
          ops.address,
          reserve.address,
          STAKING_BPS,
          OPS_BPS,
          0
        )
      ).to.be.revertedWithCustomError(Splitter, "StakingAssetMismatch");
    });

    it("accepts zero secondaryAsset", async function () {
      const Splitter = await ethers.getContractFactory("FeeSplitter");
      const s = await Splitter.deploy(
        await weth.getAddress(),
        ethers.ZeroAddress,
        await staking.getAddress(),
        ops.address,
        reserve.address,
        STAKING_BPS,
        OPS_BPS,
        0
      );
      expect(await s.secondaryAsset()).to.equal(ethers.ZeroAddress);
    });

    it("stores all immutables", async function () {
      expect(await splitter.feeAsset()).to.equal(await weth.getAddress());
      expect(await splitter.secondaryAsset()).to.equal(await ethx.getAddress());
      expect(await splitter.stakingDest()).to.equal(await staking.getAddress());
      expect(await splitter.opsDest()).to.equal(ops.address);
      expect(await splitter.reserveDest()).to.equal(reserve.address);
      expect(await splitter.stakingBps()).to.equal(STAKING_BPS);
      expect(await splitter.opsBps()).to.equal(OPS_BPS);
      expect(await splitter.minDistribute()).to.equal(MIN_DIST);
    });
  });

  describe("distribute", function () {
    it("reverts when balance < minDistribute", async function () {
      await weth.mint(await splitter.getAddress(), ethers.parseEther("0.0005"));
      await expect(splitter.distribute()).to.be.revertedWithCustomError(
        splitter, "BelowMinDistribute"
      );
    });

    it("splits per stakingBps/opsBps and notifies the staking contract", async function () {
      await weth.mint(await splitter.getAddress(), ethers.parseEther("10"));

      const reserveBefore = await weth.balanceOf(reserve.address);
      const stakingBefore = await weth.balanceOf(await staking.getAddress());
      const opsBefore     = await weth.balanceOf(ops.address);

      await expect(splitter.distribute())
        .to.emit(splitter, "Distributed");

      const reserveAfter = await weth.balanceOf(reserve.address);
      const stakingAfter = await weth.balanceOf(await staking.getAddress());
      const opsAfter     = await weth.balanceOf(ops.address);

      // 10 WETH -> 6 staking / 1.5 ops / 2.5 reserve
      expect(stakingAfter - stakingBefore).to.equal(ethers.parseEther("6"));
      expect(opsAfter - opsBefore).to.equal(ethers.parseEther("1.5"));
      expect(reserveAfter - reserveBefore).to.equal(ethers.parseEther("2.5"));

      expect(await staking.lastNotified()).to.equal(ethers.parseEther("6"));
      expect(await staking.lastNotifierBalance()).to.equal(stakingAfter);
    });

    it("is permissionless (callable by any address)", async function () {
      await weth.mint(await splitter.getAddress(), ethers.parseEther("10"));
      await expect(splitter.connect(user).distribute()).to.not.be.reverted;
    });

    it("reverts the whole tx if staking.notifyRewardAmount reverts", async function () {
      await weth.mint(await splitter.getAddress(), ethers.parseEther("10"));
      const reserveBefore = await weth.balanceOf(reserve.address);
      const stakingBefore = await weth.balanceOf(await staking.getAddress());
      const opsBefore     = await weth.balanceOf(ops.address);
      await staking.setShouldRevertOnNotify(true);
      await expect(splitter.distribute()).to.be.reverted;
      // and no funds moved (atomic revert)
      expect(await weth.balanceOf(reserve.address)).to.equal(reserveBefore);
      expect(await weth.balanceOf(await staking.getAddress())).to.equal(stakingBefore);
      expect(await weth.balanceOf(ops.address)).to.equal(opsBefore);
    });

    it("handles 100% stakingBps (zero to ops and reserve)", async function () {
      const Splitter = await ethers.getContractFactory("FeeSplitter");
      const s = await Splitter.deploy(
        await weth.getAddress(),
        await ethx.getAddress(),
        await staking.getAddress(),
        ops.address,
        reserve.address,
        10_000,
        0,
        0
      );
      await weth.mint(await s.getAddress(), ethers.parseEther("5"));
      const reserveBefore = await weth.balanceOf(reserve.address);
      const opsBefore     = await weth.balanceOf(ops.address);
      await s.distribute();
      expect((await weth.balanceOf(reserve.address)) - reserveBefore).to.equal(0n);
      expect((await weth.balanceOf(ops.address)) - opsBefore).to.equal(0n);
      expect(await staking.lastNotified()).to.equal(ethers.parseEther("5"));
    });

    it("handles 0% staking + 0% ops (all to reserve)", async function () {
      const Splitter = await ethers.getContractFactory("FeeSplitter");
      const s = await Splitter.deploy(
        await weth.getAddress(),
        await ethx.getAddress(),
        await staking.getAddress(),
        ops.address,
        reserve.address,
        0,
        0,
        0
      );
      await weth.mint(await s.getAddress(), ethers.parseEther("5"));
      const reserveBefore = await weth.balanceOf(reserve.address);
      const stakingBefore = await weth.balanceOf(await staking.getAddress());
      const opsBefore     = await weth.balanceOf(ops.address);
      await s.distribute();
      expect((await weth.balanceOf(reserve.address)) - reserveBefore).to.equal(
        ethers.parseEther("5")
      );
      expect((await weth.balanceOf(await staking.getAddress())) - stakingBefore).to.equal(0n);
      expect((await weth.balanceOf(ops.address)) - opsBefore).to.equal(0n);
    });

    it("routes an ops-only slice when stakingBps = 0", async function () {
      const Splitter = await ethers.getContractFactory("FeeSplitter");
      const s = await Splitter.deploy(
        await weth.getAddress(),
        await ethx.getAddress(),
        await staking.getAddress(),
        ops.address,
        reserve.address,
        0,
        2_000, // 20% ops, 80% reserve
        0
      );
      await weth.mint(await s.getAddress(), ethers.parseEther("10"));
      const opsBefore     = await weth.balanceOf(ops.address);
      const reserveBefore = await weth.balanceOf(reserve.address);
      await s.distribute();
      expect((await weth.balanceOf(ops.address)) - opsBefore).to.equal(ethers.parseEther("2"));
      expect((await weth.balanceOf(reserve.address)) - reserveBefore).to.equal(ethers.parseEther("8"));
    });
  });

  describe("forwardSecondaryAsset", function () {
    it("forwards entire ETHX balance raw to reserve", async function () {
      await ethx.mint(await splitter.getAddress(), ethers.parseEther("42"));
      await expect(splitter.forwardSecondaryAsset()).to.emit(splitter, "SecondaryForwarded");
      expect(await ethx.balanceOf(reserve.address)).to.equal(ethers.parseEther("42"));
      expect(await ethx.balanceOf(await splitter.getAddress())).to.equal(0n);
    });

    it("reverts on zero balance", async function () {
      await expect(splitter.forwardSecondaryAsset()).to.be.revertedWithCustomError(
        splitter, "NothingToForward"
      );
    });

    it("reverts if no secondaryAsset configured", async function () {
      const Splitter = await ethers.getContractFactory("FeeSplitter");
      const s = await Splitter.deploy(
        await weth.getAddress(),
        ethers.ZeroAddress,
        await staking.getAddress(),
        ops.address,
        reserve.address,
        STAKING_BPS,
        OPS_BPS,
        0
      );
      await expect(s.forwardSecondaryAsset()).to.be.revertedWithCustomError(
        s, "NothingToForward"
      );
    });
  });

  describe("previewDistribute", function () {
    it("returns correct breakdown and callability", async function () {
      await weth.mint(await splitter.getAddress(), ethers.parseEther("0.0005"));
      // returns (currentBalance, wouldGoToStaking, wouldGoToOps, wouldGoToReserve, callable)
      let p = await splitter.previewDistribute();
      expect(p[4]).to.equal(false);

      await weth.mint(await splitter.getAddress(), ethers.parseEther("0.9995"));
      p = await splitter.previewDistribute();
      expect(p[0]).to.equal(ethers.parseEther("1"));      // balance
      expect(p[1]).to.equal(ethers.parseEther("0.6"));    // staking 60%
      expect(p[2]).to.equal(ethers.parseEther("0.15"));   // ops 15%
      expect(p[3]).to.equal(ethers.parseEther("0.25"));   // reserve 25%
      expect(p[4]).to.equal(true);                        // callable
    });
  });

  describe("immutability surface", function () {
    it("has no setter for any destination", async function () {
      const fragments = splitter.interface.fragments.filter(f => f.type === "function");
      const names = fragments.map(f => f.name);
      expect(names).to.not.include.members([
        "setStakingDest",
        "setOpsDest",
        "setReserveDest",
        "setStakingBps",
        "setOpsBps",
        "setFeeAsset",
        "setMinDistribute",
      ]);
    });

    it("has no owner", async function () {
      const fragments = splitter.interface.fragments.filter(f => f.type === "function");
      const names = fragments.map(f => f.name);
      expect(names).to.not.include.members([
        "owner",
        "transferOwnership",
        "renounceOwnership",
      ]);
    });
  });
});
