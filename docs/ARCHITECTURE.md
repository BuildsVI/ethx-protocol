# ETHR / ETHX Protocol — Architecture

ETHR is an Ethereum-native, par-targeting, ETH-collateralized two-tranche
protocol. It separates senior par-stable exposure (**ETHR**, target $1) from
junior equity exposure (**ETHX**) and pays a dynamic, on-chain dividend to
sETHR stakers. It draws design inspiration from MicroStrategy's STRC
preferred-stock mechanic and from Apyx Finance's apxUSD / apyUSD tranche
model — adapted for ETH-denominated collateral instead of BTC.

The protocol is honest by design: **ETHR is par-targeting, not par-guaranteed**.
If the treasury is ever underwater, redemption value floats down pro-rata and
seniors share the loss after junior is fully wiped. This document explains how
the pieces fit.

---

## 1. Conceptual model

```
                   ┌──────────────────────────────────────────┐
                   │            ETHX (junior + hub)           │
                   │   ERC20Votes; canonical module registry  │
                   └──────────────────────────────────────────┘
                                    ▲
                                    │ all modules registered here
        ┌───────────────┬───────────┼────────────────┬──────────────┐
        │               │           │                │              │
   ┌────▼────┐   ┌──────▼────┐  ┌───▼────┐   ┌───────▼────────┐  ┌──▼──────┐
   │  ETHR   │   │   sETHR   │  │Treasury│   │  YieldDistrib. │  │PegCtrl  │
   │ senior  │   │  ERC4626  │  │ WETH + │   │  cap + vest    │  │3 levers │
   │ par USD │   │  vault    │  │adapters│   │  → mint ETHR   │  │poke()   │
   └─────────┘   └───────────┘  └────────┘   └────────────────┘  └─────────┘
        ▲              ▲             │                ▲              ▲
        │              │             ▼                │              │
        │              │      ┌──────────┐            │              │
        │              │      │ Aave v3  │            │              │
        │              │      │ Adapter  │            │              │
        │              │      └──────────┘            │              │
        │              │                              │              │
   ┌────┴───┐   ┌──────┴─────┐    ┌────────────┐ ┌───┴──────┐ ┌─────┴────┐
   │ arbs   │   │  stakers   │    │ NAV Oracle │ │  Buffer  │ │JuniorATM │
   │mint/red│   │ + cooldown │    │ chainlink  │ │   USDC   │ │  mNAV    │
   └────────┘   └────────────┘    │   +TWAP    │ └──────────┘ └──────────┘
                                  └────────────┘
```

### Roles

| Token | What it represents | Holder receives |
| ----- | ------------------ | --------------- |
| **ETHR** | One unit of senior claim, target value $1 USD. | Floating-RV redemption from Treasury, optional sETHR yield |
| **sETHR** | ERC-4626 share of the ETHR savings vault | Dividend yield (linear vest), cooldown unstake |
| **ETHX** | Junior equity (also the hub contract) | NAV appreciation from harvested yield + mNAV accretion |

### Honesty constraints

1. **Floating redemption value.** When TCV in USD drops below the senior par
   liability, `Treasury.redemptionValue()` returns `tcvUSD * 1e18 / ethrSupply`
   (pro-rata haircut). The UI must surface RV clearly. No bailout fund pretends
   otherwise.
2. **Dynamic dividend cap.** `PegController.dynamicCapBps` is computed every
   epoch as `expectedBaseYieldBps + bufferCoverBps`. The cap **excludes**
   premium-derived income from JuniorATM, on purpose: we only commit to paying
   what the underlying yield + buffer carry can sustain even if premium = 0.
3. **Junior absorbs losses first.** Treasury's harvest skim is bounded by
   `max(hwm, seniorLiabilitiesWETH)`. Only the surplus above this floor is
   eligible for distribution.

---

## 2. Module breakdown

### 2.1 ETHX (`src/core/ETHX.sol`)

- ERC-20 + ERC-20Permit + ERC-20Votes (OZ v5).
- Constructor records `factory = msg.sender`. Every other module looks itself
  up via `ETHX.module(id)`, so the explorer sees the token as the "root" of
  the system.
- Lifecycle: **factory registers all modules** → **factory seeds initial
  supply** → **factory finalizes**. After finalize, the registry is immutable
  for the lifetime of the contract. The only post-finalize mint path is
  `mintFromATM`, gated to the JUNIOR_ATM module.

### 2.2 ETHR (`src/core/ETHR.sol`)

- Whitelisted primary market (`isWhitelisted[msg.sender]` required to mint).
- Mint: pulls WETH from caller, transfers all of it to Treasury (the fee
  portion stays as TCV — accretive to junior). Mints ETHR at par by computing
  `wethIn * ethUsd / 1e18` after the fee.
- Redeem: open to anyone; pays at `Treasury.redemptionValue()` (≤ par when
  underwater). Fees stay in Treasury.
- Hard guards: `mintCap`, fee ≤ 1%, denylist applied to both transfer paths.

### 2.3 sETHR (`src/core/SETHR.sol`)

- Standard ERC-4626 over ETHR underlying.
- **Cooldown unstake** (`cooldown(shares)` → `Ticket(id, owner, assets,
  readyAt, claimed)`). Frozen-at-init asset amount removes JIT exit risk.
- **Linear yield vesting**: `dropYield(amount)` (callable only by
  YieldDistributor) adds ETHR to the vault but excludes it from `totalAssets`
  until vested. Vest curve is linear over `vestingPeriod` (≤60d).
- Open `withdraw`/`redeem` exist for composability but revert under
  `strictMode = true` (governor toggle).

### 2.4 Treasury (`src/core/Treasury.sol`)

- WETH-denominated. Holds idle WETH and routes via pluggable
  `IYieldAdapter[]` (v1 ships `AaveV3Adapter`).
- NAV accounting:
  - `totalCollateralValue() = idle + Σ adapters.totalAssets()` (WETH).
  - `totalSeniorLiabilities() = ethrSupply * wethPerUSD / 1e18` (WETH).
  - `redemptionValue()` returns par when solvent, pro-rata otherwise.
- `harvest()` skims any TCV above `max(hwm, seniorLiabWETH)`, takes a
  performance fee (≤30%, default 10%) for the perf-fee receiver, forwards
  the rest to YieldDistributor.

### 2.5 YieldDistributor (`src/engine/YieldDistributor.sol`)

- Receives WETH (from `Treasury.harvest` or `JuniorATM` subsidy).
- Enforces the **dynamic dividend cap**: per year, distributes at most
  `dynamicCapBps × ETHR.totalSupply()` (in USD, converted via wethPerUSD).
- Capped distribution path:
  1. Approve ETHR for WETH.
  2. `ETHR.mint(wethAmount, 0, address(this))` (distributor is whitelisted at
     deploy).
  3. `sETHR.dropYield(ethrOut)` → starts a new vesting stream.
- Any uncapped remainder is "spilled" back to Treasury as idle WETH (treated
  as buffer for future epochs).

### 2.6 PegController (`src/engine/PegController.sol`)

Three levers, `poke()` is permissionless + rate-limited per `epochLength`:

1. **Dividend rate.** Adjusts `targetDividendBps` by `stepBps` toward par:
   - `dev ≤ lowerHysteresis` (e.g. -10 bps) → raise (capped by dynamic cap).
   - `dev ≥ upperHysteresis` (e.g. +10 bps) → lower.
2. **At-par windows.** Arms `atParMintOpen` when ETHR ≤ par − `|deep|` (e.g.
   −50 bps), `atParRedeemOpen` symmetric. (Front-end uses these as signals.)
3. **Redemption premium.** Sets `redemptionPremiumBps = 25` (0.25%) when
   deep-below to bonus arbs that close the gap.

Dynamic cap: `expectedBaseYieldBps + bufferCoverBps`, where:

```
bufferCoverBps = 100  if monthsOfCover ≥ 12
                 50  if monthsOfCover ≥  6
                  0  otherwise
```

### 2.7 JuniorATM (`src/engine/JuniorATM.sol`) — mNAV engine

When ETHX trades at a meaningful premium to its on-chain NAV
(`oracle.ethxPremiumBps() ≥ premiumThresholdBps`, default 5%), anyone can
call `execute(maxOut, minWeth)`:

1. Mint up to `epochIssueCap − usedThisEpoch` fresh ETHX to self.
2. Swap to WETH via `ISwapRouter`.
3. Split proceeds:
   - `subsidyShareBps` (default 50%) → YieldDistributor (subsidizes the
     senior dividend, **not** counted in the dynamic cap).
   - The rest → Treasury (accretive to NAV).

Hard guardrails: epoch issuance cap, slippage check on router output, and
NAVOracle.assertHealthy() must pass.

### 2.8 NAVOracle (`src/support/NAVOracle.sol`)

- `ethUsd()` reads Chainlink ETH/USD, normalizes to 1e18, enforces a
  heartbeat (default 1h) and `ans > 0`.
- `ethxUsd()` and `ethrUsd()` read pluggable `IPriceProvider`s (Uniswap v3
  TWAP in production) and fall back gracefully (NAV / par respectively) when
  unconfigured.
- `assertHealthy()` reverts when `Treasury.redemptionValue() <
  par − rvLowerBandBps`. Used as a circuit breaker by ATM + Peg controllers.

### 2.9 Buffer (`src/support/Buffer.sol`)

USD-stable reserve (USDC or sDAI) that funds dividend shortfalls.
`monthsOfCoverX100()` reports how many months of the **current** dividend
the buffer can carry. Drainable only by YieldDistributor.

### 2.10 AaveV3Adapter (`src/support/adapters/AaveV3Adapter.sol`)

- `IYieldAdapter` over Aave v3.
- `deposit(amount)` supplies WETH for aWETH 1:1 receipt.
- `withdraw(amount, to)` redeems aWETH.
- `totalAssets()` returns the live aWETH balance (which itself accrues
  interest in Aave's accounting).

---

## 3. Factory + lifecycle

`ProtocolFactory` orchestrates one-transaction deployment in three logical
phases:

1. Deploy core: ETHX (by ETHXDeployer), Treasury, ETHR, sETHR.
2. Deploy support: NAVOracle, Buffer, AaveV3Adapter.
3. Deploy engine: YieldDistributor, PegController, JuniorATM.

Then it registers all 8 modules in ETHX and calls `finalize()`. The factory
itself holds **no admin power** on the running system — only the governor
multisig does (rotates via `ETHX.setGovernor`).

### EIP-170 and EIP-3860

The total project code is large enough that earlier attempts at a monolithic
factory exceeded both EIP-170 (deployed-contract 24 KB) and EIP-3860 (initcode
49 KB). The shipped design splits responsibility across **six sub-deployers**
(one per heavyweight contract). The orchestrator's constructor takes them as
parameters so its own initcode stays well under 49 KB.

---

## 4. Security model

| Vector | Mitigation |
| ------ | ---------- |
| Oracle manipulation (Chainlink) | Heartbeat check (`ethUsdHeartbeat`); `ans > 0` check |
| Oracle manipulation (TWAP) | Pluggable provider abstracted behind `IPriceProvider`; governor can hot-swap |
| Sandwich on yield drop | Linear vesting (`dropYield`) + cooldown unstake |
| Premium-induced over-issuance | Per-epoch ATM cap + slippage check + permissionless trigger |
| Senior overcommit | Dynamic dividend cap excludes ATM income; bounded by base yield + buffer |
| Governance capture | Two-key model (governor + guardian); guardian can deny-list only |
| Reentrancy | `ReentrancyGuard` on every state-mutating external in Treasury/ETHR/sETHR/JuniorATM/YieldDistributor |
| OFAC compliance | Denylist hook in `ETHR._update` (transfer-time check) |

### Known trust assumptions

- Governor controls fees (≤ caps), adapters, oracle providers, heartbeats,
  step size, and `expectedBaseYieldBps`. We expect it to be a multisig +
  timelock.
- Guardian can only denylist (emergency OFAC compliance).
- The factory address held in `ETHX.factory` is immutable; it's the only
  caller that can call `registerModule` / `finalize`.
- Chainlink ETH/USD on mainnet has known liveness + a 1-hour heartbeat; on
  Base Sepolia the test address is updated less frequently — adjust
  `setEthUsdHeartbeat` if needed.

---

## 5. Repository layout

```
src/
├── core/
│   ├── ETHX.sol              # junior token + registry hub
│   ├── ETHR.sol              # senior par-stable token
│   ├── SETHR.sol             # ERC-4626 savings vault
│   └── Treasury.sol          # WETH treasury + NAV accounting
├── engine/
│   ├── YieldDistributor.sol  # dividend pipe (cap + vest)
│   ├── PegController.sol     # three-lever peg defense
│   └── JuniorATM.sol         # mNAV engine
├── support/
│   ├── NAVOracle.sol         # chainlink + TWAP providers
│   ├── Buffer.sol            # USDC reserve
│   └── adapters/
│       └── AaveV3Adapter.sol # WETH → Aave v3
├── factory/
│   ├── ProtocolFactory.sol   # orchestrator
│   ├── ETHXDeployer.sol      # deploys ETHX, holds registration rights
│   ├── TreasuryDeployer.sol  # deploys Treasury
│   ├── ETHRDeployer.sol      # deploys ETHR
│   ├── SETHRDeployer.sol     # deploys sETHR
│   ├── EngineDeployer.sol    # deploys YieldDist + Peg + JuniorATM
│   └── SupportDeployer.sol   # deploys NAVOracle + Buffer + AaveAdapter
├── interfaces/
│   ├── IETHX.sol, IETHR.sol, ISETHR.sol, ITreasury.sol,
│   ├── IYieldDistributor.sol, IPegController.sol, IJuniorATM.sol,
│   ├── INAVOracle.sol, IBuffer.sol, IPriceProvider.sol, ISwapRouter.sol,
│   ├── IYieldAdapter.sol
│   └── external/
│       ├── IWETH.sol, IAaveV3Pool.sol, IAggregatorV3.sol
└── lib/
    └── Errors.sol            # centralized custom errors

test/
├── js/
│   ├── _fixtures.js          # shared deploy fixture
│   ├── 01-deploy-and-flow.test.js   # smoke + end-to-end happy path
│   ├── 02-deploy-script.test.js     # deploy script param shape
│   ├── unit/                 # one file per module (10-…, 11-…, …, 18-…)
│   ├── integration/          # 20-full-cycle (deposit→…→claim, crash, mNAV)
│   └── invariant/            # 30-invariants (NAV / supply / cap / pps)
└── mocks/                    # MockWETH, MockERC20, MockChainlinkFeed,
                              # MockAaveV3Pool, MockSwapRouter, MockPriceProvider

script/
├── deploy.js                 # main deploy (uses sub-deployers + factory)
├── addresses.js              # external integration addresses per chain
└── deploy-testnet-mocks.js   # bootstraps mocks on a fresh testnet
```

---

## 6. Test pyramid (all passing — 70 tests in ≈5s)

- **Smoke** (`01-deploy-and-flow.test.js`, 6 tests): full factory deploy + 8
  module registry + ETHR mint + Aave routing + harvest + vest + poke + redeem.
- **Deploy script** (`02-deploy-script.test.js`, 1 test): parameter shape
  matches the production deploy script.
- **Unit** (`unit/10..18`, 48 tests): one file per module covering all access
  control, edge cases, governance config, and accounting paths.
- **Integration** (`integration/20`, 3 tests): the full lifecycle (deposit →
  stake → yield → harvest → vest → cooldown → claim), an ETH-crash scenario,
  and the mNAV engine cycle.
- **Invariants** (`invariant/30`, 4 tests): randomized action sequences
  checking solvency, supply conservation, sETHR price-per-share monotonicity,
  ATM epoch cap, and `targetDividend ≤ dynamicCap`.

Run them all:

```
npx hardhat compile
npx hardhat test
```
