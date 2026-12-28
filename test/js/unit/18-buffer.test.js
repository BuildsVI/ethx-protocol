// SPDX-License-Identifier: MIT
// Unit tests for Buffer (USDC reserve for dividend cover).

const { expect } = require("chai");
const { ethers } = require("hardhat");
const { deployProtocol, mintEthrFromArb, WAD } = require("../_fixtures");

describe("Buffer", function () {
  this.timeout(120_000);

  it("topUp accepts the configured reserve", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts } = f;
    const { alice } = signers;
    const { usdc } = mocks;
    const { Buffer_ } = contracts;

    await usdc.mint(alice.address, 1_000n * 10n ** 6n);
    await usdc.connect(alice).approve(await Buffer_.getAddress(), 1_000n * 10n ** 6n);
    await Buffer_.connect(alice).topUp(1_000n * 10n ** 6n);
    expect(await Buffer_.balance()).to.equal(1_000n * 10n ** 6n);
  });

  it("drain only callable by YieldDistributor", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts } = f;
    const { alice } = signers;
    const { usdc } = mocks;
    const { Buffer_ } = contracts;

    await usdc.mint(alice.address, 100n * 10n ** 6n);
    await usdc.connect(alice).approve(await Buffer_.getAddress(), 100n * 10n ** 6n);
    await Buffer_.connect(alice).topUp(100n * 10n ** 6n);

    await expect(
      Buffer_.connect(alice).drain(1n * 10n ** 6n, alice.address)
    ).to.be.reverted;
  });

  it("monthsOfCoverX100 → ∞ when no ETHR outstanding", async () => {
    const f = await deployProtocol();
    const { contracts } = f;
    const months = await contracts.Buffer_.monthsOfCoverX100();
    expect(months).to.equal(ethers.MaxUint256);
  });

  it("monthsOfCoverX100 reflects buffer balance vs. annual dividend", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts } = f;
    const { alice } = signers;
    const { usdc } = mocks;
    const { Buffer_ } = contracts;

    // Mint 30k ETHR ($30k liab) → 3.5% annual = $1050/yr = $87.5/mo.
    await mintEthrFromArb(f, 10n * WAD);

    // Top up $1,050 worth (=12 months cover).
    await usdc.mint(alice.address, 1_050n * 10n ** 6n);
    await usdc.connect(alice).approve(await Buffer_.getAddress(), 1_050n * 10n ** 6n);
    await Buffer_.connect(alice).topUp(1_050n * 10n ** 6n);

    const monthsX100 = await Buffer_.monthsOfCoverX100();
    // ≈ 1200 (i.e. 12.00 months). Allow 5% drift.
    expect(monthsX100).to.be.closeTo(1200n, 60n);
  });

  it("setTargetMonths only callable by governor", async () => {
    const f = await deployProtocol();
    const { signers, contracts } = f;
    const { governor, alice } = signers;
    const { Buffer_ } = contracts;

    await Buffer_.connect(governor).setTargetMonths(12);
    expect(await Buffer_.targetMonths()).to.equal(12);
    await expect(Buffer_.connect(alice).setTargetMonths(6)).to.be.reverted;
  });
});
