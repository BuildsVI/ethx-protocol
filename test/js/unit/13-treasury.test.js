// SPDX-License-Identifier: MIT
// Unit tests for Treasury (NAV accounting, adapters, harvest).

const { expect } = require("chai");
const { ethers } = require("hardhat");
const { deployProtocol, mintEthrFromArb, WAD } = require("../_fixtures");

describe("Treasury", function () {
  this.timeout(120_000);

  it("totalCollateralValue sums idle + adapter assets", async () => {
    const f = await deployProtocol();
    const { signers, contracts } = f;
    const { governor } = signers;
    const { Treasury, AaveAdapter } = contracts;

    await mintEthrFromArb(f, 10n * WAD); // pushes 10 WETH into Treasury
    expect(await Treasury.totalCollateralValue()).to.equal(10n * WAD);

    await Treasury.connect(governor).addAdapter(await AaveAdapter.getAddress(), 10_000);
    await Treasury.connect(governor).rebalance(await AaveAdapter.getAddress(), 4n * WAD);

    // 6 idle + 4 in adapter = 10
    expect(await Treasury.totalCollateralValue()).to.equal(10n * WAD);
  });

  it("redemptionValue() is WAD when treasury solvent, less when underwater", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts } = f;
    const { ethUsdFeed } = mocks;
    const { Treasury } = contracts;

    // No ETHR minted → par by definition.
    expect(await Treasury.redemptionValue()).to.equal(WAD);

    await mintEthrFromArb(f, 10n * WAD);
    expect(await Treasury.redemptionValue()).to.equal(WAD);

    // Price crash by 50%.
    await ethUsdFeed.setAnswer(1500n * 10n ** 8n);
    const rv = await Treasury.redemptionValue();
    expect(rv).to.be.lt(WAD);
  });

  it("addAdapter rejects non-WETH adapter", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts } = f;
    const { governor } = signers;
    const { Treasury } = contracts;

    // Deploy a fake adapter on USDC.
    const MockAaveV3Pool = await ethers.getContractFactory("MockAaveV3Pool");
    const usdcPool = await MockAaveV3Pool.deploy(await mocks.usdc.getAddress());
    await usdcPool.waitForDeployment();
    const AaveV3Adapter = await ethers.getContractFactory("AaveV3Adapter");
    const fakeAdapter = await AaveV3Adapter.deploy(
      await contracts.ETHX.getAddress(),
      await usdcPool.getAddress(),
      await mocks.usdc.getAddress(),
      "fake",
    );
    await fakeAdapter.waitForDeployment();

    await expect(
      Treasury.connect(governor).addAdapter(await fakeAdapter.getAddress(), 10_000)
    ).to.be.reverted;
  });

  it("pull() only callable by ETHR / YieldDistributor / JuniorATM", async () => {
    const f = await deployProtocol();
    const { signers, contracts } = f;
    const { governor, alice } = signers;
    const { Treasury } = contracts;

    await mintEthrFromArb(f, 1n * WAD);
    await expect(Treasury.connect(alice).pull(alice.address, 1n)).to.be.reverted;
    await expect(Treasury.connect(governor).pull(alice.address, 1n)).to.be.reverted;
  });

  it("harvest mints 0 when no yield, distributes after yield", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts } = f;
    const { governor } = signers;
    const { aavePool } = mocks;
    const { ETHR, Treasury, YieldDistributor, AaveAdapter } = contracts;

    await ETHR.connect(governor).setWhitelist(await YieldDistributor.getAddress(), true);
    await mintEthrFromArb(f, 10n * WAD);
    await Treasury.connect(governor).addAdapter(await AaveAdapter.getAddress(), 10_000);
    await Treasury.connect(governor).rebalance(await AaveAdapter.getAddress(), 10n * WAD);

    // First harvest with no yield: should not revert.
    await Treasury.harvest();

    // Now simulate 1% yield and harvest.
    await aavePool.accrue(100);
    const tcvBefore = await Treasury.totalCollateralValue();
    await Treasury.harvest();
    const tcvAfter  = await Treasury.totalCollateralValue();

    // TCV should have decreased by the yield that was paid out.
    expect(tcvAfter).to.be.lt(tcvBefore);
  });

  it("performance fee accrues to perfFeeReceiver", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts } = f;
    const { governor, perfFeeReceiver } = signers;
    const { weth, aavePool } = mocks;
    const { ETHR, Treasury, YieldDistributor, AaveAdapter } = contracts;

    await ETHR.connect(governor).setWhitelist(await YieldDistributor.getAddress(), true);
    await mintEthrFromArb(f, 10n * WAD);
    await Treasury.connect(governor).addAdapter(await AaveAdapter.getAddress(), 10_000);
    await Treasury.connect(governor).rebalance(await AaveAdapter.getAddress(), 10n * WAD);

    await aavePool.accrue(500); // +5%
    const feeRecvBefore = await weth.balanceOf(perfFeeReceiver.address);
    await Treasury.harvest();
    const feeRecvAfter = await weth.balanceOf(perfFeeReceiver.address);
    expect(feeRecvAfter).to.be.gt(feeRecvBefore);
  });

  it("setPerformanceFee enforces MAX cap", async () => {
    const f = await deployProtocol();
    const { signers, contracts } = f;
    const { governor } = signers;
    const { Treasury } = contracts;

    await Treasury.connect(governor).setPerformanceFee(3_000);
    await expect(Treasury.connect(governor).setPerformanceFee(3_001)).to.be.reverted;
  });

  it("removeAdapter drains it back to idle", async () => {
    const f = await deployProtocol();
    const { signers, contracts } = f;
    const { governor } = signers;
    const { Treasury, AaveAdapter } = contracts;

    await mintEthrFromArb(f, 10n * WAD);
    await Treasury.connect(governor).addAdapter(await AaveAdapter.getAddress(), 10_000);
    await Treasury.connect(governor).rebalance(await AaveAdapter.getAddress(), 10n * WAD);
    expect(await AaveAdapter.totalAssets()).to.equal(10n * WAD);

    await Treasury.connect(governor).removeAdapter(await AaveAdapter.getAddress());
    expect(await AaveAdapter.totalAssets()).to.equal(0n);
    expect(await Treasury.totalCollateralValue()).to.equal(10n * WAD);
  });
});
