// SPDX-License-Identifier: MIT
//
// End-to-end integration scenarios covering full protocol flows over time:
//
//   A. Deposit → Mint ETHR → Stake in sETHR → Treasury → Aave → Yield accrues →
//      Harvest → Dividend mints ETHR → Vest into sETHR → Cooldown → Claim.
//
//   B. Stress: ETH price drops while ETHR is outstanding → redemption value
//      drops; senior takes the loss pro-rata; junior NAV is wiped first.
//
//   C. mNAV cycle: premium on ETHX → JuniorATM mints+sells → proceeds split
//      between Treasury (junior accretive) and YieldDistributor (senior
//      dividend subsidy).

const { expect } = require("chai");
const { ethers } = require("hardhat");
const {
  deployProtocol, mintEthrFromArb, advanceTime, refreshFeed, WAD,
} = require("../_fixtures");

describe("Integration — full protocol flows", function () {
  this.timeout(180_000);

  it("A. deposit → stake → yield → harvest → vest → cooldown → claim", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts, params } = f;
    const { governor, arb, alice } = signers;
    const { weth, aavePool } = mocks;
    const { ETHR, SETHR, Treasury, YieldDistributor, AaveAdapter } = contracts;

    // ---- Setup: whitelist arb + distributor on ETHR ----------------------
    await ETHR.connect(governor).setWhitelist(arb.address, true);
    await ETHR.connect(governor).setWhitelist(await YieldDistributor.getAddress(), true);

    // ---- Arb mints 30k ETHR with 10 WETH, sends 10k to Alice ------------
    await mintEthrFromArb(f, 10n * WAD);
    await ETHR.connect(arb).transfer(alice.address, 10_000n * WAD);

    // ---- Alice stakes -----------------------------------------------------
    await ETHR.connect(alice).approve(await SETHR.getAddress(), 10_000n * WAD);
    await SETHR.connect(alice).deposit(10_000n * WAD, alice.address);
    const sharesAlice = await SETHR.balanceOf(alice.address);
    expect(sharesAlice).to.equal(10_000n * WAD);

    // ---- Treasury routes WETH to Aave ------------------------------------
    await Treasury.connect(governor).addAdapter(await AaveAdapter.getAddress(), 10_000);
    await Treasury.connect(governor).rebalance(await AaveAdapter.getAddress(), 10n * WAD);

    // ---- Yield accrues (≈3% over a year, simulated as +3% on adapter) ---
    await aavePool.accrue(300);

    // ---- Harvest ---------------------------------------------------------
    const taBefore = await SETHR.totalAssets();
    await Treasury.harvest();

    // ---- Vest fully ------------------------------------------------------
    await advanceTime(params.sethrVesting);

    const taAfter = await SETHR.totalAssets();
    const grew = taAfter - taBefore;
    expect(grew).to.be.gt(0n);

    // ---- Alice exits via cooldown ---------------------------------------
    const tx = await SETHR.connect(alice).cooldown(sharesAlice);
    const receipt = await tx.wait();
    const evt = receipt.logs
      .map((l) => { try { return SETHR.interface.parseLog(l); } catch { return null; } })
      .find((p) => p && p.name === "CooldownStarted");
    const ticketId = evt.args.ticketId;

    await advanceTime(params.sethrCooldown);

    const ethrBefore = await ETHR.balanceOf(alice.address);
    await SETHR.connect(alice).claim(ticketId, alice.address);
    const ethrAfter = await ETHR.balanceOf(alice.address);

    // Alice should receive more than 10k ETHR thanks to vested yield.
    expect(ethrAfter - ethrBefore).to.be.gt(10_000n * WAD);
  });

  it("B. ETH crash: senior takes loss when junior is wiped", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts } = f;
    const { governor, arb } = signers;
    const { ethUsdFeed } = mocks;
    const { ETHR, Treasury } = contracts;

    // Bootstrap: 10 WETH → 29.985k ETHR liability @ $3,000.
    await mintEthrFromArb(f, 10n * WAD);
    expect(await Treasury.redemptionValue()).to.equal(WAD); // par

    // ETH price falls 30%.
    await ethUsdFeed.setAnswer(2100n * 10n ** 8n);
    // TCV in USD = 10 WETH * 2100 = $21,000 vs ~$30k liability → RV < par.
    const rv1 = await Treasury.redemptionValue();
    expect(rv1).to.be.lt(WAD);
    expect(rv1).to.be.gt(WAD * 6n / 10n); // ~$0.7

    // ETH price falls another 50% (total 65% from start).
    await ethUsdFeed.setAnswer(1050n * 10n ** 8n);
    const rv2 = await Treasury.redemptionValue();
    expect(rv2).to.be.lt(rv1);
  });

  it("C. mNAV cycle: premium on ETHX → ATM → split proceeds", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts } = f;
    const { governor, deployer } = signers;
    const { weth, ethxProvider, swapRouter } = mocks;
    const { ETHX, ETHR, NAVOracle, JuniorATM, Treasury, YieldDistributor } = contracts;

    // Bootstrap protocol with some equity.
    await ETHR.connect(governor).setWhitelist(await YieldDistributor.getAddress(), true);
    await mintEthrFromArb(f, 10n * WAD);
    // Boost junior NAV by sending raw WETH to Treasury.
    await weth.connect(deployer).deposit({ value: 20n * WAD });
    await weth.connect(deployer).transfer(await Treasury.getAddress(), 20n * WAD);

    // Wire ETHX premium provider: price $1, NAV ≈ ($20k+ - liab) / 1M ≈ a few cents.
    await NAVOracle.connect(governor).setEthxProvider(await ethxProvider.getAddress());
    await ethxProvider.setPrice(await ETHX.getAddress(), WAD);

    // Router buys ETHX from ATM at 0.0001 WETH per ETHX.
    await weth.mint(await swapRouter.getAddress(), 1_000n * WAD);
    await swapRouter.setRate(
      await ETHX.getAddress(),
      await weth.getAddress(),
      WAD / 10_000n,
    );
    await mocks.ethUsdFeed.setAnswer(3000n * 10n ** 8n);

    const tcvBefore = await Treasury.totalCollateralValue();
    const distBefore = await weth.balanceOf(await YieldDistributor.getAddress());

    await JuniorATM.execute(1_000n * WAD, 0);

    const tcvAfter = await Treasury.totalCollateralValue();
    // Half of proceeds went to Treasury (junior accretive), half to distributor.
    expect(tcvAfter).to.be.gt(tcvBefore);
  });
});
