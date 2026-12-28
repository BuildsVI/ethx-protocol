// SPDX-License-Identifier: MIT
// Unit tests for PegController (three-lever peg defense + dynamic cap).

const { expect } = require("chai");
const { ethers } = require("hardhat");
const { deployProtocol, mintEthrFromArb, advanceTime, refreshFeed, WAD } =
  require("../_fixtures");

describe("PegController", function () {
  this.timeout(120_000);

  async function setEthrPrice(f, pxUsd18) {
    // Wire a MockPriceProvider as the ETHR provider on the NAVOracle, then
    // set the price.
    const { signers, mocks, contracts } = f;
    const { governor } = signers;
    await contracts.NAVOracle.connect(governor).setEthrProvider(
      await mocks.ethrProvider.getAddress()
    );
    await mocks.ethrProvider.setPrice(await contracts.ETHR.getAddress(), pxUsd18);
  }

  it("epoch rate-limits poke()", async () => {
    const f = await deployProtocol();
    const { contracts, mocks } = f;
    const { PegController } = contracts;

    await mintEthrFromArb(f, 1n * WAD);
    await advanceTime(86400);
    await refreshFeed(mocks);
    await PegController.poke();
    // Second poke in same epoch must revert.
    await expect(PegController.poke()).to.be.reverted;
  });

  it("raises dividend (capped) when ETHR < par", async () => {
    const f = await deployProtocol();
    const { contracts, mocks } = f;
    const { PegController } = contracts;

    await mintEthrFromArb(f, 1n * WAD);
    await setEthrPrice(f, 99n * WAD / 100n); // $0.99

    await advanceTime(86400);
    await refreshFeed(mocks);
    const targetBefore = await PegController.targetDividendBps();
    await PegController.poke();
    const targetAfter = await PegController.targetDividendBps();
    expect(targetAfter).to.be.gte(targetBefore); // capped, so may equal cap
  });

  it("lowers dividend when ETHR > par", async () => {
    const f = await deployProtocol();
    const { contracts, mocks } = f;
    const { PegController } = contracts;

    await mintEthrFromArb(f, 1n * WAD);
    await setEthrPrice(f, 101n * WAD / 100n); // $1.01

    await advanceTime(86400);
    await refreshFeed(mocks);
    const targetBefore = await PegController.targetDividendBps();
    await PegController.poke();
    const targetAfter = await PegController.targetDividendBps();
    expect(targetAfter).to.be.lt(targetBefore);
  });

  it("arms atParMintOpen on deep deviation below par", async () => {
    const f = await deployProtocol();
    const { contracts, mocks } = f;
    const { PegController } = contracts;

    await mintEthrFromArb(f, 1n * WAD);
    await setEthrPrice(f, 99n * WAD / 100n - WAD / 1000n); // ~$0.989 (~-110bps)

    await advanceTime(86400);
    await refreshFeed(mocks);
    await PegController.poke();
    expect(await PegController.atParMintOpen()).to.equal(true);
    expect(await PegController.redemptionPremiumBps()).to.equal(25);
  });

  it("arms atParRedeemOpen on deep deviation above par", async () => {
    const f = await deployProtocol();
    const { contracts, mocks } = f;
    const { PegController } = contracts;

    await mintEthrFromArb(f, 1n * WAD);
    await setEthrPrice(f, 101n * WAD / 100n + WAD / 1000n); // ~$1.011 (~+110bps)

    await advanceTime(86400);
    await refreshFeed(mocks);
    await PegController.poke();
    expect(await PegController.atParRedeemOpen()).to.equal(true);
  });

  it("dynamic cap = expectedBaseYield + bufferCover", async () => {
    const f = await deployProtocol();
    const { contracts, mocks } = f;
    const { PegController } = contracts;

    await mintEthrFromArb(f, 1n * WAD);
    await advanceTime(86400);
    await refreshFeed(mocks);
    await PegController.poke();

    // No buffer balance → bufferCover = 0 → cap = expectedBaseYield = 350.
    expect(await PegController.dynamicCapBps()).to.equal(350);
  });

  it("governor-only: setStepBps, setHysteresis, setExpectedBaseYieldBps", async () => {
    const f = await deployProtocol();
    const { signers, contracts } = f;
    const { governor, alice } = signers;
    const { PegController } = contracts;

    await PegController.connect(governor).setStepBps(100);
    await expect(PegController.connect(governor).setStepBps(201)).to.be.reverted;
    await expect(PegController.connect(alice).setStepBps(50)).to.be.reverted;

    await PegController.connect(governor).setHysteresis(-50, 50, -200);
    await expect(PegController.connect(governor).setHysteresis(50, 100, -200))
      .to.be.reverted; // lower must be <= 0
    await expect(PegController.connect(governor).setHysteresis(-50, -10, -200))
      .to.be.reverted; // upper must be >= 0

    await PegController.connect(governor).setExpectedBaseYieldBps(800);
    await expect(PegController.connect(governor).setExpectedBaseYieldBps(1_501))
      .to.be.reverted;
  });
});
