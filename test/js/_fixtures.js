// SPDX-License-Identifier: MIT
// Shared test fixture: deploys the entire protocol via ProtocolFactory and
// returns labelled handles. Used by unit + integration test suites.

const { ethers } = require("hardhat");

const WAD = 10n ** 18n;

async function deployProtocol(opts = {}) {
  const [deployer, governor, guardian, perfFeeReceiver, arb, alice, bob] =
    await ethers.getSigners();

  // ---- Mocks --------------------------------------------------------------
  const MockWETH = await ethers.getContractFactory("MockWETH");
  const weth = await MockWETH.deploy();
  await weth.waitForDeployment();

  const MockERC20 = await ethers.getContractFactory("MockERC20");
  const usdc = await MockERC20.deploy("USD Coin (Mock)", "USDC", 6);
  await usdc.waitForDeployment();

  const initialEthUsd = (opts.ethUsd ?? 3000n) * 10n ** 8n;
  const MockChainlinkFeed = await ethers.getContractFactory("MockChainlinkFeed");
  const ethUsdFeed = await MockChainlinkFeed.deploy(initialEthUsd, 8);
  await ethUsdFeed.waitForDeployment();

  const MockAaveV3Pool = await ethers.getContractFactory("MockAaveV3Pool");
  const aavePool = await MockAaveV3Pool.deploy(await weth.getAddress());
  await aavePool.waitForDeployment();

  const MockSwapRouter = await ethers.getContractFactory("MockSwapRouter");
  const swapRouter = await MockSwapRouter.deploy();
  await swapRouter.waitForDeployment();

  const MockPriceProvider = await ethers.getContractFactory("MockPriceProvider");
  const ethxProvider = await MockPriceProvider.deploy();
  const ethrProvider = await MockPriceProvider.deploy();
  await ethxProvider.waitForDeployment();
  await ethrProvider.waitForDeployment();

  // ---- Sub-deployers ------------------------------------------------------
  const factories = await Promise.all([
    ethers.getContractFactory("ETHXDeployer"),
    ethers.getContractFactory("TreasuryDeployer"),
    ethers.getContractFactory("ETHRDeployer"),
    ethers.getContractFactory("SETHRDeployer"),
    ethers.getContractFactory("EngineDeployer"),
    ethers.getContractFactory("SupportDeployer"),
  ]);
  const [ETHXDep, TDep, EDep, SDep, EngDep, SupDep] = factories;

  const ethxDep     = await ETHXDep.deploy();
  const treasuryDep = await TDep.deploy();
  const ethrDep     = await EDep.deploy();
  const sethrDep    = await SDep.deploy();
  const engineDep   = await EngDep.deploy();
  const supportDep  = await SupDep.deploy();
  await Promise.all([
    ethxDep.waitForDeployment(),
    treasuryDep.waitForDeployment(),
    ethrDep.waitForDeployment(),
    sethrDep.waitForDeployment(),
    engineDep.waitForDeployment(),
    supportDep.waitForDeployment(),
  ]);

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

    pegEpochLength:     opts.pegEpochLength     ?? 86_400n,
    initialDividendBps: opts.initialDividendBps ?? 350,
    atmEpochLength:     opts.atmEpochLength     ?? 86_400n,
    atmEpochIssueCap:   opts.atmEpochIssueCap   ?? 1_000n * WAD,
    sethrCooldown:      opts.sethrCooldown      ?? 7n * 86_400n,
    sethrVesting:       opts.sethrVesting       ?? 14n * 86_400n,
    bufferTargetMonths: opts.bufferTargetMonths ?? 6,

    ethxInitialHolders: opts.ethxInitialHolders ?? [governor.address],
    ethxInitialAmounts: opts.ethxInitialAmounts ?? [1_000_000n * WAD],
  };

  const tx = await factory.deploy(params);
  const receipt = await tx.wait();
  const evt = receipt.logs
    .map((l) => { try { return factory.interface.parseLog(l); } catch { return null; } })
    .find((p) => p && p.name === "Deployed");
  const d = evt.args.d;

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
    signers: { deployer, governor, guardian, perfFeeReceiver, arb, alice, bob },
    mocks:   { weth, usdc, ethUsdFeed, aavePool, swapRouter, ethxProvider, ethrProvider },
    contracts: {
      ETHX, Treasury, ETHR, SETHR, YieldDistributor,
      PegController, JuniorATM, NAVOracle, Buffer_, AaveAdapter,
    },
    addrs: d,
    params,
    factory,
  };
}

/// Convenience: arb mints `ethIn` worth of ETHR (using WETH wrap → mint).
async function mintEthrFromArb(f, ethIn) {
  const { signers, mocks, contracts } = f;
  const { arb, governor } = signers;
  if (!(await contracts.ETHR.isWhitelisted(arb.address))) {
    await contracts.ETHR.connect(governor).setWhitelist(arb.address, true);
  }
  await mocks.weth.connect(arb).deposit({ value: ethIn });
  await mocks.weth.connect(arb).approve(await contracts.ETHR.getAddress(), ethIn);
  return contracts.ETHR.connect(arb).mint(ethIn, 0, arb.address);
}

/// Convenience: advance time and mine a block.
async function advanceTime(seconds) {
  await ethers.provider.send("evm_increaseTime", [Number(seconds)]);
  await ethers.provider.send("evm_mine", []);
}

/// Convenience: refresh the mock chainlink feed's updatedAt to "now".
async function refreshFeed(mocks, newAns) {
  const cur = await mocks.ethUsdFeed.answer();
  await mocks.ethUsdFeed.setAnswer(newAns ?? cur);
}

module.exports = {
  WAD,
  deployProtocol,
  mintEthrFromArb,
  advanceTime,
  refreshFeed,
};
