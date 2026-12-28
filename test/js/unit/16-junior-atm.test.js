// SPDX-License-Identifier: MIT
// Unit tests for JuniorATM (mNAV engine).

const { expect } = require("chai");
const { ethers } = require("hardhat");
const { deployProtocol, mintEthrFromArb, WAD } = require("../_fixtures");

describe("JuniorATM (mNAV engine)", function () {
  this.timeout(120_000);

  // Helper: wire up the swap router and ethxProvider price so a swap of
  // ETHX → WETH at `rate18` (WETH per 1 ETHX) and premium triggers ATM.
  async function setupAtm(f, ethxPriceUsd18, navUsd18Hint, wethRate18) {
    const { signers, mocks, contracts } = f;
    const { governor } = signers;
    const { swapRouter, ethxProvider, weth } = mocks;
    const { ETHX, NAVOracle, JuniorATM } = contracts;

    // Wire ETHX provider so ethxUsd = ethxPriceUsd18.
    await NAVOracle.connect(governor).setEthxProvider(await ethxProvider.getAddress());
    await ethxProvider.setPrice(await ETHX.getAddress(), ethxPriceUsd18);

    // Fund the swap router with WETH so it can pay out swaps.
    await weth.mint(await swapRouter.getAddress(), 1_000n * WAD);

    // Set the router rate: 1 ETHX → wethRate18 WETH.
    await swapRouter.setRate(
      await ETHX.getAddress(),
      await weth.getAddress(),
      wethRate18,
    );
  }

  it("reverts if premium < threshold", async () => {
    const f = await deployProtocol();
    const { contracts } = f;
    const { JuniorATM } = contracts;

    // Without wiring ETHX provider, ethxUsd falls back to NAV → premium = 0.
    await mintEthrFromArb(f, 1n * WAD);
    await expect(JuniorATM.execute(1n * WAD, 0)).to.be.reverted;
  });

  it("executes when premium > threshold and respects epoch cap", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts, params } = f;
    const { governor } = signers;
    const { ETHX, ETHR, JuniorATM, Treasury, YieldDistributor } = contracts;

    await ETHR.connect(governor).setWhitelist(await YieldDistributor.getAddress(), true);

    // Bootstrap: arb deposits 10 WETH → 30k ETHR liability; junior NAV in WETH is ~0.
    await mintEthrFromArb(f, 10n * WAD);

    // For the ATM premium check to be meaningful we need a positive NAV. Push
    // some extra WETH straight to Treasury to create junior buffer.
    await mocks.weth.connect(signers.deployer).deposit({ value: 5n * WAD });
    await mocks.weth.connect(signers.deployer).transfer(await Treasury.getAddress(), 5n * WAD);

    // Now ethxNAV = juniorWeth * ethUsd / supply. Junior NAV ≈ 5 WETH ≈ $15,000.
    // ETHX supply = 1M. So nav ≈ $0.015 / ETHX.
    // Set ETHX market price to $1.0 → premium hugely above threshold.
    // 1 ETHX → 0.0001 WETH-out (~$0.30) so the swap is plausible.
    await setupAtm(f, WAD, 15n * WAD / 1000n, WAD / 10_000n);

    // Refresh chainlink feed updatedAt by setting same answer.
    await mocks.ethUsdFeed.setAnswer(3000n * 10n ** 8n);

    const tcvBefore = await Treasury.totalCollateralValue();
    const atmCap = params.atmEpochIssueCap;
    await JuniorATM.execute(atmCap, 0);

    const tcvAfter = await Treasury.totalCollateralValue();
    expect(tcvAfter).to.be.gt(tcvBefore); // some WETH made it back into treasury

    // ETHX supply grew by at most atmEpochIssueCap.
    const supply = await ETHX.totalSupply();
    expect(supply).to.be.lte(1_000_000n * WAD + atmCap);
  });

  it("setSwapRouter / setPremiumThreshold / setEpochIssueCap governance", async () => {
    const f = await deployProtocol();
    const { signers, contracts } = f;
    const { governor, alice } = signers;
    const { JuniorATM } = contracts;

    await JuniorATM.connect(governor).setPremiumThresholdBps(1_000);
    await expect(JuniorATM.connect(alice).setPremiumThresholdBps(500)).to.be.reverted;

    await JuniorATM.connect(governor).setSubsidyShareBps(7_000);
    await expect(JuniorATM.connect(governor).setSubsidyShareBps(10_001)).to.be.reverted;

    await JuniorATM.connect(governor).setEpochIssueCap(500n * 10n ** 18n);
    await JuniorATM.connect(governor).setSwapRouter(signers.alice.address);
    await expect(JuniorATM.connect(governor).setSwapRouter(ethers.ZeroAddress)).to.be.reverted;
  });
});
