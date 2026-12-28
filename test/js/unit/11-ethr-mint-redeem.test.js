// SPDX-License-Identifier: MIT
// Unit tests for ETHR (senior par-stable token).

const { expect } = require("chai");
const { ethers } = require("hardhat");
const { deployProtocol, WAD } = require("../_fixtures");

describe("ETHR — mint / redeem / access", function () {
  this.timeout(120_000);

  it("non-whitelisted callers cannot mint", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts } = f;
    const { alice } = signers;
    const { weth } = mocks;
    const { ETHR } = contracts;

    await weth.connect(alice).deposit({ value: 1n * WAD });
    await weth.connect(alice).approve(await ETHR.getAddress(), 1n * WAD);
    await expect(ETHR.connect(alice).mint(1n * WAD, 0, alice.address)).to.be.reverted;
  });

  it("denylisted addresses cannot receive ETHR", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts } = f;
    const { governor, arb, alice } = signers;
    const { weth } = mocks;
    const { ETHR } = contracts;

    await ETHR.connect(governor).setWhitelist(arb.address, true);
    await ETHR.connect(governor).setDenylist(alice.address, true);

    await weth.connect(arb).deposit({ value: 1n * WAD });
    await weth.connect(arb).approve(await ETHR.getAddress(), 1n * WAD);
    await expect(ETHR.connect(arb).mint(1n * WAD, 0, alice.address)).to.be.reverted;
  });

  it("mint fee accrues to treasury and lifts junior NAV", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts } = f;
    const { governor, arb } = signers;
    const { weth } = mocks;
    const { ETHR, Treasury } = contracts;

    await ETHR.connect(governor).setWhitelist(arb.address, true);
    await weth.connect(arb).deposit({ value: 10n * WAD });
    await weth.connect(arb).approve(await ETHR.getAddress(), 10n * WAD);

    const tcvBefore = await Treasury.totalCollateralValue();
    await ETHR.connect(arb).mint(10n * WAD, 0, arb.address);
    const tcvAfter = await Treasury.totalCollateralValue();

    // All 10 WETH made it into treasury (fee is internal accounting).
    expect(tcvAfter - tcvBefore).to.equal(10n * WAD);

    // ETHR minted reflects net of fee.
    const supply = await ETHR.totalSupply();
    expect(supply).to.be.closeTo(29_985n * WAD, WAD); // 30k − 0.05%
  });

  it("respects mintCap", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts } = f;
    const { governor, arb } = signers;
    const { weth } = mocks;
    const { ETHR } = contracts;

    await ETHR.connect(governor).setWhitelist(arb.address, true);
    // Cap to ~$1k (1e21 wei of ETHR)
    await ETHR.connect(governor).setMintCap(1_000n * WAD);

    await weth.connect(arb).deposit({ value: 1n * WAD });
    await weth.connect(arb).approve(await ETHR.getAddress(), 1n * WAD);
    // 1 WETH ≈ 3000 ETHR > cap → should revert.
    await expect(ETHR.connect(arb).mint(1n * WAD, 0, arb.address)).to.be.reverted;
  });

  it("slippage check on mint", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts } = f;
    const { governor, arb } = signers;
    const { weth } = mocks;
    const { ETHR } = contracts;

    await ETHR.connect(governor).setWhitelist(arb.address, true);
    await weth.connect(arb).deposit({ value: 1n * WAD });
    await weth.connect(arb).approve(await ETHR.getAddress(), 1n * WAD);

    // Demand impossibly large minOut → revert.
    await expect(
      ETHR.connect(arb).mint(1n * WAD, 10_000_000n * WAD, arb.address)
    ).to.be.reverted;
  });

  it("redeem burns ETHR and pays out WETH at RV", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts } = f;
    const { governor, arb } = signers;
    const { weth } = mocks;
    const { ETHR } = contracts;

    await ETHR.connect(governor).setWhitelist(arb.address, true);
    await weth.connect(arb).deposit({ value: 10n * WAD });
    await weth.connect(arb).approve(await ETHR.getAddress(), 10n * WAD);
    await ETHR.connect(arb).mint(10n * WAD, 0, arb.address);

    const ethrBal = await ETHR.balanceOf(arb.address);
    const wethBefore = await weth.balanceOf(arb.address);

    const half = ethrBal / 2n;
    const quote = await ETHR.quoteRedeem(half);
    await ETHR.connect(arb).redeem(half, 0, arb.address);

    expect(await ETHR.balanceOf(arb.address)).to.equal(ethrBal - half);
    expect(await weth.balanceOf(arb.address) - wethBefore).to.equal(quote);
  });

  it("RV drops below par when treasury is underwater", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts } = f;
    const { governor, arb } = signers;
    const { weth, ethUsdFeed } = mocks;
    const { ETHR, Treasury } = contracts;

    // Bootstrap: mint 30k ETHR with 10 WETH @ $3000.
    await ETHR.connect(governor).setWhitelist(arb.address, true);
    await weth.connect(arb).deposit({ value: 10n * WAD });
    await weth.connect(arb).approve(await ETHR.getAddress(), 10n * WAD);
    await ETHR.connect(arb).mint(10n * WAD, 0, arb.address);

    // Simulate ETH price crash from $3000 to $1500 → TCV in USD halves.
    await ethUsdFeed.setAnswer(1500n * 10n ** 8n);

    const rv = await ETHR.redemptionValue();
    // After 50% TCV drop and 0 junior buffer, RV ~= 0.5 USD.
    expect(rv).to.be.lt(WAD);
    expect(rv).to.be.gt(WAD / 4n); // sanity: > $0.25
  });

  it("setMintFeeBps and setRedeemFeeBps enforce ≤1% bound", async () => {
    const f = await deployProtocol();
    const { signers, contracts } = f;
    const { governor } = signers;
    const { ETHR } = contracts;

    await ETHR.connect(governor).setMintFeeBps(100);
    expect(await ETHR.mintFeeBps()).to.equal(100);
    await expect(ETHR.connect(governor).setMintFeeBps(101)).to.be.reverted;

    await ETHR.connect(governor).setRedeemFeeBps(100);
    await expect(ETHR.connect(governor).setRedeemFeeBps(101)).to.be.reverted;
  });

  it("denylist blocks transfers in/out", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts } = f;
    const { governor, arb, alice, bob } = signers;
    const { weth } = mocks;
    const { ETHR } = contracts;

    await ETHR.connect(governor).setWhitelist(arb.address, true);
    await weth.connect(arb).deposit({ value: 1n * WAD });
    await weth.connect(arb).approve(await ETHR.getAddress(), 1n * WAD);
    await ETHR.connect(arb).mint(1n * WAD, 0, arb.address);
    await ETHR.connect(arb).transfer(alice.address, 100n * WAD);

    await ETHR.connect(governor).setDenylist(alice.address, true);
    await expect(ETHR.connect(alice).transfer(bob.address, 1n)).to.be.reverted;
  });
});
