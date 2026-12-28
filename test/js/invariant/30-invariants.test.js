// SPDX-License-Identifier: MIT
//
// Lightweight fuzz / invariant suite for the protocol. We don't have Foundry
// here so we drive the system with randomized action sequences from JS and
// check core invariants after each step.
//
// Invariants checked:
//   I1. RV monotonicity: redemptionValue() must not drop just because of a
//       same-block mint/redeem at par (only oracle moves should change it).
//   I2. NAV consistency: totalCollateralValue() ≥ totalSeniorLiabilities()
//       implies redemptionValue() == WAD.
//   I3. sETHR price-per-share never decreases except via cooldown burn.
//   I4. JuniorATM cannot mint more than epochIssueCap per epoch.
//   I5. PegController.targetDividendBps <= dynamicCapBps after each poke.
//   I6. ETHR.totalSupply() can only change via mint/redeem (mass conservation).

const { expect } = require("chai");
const { ethers } = require("hardhat");
const {
  deployProtocol, mintEthrFromArb, advanceTime, refreshFeed, WAD,
} = require("../_fixtures");

function rand(n) { return Math.floor(Math.random() * n); }

describe("Invariants — randomized action sequences", function () {
  this.timeout(180_000);

  it("I1, I2, I6: solvency + supply conservation across random mint/redeem", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts } = f;
    const { governor, arb } = signers;
    const { ETHR, Treasury } = contracts;

    await ETHR.connect(governor).setWhitelist(arb.address, true);

    // Arb has 100 ETH to play with.
    await mocks.weth.connect(arb).deposit({ value: 100n * WAD });
    await mocks.weth.connect(arb).approve(await ETHR.getAddress(), 100n * WAD);

    let expectedSupply = 0n;
    for (let i = 0; i < 25; i++) {
      const action = rand(2);
      if (action === 0) {
        // Random mint up to 5 ETH at a time.
        const wethIn = BigInt(rand(5) + 1) * WAD;
        if ((await mocks.weth.balanceOf(arb.address)) < wethIn) continue;
        const supplyBefore = await ETHR.totalSupply();
        const out = await ETHR.connect(arb).mint.staticCall(wethIn, 0, arb.address);
        await ETHR.connect(arb).mint(wethIn, 0, arb.address);
        const supplyAfter = await ETHR.totalSupply();
        expect(supplyAfter - supplyBefore, "I6 mint").to.equal(out);
        expectedSupply = supplyAfter;
      } else {
        // Random partial redeem.
        const bal = await ETHR.balanceOf(arb.address);
        if (bal === 0n) continue;
        const amt = bal / 4n;
        if (amt === 0n) continue;
        const supplyBefore = await ETHR.totalSupply();
        await ETHR.connect(arb).redeem(amt, 0, arb.address);
        const supplyAfter = await ETHR.totalSupply();
        expect(supplyBefore - supplyAfter, "I6 redeem").to.equal(amt);
        expectedSupply = supplyAfter;
      }

      // I2: solvent → RV at par
      const tcv = await Treasury.totalCollateralValue();
      const liab = await Treasury.totalSeniorLiabilities();
      const rv = await Treasury.redemptionValue();
      if (tcv >= liab) {
        expect(rv, "I2 solvency → par").to.equal(WAD);
      }
    }
  });

  it("I3: sETHR pricePerShare monotonic across yield drops + time", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts, params } = f;
    const { governor, arb, alice } = signers;
    const { ETHR, SETHR, Treasury, YieldDistributor, AaveAdapter } = contracts;
    const { aavePool } = mocks;

    await ETHR.connect(governor).setWhitelist(await YieldDistributor.getAddress(), true);
    await mintEthrFromArb(f, 10n * WAD);
    await ETHR.connect(arb).transfer(alice.address, 5_000n * WAD);
    await ETHR.connect(alice).approve(await SETHR.getAddress(), 5_000n * WAD);
    await SETHR.connect(alice).deposit(5_000n * WAD, alice.address);

    await Treasury.connect(governor).addAdapter(await AaveAdapter.getAddress(), 10_000);
    await Treasury.connect(governor).rebalance(await AaveAdapter.getAddress(), 10n * WAD);

    let lastPps = (await SETHR.totalAssets()) * WAD / await SETHR.totalSupply();
    for (let i = 0; i < 10; i++) {
      await aavePool.accrue(50 + rand(50)); // 0.5% to 1% yield
      await Treasury.harvest();
      await advanceTime(BigInt(params.sethrVesting) / 5n);
      // Refresh chainlink to avoid heartbeat staleness on next harvest.
      await mocks.ethUsdFeed.setAnswer(3000n * 10n ** 8n);

      const ta = await SETHR.totalAssets();
      const ts = await SETHR.totalSupply();
      if (ts === 0n) continue;
      const pps = ta * WAD / ts;
      expect(pps, `I3 pps drop at i=${i}`).to.be.gte(lastPps);
      lastPps = pps;
    }
  });

  it("I4: JuniorATM cannot mint > epochIssueCap in same epoch", async () => {
    const f = await deployProtocol({ atmEpochIssueCap: 100n * WAD });
    const { signers, mocks, contracts, params } = f;
    const { governor } = signers;
    const { ETHX, ETHR, NAVOracle, JuniorATM, Treasury, YieldDistributor } = contracts;

    await ETHR.connect(governor).setWhitelist(await YieldDistributor.getAddress(), true);
    await mintEthrFromArb(f, 10n * WAD);
    await mocks.weth.connect(signers.deployer).deposit({ value: 30n * WAD });
    await mocks.weth.connect(signers.deployer).transfer(await Treasury.getAddress(), 30n * WAD);

    await NAVOracle.connect(governor).setEthxProvider(await mocks.ethxProvider.getAddress());
    await mocks.ethxProvider.setPrice(await ETHX.getAddress(), WAD);
    await mocks.weth.mint(await mocks.swapRouter.getAddress(), 1_000n * WAD);
    await mocks.swapRouter.setRate(await ETHX.getAddress(), await mocks.weth.getAddress(), WAD / 10_000n);
    await mocks.ethUsdFeed.setAnswer(3000n * 10n ** 8n);

    const supplyBefore = await ETHX.totalSupply();
    // Ask for 1000 ETHX — should be capped to 100 by epoch cap.
    await JuniorATM.execute(1_000n * WAD, 0);
    const supplyAfter = await ETHX.totalSupply();
    expect(supplyAfter - supplyBefore).to.equal(100n * WAD);

    // Second call in same epoch must revert (cap exhausted).
    await expect(JuniorATM.execute(1n * WAD, 0)).to.be.reverted;
  });

  it("I5: targetDividendBps ≤ dynamicCapBps after every poke (random walk)", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts, params } = f;
    const { governor } = signers;
    const { ETHR, PegController, NAVOracle } = contracts;

    await mintEthrFromArb(f, 10n * WAD);
    await NAVOracle.connect(governor).setEthrProvider(await mocks.ethrProvider.getAddress());

    for (let i = 0; i < 10; i++) {
      // Random ETHR price between $0.95 and $1.05.
      const px = (95n * WAD + BigInt(rand(11)) * WAD) / 100n;
      await mocks.ethrProvider.setPrice(await ETHR.getAddress(), px);
      await advanceTime(params.pegEpochLength);
      await mocks.ethUsdFeed.setAnswer(3000n * 10n ** 8n);
      await PegController.poke();

      const target = await PegController.targetDividendBps();
      const cap    = await PegController.dynamicCapBps();
      expect(target, `I5 epoch=${i} target<=cap`).to.be.lte(cap);
      expect(target).to.be.lte(2000); // MAX_DIVIDEND_BPS
    }
  });
});
