// External integration addresses per chain. Edit before deploying.
//
// For testnets (Base Sepolia, Sepolia) you'll need to provide your own mock
// versions of Aave/router/feed if the real ones don't exist at these
// addresses. The smoke test script in scripts/deploy-testnet-mocks.js can
// help bootstrap a fresh testnet environment.
//
// Verify ALL addresses against official docs before running mainnet:
//   - WETH:           https://docs.uniswap.org/contracts/v3/reference/deployments
//   - Aave v3 Pool:   https://aave.com/docs/resources/addresses
//   - Chainlink feed: https://data.chain.link/feeds
//   - Uniswap V3:     https://docs.uniswap.org/contracts/v3/reference/deployments

module.exports = {
  // ---- Ethereum mainnet --------------------------------------------------
  // THIS IS THE TARGET LAUNCH NETWORK.
  mainnet: {
    weth:         "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2",
    aaveV3Pool:   "0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2",
    ethUsdFeed:   "0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419", // Chainlink ETH/USD 8 decimals
    swapRouter:   "0xE592427A0AEce92De3Edee1F18E0157C05861564", // Uniswap V3 SwapRouter
    bufferReserve:"0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", // USDC

    nonfungiblePositionManager: "0xC36442b4a4522E871399CD717aBDD847Ab11FE88", // Uniswap V3 NPM
    lpFeeTier:                  10000, // 1.00% — chosen to maximise protocol revenue per swap

    // ---- Privileged roles -------------------------------------------------
    // Ownership model (DECIDED): the deployer EOA owns EVERYTHING, permanently.
    // No Safe / multisig, no migration. governor == guardian == lpRecovery ==
    // deployer. Run deploy-extensions.js with GOVERNOR=<deployer> so the
    // StrategicReserve governor is the deployer too. This maximises operator
    // control (incl. wind-down recovery) at the cost of single-hot-key trust.
    // See docs/GOVERNANCE.md.
    deployer:        "0x0000000000000000000000000000000000000000",
    governor:        "0x0000000000000000000000000000000000000000", // deployer owns all — no Safe
    guardian:        "0x0000000000000000000000000000000000000000",
    perfFeeReceiver: "0x0000000000000000000000000000000000000000",
    lpRecoveryReceiver: "0x0000000000000000000000000000000000000000",
    lpFeeReceiver:      "0x0000000000000000000000000000000000000000",

    // ---- Fee economics ---------------------------------------------------
    // Every swap pays 1.0% to the Uniswap V3 LP (lpFeeTier above). Those
    // fees accrue to the LiquidityManager position and are routed by
    // FeeSplitter to three buckets:
    //
    //   stakingBps  = 6000  → 60% to ETHXStaking (sETHR yield)
    //   opsBps      = 1500  → 15% to opsDest (protocol operations)
    //   (reserve)   = 2500  → 25% to StrategicReserve (timelocked)
    //
    // These are IMMUTABLE at FeeSplitter deploy time.
    stakingBps:  6000,
    opsBps:      1500,
    opsDest:     "0x0000000000000000000000000000000000000000",

    // ---- Genesis ETHX supply (v1.0 tokenomics — FINAL) -------------------
    // Total supply: 1,000,000,000 ETHX (1B). Target allocation:
    //   - 500,000,000 ETHX (50%) → Uniswap V3 ETHX/WETH LP seed
    //   - 500,000,000 ETHX (50%) → StrategicReserve (long-term reserve)
    //
    // IMPORTANT — why the full 1B is minted to the deployer here:
    // ETHX.seedInitialSupply() runs during the CORE deploy (script/deploy.js),
    // but StrategicReserve is only deployed later, in script/deploy-extensions.js.
    // At genesis-mint time the reserve address does not yet exist, and ETHX has
    // NO post-finalize mint path (only JuniorATM.mintFromATM). So the genesis
    // MUST mint the entire 1B to a known holder — the deployer — which then:
    //   1. keeps 500M for the LP seed (script/bootstrap-liquidity.js), and
    //   2. transfers 500M to StrategicReserve AFTER deploy-extensions.js runs
    //      (a plain ERC20 transfer).
    // The 500M/500M split is therefore enforced operationally post-deploy, not
    // by the genesis mint. Do NOT change this to two holders unless you switch
    // to a CREATE2 pre-computed reserve address (out of scope for v1.0).
    ethxInitialHolders: [
      "0x0000000000000000000000000000000000000000", // deployer receives the full 1B genesis, then splits 500M LP / 500M reserve
    ],
    ethxInitialAmounts: [
      // 1,000,000,000 ETHX total genesis supply (1e9 * 1e18 wei = 1e27).
      "1000000000000000000000000000",
    ],

    // Post-deploy allocation targets (documentation for the launch runbook;
    // not consumed by deploy.js — enforced by the operator via transfers).
    ethxLpSeedAmount:            "500000000000000000000000000", // 500M ETHX → LP
    ethxStrategicReserveAmount:  "500000000000000000000000000", // 500M ETHX → StrategicReserve
  },

  // ---- Base mainnet (recommended launch venue) ---------------------------
  base: {
    weth:         "0x4200000000000000000000000000000000000006",
    aaveV3Pool:   "0xA238Dd80C259a72e81d7e4664a9801593F98d1c5",
    ethUsdFeed:   "0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70", // Chainlink ETH/USD on Base
    swapRouter:   "0x2626664c2603336E57B271c5C0b26F421741e481", // Uniswap V3 SwapRouter02 on Base
    bufferReserve:"0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", // USDC native on Base

    nonfungiblePositionManager: "0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1", // Uniswap V3 NPM on Base
    lpFeeTier:                  3000,

    governor:        "0x0000000000000000000000000000000000000000", // EDIT
    guardian:        "0x0000000000000000000000000000000000000000", // EDIT
    perfFeeReceiver: "0x0000000000000000000000000000000000000000", // EDIT
    lpRecoveryReceiver: null,
    lpFeeReceiver:      null,

    ethxInitialHolders: [/* EDIT */],
    ethxInitialAmounts: [/* EDIT */],
  },

  // ---- Base Sepolia testnet ----------------------------------------------
  baseSepolia: {
    weth:         "0x4200000000000000000000000000000000000006",
    aaveV3Pool:   "0x0000000000000000000000000000000000000000", // EDIT or deploy mock via scripts/deploy-testnet-mocks.js
    ethUsdFeed:   "0x4aDC67696bA383F43DD60A9e78F2C97Fbbfc7cb1", // Chainlink ETH/USD on Base Sepolia
    swapRouter:   "0x0000000000000000000000000000000000000000", // EDIT or use mock
    bufferReserve:"0x036CbD53842c5426634e7929541eC2318f3dCF7e", // Base Sepolia USDC

    nonfungiblePositionManager: "0x27F971cb582BF9E50F397e4d29a5C7A34f11faA2", // Uniswap V3 NPM on Base Sepolia
    lpFeeTier:                  3000,

    governor:        "0x0000000000000000000000000000000000000000",
    guardian:        "0x0000000000000000000000000000000000000000",
    perfFeeReceiver: "0x0000000000000000000000000000000000000000",
    lpRecoveryReceiver: null,
    lpFeeReceiver:      null,

    ethxInitialHolders: [/* EDIT */],
    ethxInitialAmounts: [/* EDIT */],
  },

  // ---- Hardhat (in-process) ----------------------------------------------
  // Deploys are not done here directly; use the test fixture instead.
  hardhat: null,
};
