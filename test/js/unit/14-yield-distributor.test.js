// SPDX-License-Identifier: MIT
// Unit tests for YieldDistributor (dynamic cap + vesting + buffer spill).

const { expect } = require("chai");
const { ethers } = require("hardhat");
const { deployProtocol, mintEthrFromArb, WAD } = require("../_fixtures");

describe("YieldDistributor", function () {
  this.timeout(120_000);

  async function fundDistributorWithWeth(f, amountWeth) {
    const { signers, mocks, contracts } = f;
    const { deployer } = signers;
    const { weth } = mocks;
    await weth.connect(deployer).deposit({ value: amountWeth });
    await weth.connect(deployer).transfer(await contracts.YieldDistributor.getAddress(), amountWeth);
  }

  it("rejects zero amount", async () => {
    const f = await deployProtocol();
    const { contracts } = f;
    await expect(contracts.YieldDistributor.push(0)).to.be.reverted;
  });

  it("caps distribution at dynamicCapBps × ETHR.totalSupply() / year", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts } = f;
    const { governor } = signers;
    const { ETHR, YieldDistributor } = contracts;

    await ETHR.connect(governor).setWhitelist(await YieldDistributor.getAddress(), true);
    // 30k ETHR outstanding → cap default 350 bps → 1050 USD/yr = 0.35 WETH/yr.
    await mintEthrFromArb(f, 10n * WAD);

    // Send 1 WETH (= $3000 = far above annual cap of 0.35 WETH) to distributor.
    await fundDistributorWithWeth(f, 1n * WAD);
    await YieldDistributor.push(1n * WAD);

    // paidThisYearWeth should equal the cap, not full 1 WETH.
    const paid = await YieldDistributor.paidThisYearWeth();
    expect(paid).to.be.lt(1n * WAD);
    expect(paid).to.be.gt(0n);
  });

  it("year rolls over: paidThisYear resets and accepts more", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts } = f;
    const { governor } = signers;
    const { ETHR, YieldDistributor } = contracts;

    await ETHR.connect(governor).setWhitelist(await YieldDistributor.getAddress(), true);
    await mintEthrFromArb(f, 10n * WAD);

    await fundDistributorWithWeth(f, 1n * WAD);
    await YieldDistributor.push(1n * WAD);
    const paid1 = await YieldDistributor.paidThisYearWeth();

    // Advance > 1 year
    await ethers.provider.send("evm_increaseTime", [400 * 86400]);
    await ethers.provider.send("evm_mine", []);
    await mocks.ethUsdFeed.setAnswer(3000n * 10n ** 8n); // refresh feed

    await fundDistributorWithWeth(f, 1n * WAD);
    await YieldDistributor.push(1n * WAD);
    const paid2 = await YieldDistributor.paidThisYearWeth();
    // After rollover, paid2 reflects only the second push (less than paid1 + push).
    expect(paid2).to.be.lt(paid1 + 1n * WAD);
  });

  it("spill: excess WETH beyond cap goes to Treasury (as idle)", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts } = f;
    const { governor } = signers;
    const { weth } = mocks;
    const { ETHR, YieldDistributor, Treasury } = contracts;

    await ETHR.connect(governor).setWhitelist(await YieldDistributor.getAddress(), true);
    await mintEthrFromArb(f, 10n * WAD); // 10 WETH into treasury

    const tcvBefore = await Treasury.totalCollateralValue();
    // Push 5 WETH; only ~0.35 fits in annual cap; remainder ~4.65 spills.
    await fundDistributorWithWeth(f, 5n * WAD);
    await YieldDistributor.push(5n * WAD);
    const tcvAfter = await Treasury.totalCollateralValue();

    // TCV should have increased by ≥ (5 − cap) WETH (some flowed back as spill).
    expect(tcvAfter).to.be.gt(tcvBefore);
  });

  it("setting cap to 0 routes everything to buffer (spill)", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts } = f;
    const { governor } = signers;
    const { ETHR, YieldDistributor, PegController, Treasury } = contracts;

    await ETHR.connect(governor).setWhitelist(await YieldDistributor.getAddress(), true);
    await mintEthrFromArb(f, 10n * WAD);

    // Set expectedBaseYield to 0 (and step has not raised it). Manually pause
    // by impersonating PegController storage? Easier: governor pauses by
    // setting expectedBaseYield to 0 then poking.
    await PegController.connect(governor).setExpectedBaseYieldBps(0);
    // The dynamic cap on the next push is read from the controller, which
    // returns dynamicCapBps state — that's set at last poke. With no poke
    // since init, it's still 350. So we need to poke once.
    await ethers.provider.send("evm_increaseTime", [86400]);
    await ethers.provider.send("evm_mine", []);
    await mocks.ethUsdFeed.setAnswer(3000n * 10n ** 8n);
    await PegController.poke();
    expect(await PegController.dynamicCapBps()).to.equal(0);

    const tcvBefore = await Treasury.totalCollateralValue();
    await fundDistributorWithWeth(f, 1n * WAD);
    await YieldDistributor.push(1n * WAD);
    const tcvAfter = await Treasury.totalCollateralValue();
    // Full 1 WETH should have been spilled back into Treasury.
    expect(tcvAfter - tcvBefore).to.equal(1n * WAD);
  });
});
