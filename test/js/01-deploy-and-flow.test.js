// SPDX-License-Identifier: MIT
//
// End-to-end smoke test for the ETHR/ETHX protocol.
//
// Validates:
//   1. Full deployment via ProtocolFactory + 6 sub-deployers.
//   2. All 8 modules are registered in ETHX and isFinalized == true.
//   3. ETHR primary mint by a whitelisted arb works at par.
//   4. Treasury allocates to AaveV3Adapter; yield accrues via mock.
//   5. Treasury.harvest skims yield, mints ETHR, drops into sETHR vault.
//   6. sETHR shares appreciate as yield vests linearly.
//   7. PegController.poke runs without reverting (RV healthy).

const { expect } = require("chai");
const { ethers } = require("hardhat");

const WAD  = 10n ** 18n;
const USDC_DECIMALS = 6n;

async function fixture() {
  const [deployer, governor, guardian, perfFeeReceiver, arb, alice] =
    await ethers.getSigners();

  // ---- Mocks --------------------------------------------------------------
  const MockWETH = await ethers.getContractFactory("MockWETH");
  const weth = await MockWETH.deploy();
  await weth.waitForDeployment();

  const MockERC20 = await ethers.getContractFactory("MockERC20");
  const usdc = await MockERC20.deploy("USD Coin (Mock)", "USDC", 6);
  await usdc.waitForDeployment();

  // Chainlink ETH/USD feed @ $3,000 with 8 decimals (mainnet convention).
  const MockChainlinkFeed = await ethers.getContractFactory("MockChainlinkFeed");
  const ethUsdFeed = await MockChainlinkFeed.deploy(3000n * 10n ** 8n, 8);
  await ethUsdFeed.waitForDeployment();

  const MockAaveV3Pool = await ethers.getContractFactory("MockAaveV3Pool");
  const aavePool = await MockAaveV3Pool.deploy(await weth.getAddress());
  await aavePool.waitForDeployment();

  const MockSwapRouter = await ethers.getContractFactory("MockSwapRouter");
  const swapRouter = await MockSwapRouter.deploy();
  await swapRouter.waitForDeployment();

  // ---- Sub-deployers ------------------------------------------------------
  const ETHXDeployer     = await ethers.getContractFactory("ETHXDeployer");
  const TreasuryDeployer = await ethers.getContractFactory("TreasuryDeployer");
  const ETHRDeployer     = await ethers.getContractFactory("ETHRDeployer");
  const SETHRDeployer    = await ethers.getContractFactory("SETHRDeployer");
  const EngineDeployer   = await ethers.getContractFactory("EngineDeployer");
  const SupportDeployer  = await ethers.getContractFactory("SupportDeployer");

  const ethxDep     = await ETHXDeployer.deploy();
  const treasuryDep = await TreasuryDeployer.deploy();
  const ethrDep     = await ETHRDeployer.deploy();
  const sethrDep    = await SETHRDeployer.deploy();
  const engineDep   = await EngineDeployer.deploy();
  const supportDep  = await SupportDeployer.deploy();
  await Promise.all([
    ethxDep.waitForDeployment(),
    treasuryDep.waitForDeployment(),
    ethrDep.waitForDeployment(),
    sethrDep.waitForDeployment(),
    engineDep.waitForDeployment(),
    supportDep.waitForDeployment(),
  ]);

  // ---- ProtocolFactory ----------------------------------------------------
  const ProtocolFactory = await ethers.getContractFactory("ProtocolFactory");
  const factory = await ProtocolFactory.deploy(
    await ethxDep.getAddress(),
    await treasuryDep.getAddress(),
    await ethrDep.getAddress(),
    await sethrDep.getAddress(),
    await engineDep.getAddress(),
    await supportDep.getAddress(),
  );
  await factory.waitForDeployment();

  // ---- Deploy params ------------------------------------------------------
  const params = {
    ethxName: "ETHX Junior",
    ethxSymbol: "ETHX",
    ethrName: "ETHR Senior",
    ethrSymbol: "ETHR",
    sEthrName: "Staked ETHR",
    sEthrSymbol: "sETHR",

    governor: governor.address,
    guardian: guardian.address,
    perfFeeReceiver: perfFeeReceiver.address,

    weth: await weth.getAddress(),
    aaveV3Pool: await aavePool.getAddress(),
    ethUsdFeed: await ethUsdFeed.getAddress(),
    swapRouter: await swapRouter.getAddress(),
    bufferReserve: await usdc.getAddress(),

    pegEpochLength: 86_400n,        // 1 day
    initialDividendBps: 350,        // 3.5%
    atmEpochLength: 86_400n,        // 1 day
    atmEpochIssueCap: 1_000n * WAD, // 1k ETHX per epoch
    sethrCooldown: 7n * 86_400n,    // 7 days
    sethrVesting:  14n * 86_400n,   // 14 days
    bufferTargetMonths: 6,

    // Bootstrap ETHX supply to governor (acts as initial junior holder).
    ethxInitialHolders: [governor.address],
    ethxInitialAmounts: [1_000_000n * WAD],
  };

  const deployTx = await factory.deploy(params);
  const receipt = await deployTx.wait();

  // Parse the Deployed(Deployment) event.
  const parsed = receipt.logs
    .map((l) => {
      try { return factory.interface.parseLog(l); } catch { return null; }
    })
    .find((l) => l && l.name === "Deployed");
  expect(parsed, "Deployed event not emitted").to.not.be.null;
  const d = parsed.args.d;

  // ---- Bind contracts ------------------------------------------------------
  const ETHX             = await ethers.getContractAt("ETHX", d.ethx);
  const Treasury         = await ethers.getContractAt("Treasury", d.treasury);
  const ETHR             = await ethers.getContractAt("ETHR", d.ethr);
  const SETHR            = await ethers.getContractAt("SETHR", d.sETHR);
  const YieldDistributor = await ethers.getContractAt("YieldDistributor", d.yieldDistributor);
  const PegController    = await ethers.getContractAt("PegController", d.pegController);
  const JuniorATM        = await ethers.getContractAt("JuniorATM", d.juniorATM);
  const NAVOracle        = await ethers.getContractAt("NAVOracle", d.navOracle);
  const Buffer_          = await ethers.getContractAt("Buffer", d.buffer);
  const AaveAdapter      = await ethers.getContractAt("AaveV3Adapter", d.aaveAdapter);

  return {
    signers: { deployer, governor, guardian, perfFeeReceiver, arb, alice },
    mocks:   { weth, usdc, ethUsdFeed, aavePool, swapRouter },
    contracts: {
      ETHX, Treasury, ETHR, SETHR, YieldDistributor,
      PegController, JuniorATM, NAVOracle, Buffer_, AaveAdapter,
    },
    addrs: d,
    params,
  };
}

describe("ETHR protocol — deploy + happy-path flow", function () {
  this.timeout(120_000);

  it("deploys all 8 modules and finalizes the registry", async () => {
    const { contracts, addrs } = await fixture();
    const { ETHX } = contracts;

    expect(await ETHX.isFinalized()).to.equal(true);

    const ids = [
      "TREASURY", "ETHR", "SETHR", "YIELD_DISTRIBUTOR",
      "PEG_CONTROLLER", "JUNIOR_ATM", "NAV_ORACLE", "BUFFER",
    ];
    for (const id of ids) {
      const idHash = await ETHX[id]();
      const got    = await ETHX.module(idHash);
      expect(got, `module ${id} not registered`).to.not.equal(ethers.ZeroAddress);
    }

    expect(await ETHX.treasury()).to.equal(addrs.treasury);
    expect(await ETHX.ethr()).to.equal(addrs.ethr);
    expect(await ETHX.sETHR()).to.equal(addrs.sETHR);
    expect(await ETHX.yieldDistributor()).to.equal(addrs.yieldDistributor);
    expect(await ETHX.pegController()).to.equal(addrs.pegController);
    expect(await ETHX.juniorATM()).to.equal(addrs.juniorATM);
    expect(await ETHX.navOracle()).to.equal(addrs.navOracle);
    expect(await ETHX.buffer()).to.equal(addrs.buffer);
  });

  it("whitelisted arb mints ETHR at par against WETH", async () => {
    const f = await fixture();
    const { signers, mocks, contracts, addrs } = f;
    const { governor, arb } = signers;
    const { weth } = mocks;
    const { ETHR, Treasury } = contracts;

    // Governor whitelists arb on ETHR.
    await ETHR.connect(governor).setWhitelist(arb.address, true);
    expect(await ETHR.isWhitelisted(arb.address)).to.equal(true);

    // Arb wraps 10 ETH → WETH, approves, and mints ETHR.
    const ethIn = 10n * WAD;
    await mocks.weth.connect(arb).deposit({ value: ethIn });
    expect(await weth.balanceOf(arb.address)).to.equal(ethIn);

    await weth.connect(arb).approve(await ETHR.getAddress(), ethIn);

    // At $3,000/ETH, 10 ETH ≈ $30,000. Minus 0.05% fee = ~$29,985.
    const quote = await ETHR.quoteMint(ethIn);
    expect(quote).to.be.closeTo(29_985n * WAD, WAD); // within $1

    await ETHR.connect(arb).mint(ethIn, quote, arb.address);

    const balance = await ETHR.balanceOf(arb.address);
    expect(balance).to.equal(quote);

    // Treasury now holds the WETH (less zero — Aave adapter not yet added).
    const tcv = await Treasury.totalCollateralValue();
    expect(tcv).to.equal(ethIn);

    // Redemption value should be at par (treasury value >= senior liab).
    expect(await Treasury.redemptionValue()).to.equal(WAD);
  });

  it("treasury routes WETH to Aave adapter and totalAssets includes it", async () => {
    const f = await fixture();
    const { signers, mocks, contracts, addrs } = f;
    const { governor, arb } = signers;
    const { weth, aavePool } = mocks;
    const { ETHR, Treasury, AaveAdapter } = contracts;

    // Arb mints 30k ETHR by depositing 10 WETH.
    await ETHR.connect(governor).setWhitelist(arb.address, true);
    await weth.connect(arb).deposit({ value: 10n * WAD });
    await weth.connect(arb).approve(await ETHR.getAddress(), 10n * WAD);
    await ETHR.connect(arb).mint(10n * WAD, 0, arb.address);

    // Governor adds the Aave adapter (with 100% target weight).
    await Treasury.connect(governor).addAdapter(await AaveAdapter.getAddress(), 10_000);

    // Rebalance all idle WETH (10) into Aave.
    await Treasury.connect(governor).rebalance(await AaveAdapter.getAddress(), 10n * WAD);
    expect(await weth.balanceOf(await Treasury.getAddress())).to.equal(0n);
    expect(await AaveAdapter.totalAssets()).to.equal(10n * WAD);
    expect(await Treasury.totalCollateralValue()).to.equal(10n * WAD);

    // Simulate Aave yield: bump aToken index by 100 bps (1%).
    await aavePool.accrue(100);
    expect(await AaveAdapter.totalAssets()).to.equal(10n * WAD * 101n / 100n);
  });

  it("harvest skims yield, mints ETHR, drops vesting yield into sETHR", async () => {
    const f = await fixture();
    const { signers, mocks, contracts, addrs, params } = f;
    const { governor, arb, alice } = signers;
    const { weth, aavePool } = mocks;
    const { ETHR, Treasury, SETHR, YieldDistributor, AaveAdapter } = contracts;

    // Pre-whitelist BOTH arb and YieldDistributor on ETHR.
    await ETHR.connect(governor).setWhitelist(arb.address, true);
    await ETHR.connect(governor).setWhitelist(await YieldDistributor.getAddress(), true);

    // Bootstrap: arb mints 30k ETHR, sends 10k to alice who stakes it.
    await weth.connect(arb).deposit({ value: 10n * WAD });
    await weth.connect(arb).approve(await ETHR.getAddress(), 10n * WAD);
    await ETHR.connect(arb).mint(10n * WAD, 0, arb.address);

    const ethrAlice = 10_000n * WAD;
    await ETHR.connect(arb).transfer(alice.address, ethrAlice);
    await ETHR.connect(alice).approve(await SETHR.getAddress(), ethrAlice);
    await SETHR.connect(alice).deposit(ethrAlice, alice.address);
    const sharesAlice = await SETHR.balanceOf(alice.address);
    expect(sharesAlice).to.be.gt(0n);

    // Allocate full treasury to Aave and simulate yield.
    await Treasury.connect(governor).addAdapter(await AaveAdapter.getAddress(), 10_000);
    await Treasury.connect(governor).rebalance(await AaveAdapter.getAddress(), 10n * WAD);
    await aavePool.accrue(200); // +2% yield

    // Harvest. Treasury should send (gross − perf fee) WETH to YieldDistributor.
    const yldBalBefore = await weth.balanceOf(await YieldDistributor.getAddress());
    const sETHRTotalAssetsBefore = await SETHR.totalAssets();

    await Treasury.harvest();

    // Distributor consumed everything: WETH → ETHR mint → sETHR.dropYield.
    const yldBalAfter = await weth.balanceOf(await YieldDistributor.getAddress());
    expect(yldBalAfter).to.equal(0n);

    // sETHR now holds ETHR but `totalAssets` is still mostly equal because
    // the new yield is unvested. After vestingPeriod we should see growth.
    const sETHRTotalAssetsRightAfter = await SETHR.totalAssets();
    expect(sETHRTotalAssetsRightAfter).to.be.lte(sETHRTotalAssetsBefore + 1n * WAD); // negligible drift

    // Fast-forward past the vesting period.
    await ethers.provider.send("evm_increaseTime", [Number(params.sethrVesting)]);
    await ethers.provider.send("evm_mine", []);

    const sETHRTotalAssetsAfter = await SETHR.totalAssets();
    expect(sETHRTotalAssetsAfter).to.be.gt(sETHRTotalAssetsBefore);
    const grew = sETHRTotalAssetsAfter - sETHRTotalAssetsBefore;
    expect(grew, "yield should have vested into sETHR").to.be.gt(0n);
  });

  it("PegController.poke runs without reverting when RV is healthy", async () => {
    const f = await fixture();
    const { signers, mocks, contracts, params } = f;
    const { governor, arb } = signers;
    const { weth } = mocks;
    const { ETHR, PegController } = contracts;

    // Mint some ETHR so denominators are non-zero.
    await ETHR.connect(governor).setWhitelist(arb.address, true);
    await weth.connect(arb).deposit({ value: 5n * WAD });
    await weth.connect(arb).approve(await ETHR.getAddress(), 5n * WAD);
    await ETHR.connect(arb).mint(5n * WAD, 0, arb.address);

    // Move forward one epoch and refresh the chainlink feed so the heartbeat
    // check doesn't trip (mock feed defaults to 1h heartbeat).
    await ethers.provider.send("evm_increaseTime", [Number(params.pegEpochLength)]);
    await ethers.provider.send("evm_mine", []);
    await mocks.ethUsdFeed.setAnswer(3000n * 10n ** 8n); // refresh updatedAt

    await expect(PegController.poke()).to.not.be.reverted;

    // Dynamic cap should be ≥ initial target (3.5% with 0 buffer cover).
    const cap = await PegController.dynamicCapBps();
    expect(cap).to.be.gte(350); // expectedBaseYieldBps default
  });

  it("redemption works at par when treasury is healthy", async () => {
    const f = await fixture();
    const { signers, mocks, contracts } = f;
    const { governor, arb } = signers;
    const { weth } = mocks;
    const { ETHR, Treasury } = contracts;

    await ETHR.connect(governor).setWhitelist(arb.address, true);
    await weth.connect(arb).deposit({ value: 10n * WAD });
    await weth.connect(arb).approve(await ETHR.getAddress(), 10n * WAD);
    await ETHR.connect(arb).mint(10n * WAD, 0, arb.address);

    const ethrBal = await ETHR.balanceOf(arb.address);
    const wethBefore = await weth.balanceOf(arb.address);

    // Redeem half.
    const half = ethrBal / 2n;
    const quote = await ETHR.quoteRedeem(half);
    await ETHR.connect(arb).redeem(half, quote, arb.address);

    const wethAfter = await weth.balanceOf(arb.address);
    expect(wethAfter - wethBefore).to.equal(quote);

    // Treasury still solvent → RV still par.
    expect(await Treasury.redemptionValue()).to.equal(WAD);
  });
});
