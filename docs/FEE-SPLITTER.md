# FeeSplitter

`src/periphery/FeeSplitter.sol`

## What it is

A standalone, immutable, ownerless router that takes WETH collected from the
protocol's Uniswap V3 fee position and splits it across **three** fixed
destinations on an immutable ratio:

- **stakingDest** — the ETHXStaking contract. Receives `stakingBps / 10_000`
  of every `distribute()` call, via the Synthetix `notifyRewardAmount` flow
  (transfer then notify, so `periodFinish` advances correctly).
- **opsDest** — the protocol-operations wallet. Receives `opsBps / 10_000`
  as a raw `safeTransfer` (no notify hook).
- **reserveDest** — the StrategicReserve contract. Receives the remainder,
  `10_000 − stakingBps − opsBps`.

Plus a secondary path: `forwardSecondaryAsset()` sends any ETHX balance
(accruing from V3 fees on the ETHX side of the pool) raw to the reserve.

## Production split (v1.0 — FINAL)

| Leg          | bps    | Share | Destination                                  |
|--------------|--------|-------|----------------------------------------------|
| `stakingBps` | 6000   | 60%   | ETHXStaking (sETHR/sETHX WETH rewards)       |
| `opsBps`     | 1500   | 15%   | Ops wallet `0x0000000000000000000000000000000000000000` |
| reserve      | 2500   | 25%   | StrategicReserve (timelocked)                |

These three values are set in `script/addresses.js` (`stakingBps`, `opsBps`;
reserve is the residual) and baked into the FeeSplitter at construction. They
are **immutable** — see "Properties" below.

> Historical note: an earlier draft of this document described a two-leg
> 70/30 (staking/reserve) split. That was superseded before audit. The
> shipped contract and the mainnet config are the three-leg 60/15/25 split
> documented here.

## Why it exists

The Uniswap V3 pool that backs ETHX/WETH liquidity accrues fees in both
tokens of the pair. Those fees historically went to a single `feeReceiver`
on the LiquidityManager. We split that single receiver into three parallel
streams so the protocol can:

1. Pay ETHX stakers their share of LP volume (in WETH, via the standard
   Synthetix StakingRewards `notifyRewardAmount` flow), increasing real
   yield to junior holders without minting new ETHX.
2. Fund ongoing protocol operations from a fixed, on-chain-visible slice.
3. Accumulate a long-term reserve (in WETH and ETHX) modelled on the
   MicroStrategy / STRC reserve pattern — accumulated passively, deployed
   only via timelocked governor proposals.

This avoids two failure modes:

- **Operator promises**: a single `feeReceiver` controlled by a multisig
  works, but every split decision is then off-chain. With FeeSplitter the
  ratio is on-chain and immutable.
- **Pool mechanic surgery**: an alternative we rejected was making ETHX a
  fee-on-transfer token. That breaks Uniswap V3 math, breaks aggregator
  routing (1inch, 0x, Cowswap), and breaks CEX listings. FeeSplitter
  achieves the same economic effect without poisoning the token.

## Properties

- **No owner, no upgrade.** All three destinations and both ratios
  (`stakingBps`, `opsBps`) are constructor-only immutables. To change
  anything, deploy a new FeeSplitter and update `LiquidityManager.feeReceiver`
  (which only the LM owner can do).
- **Permissionless distribute.** Anyone can call `distribute()` and
  `forwardSecondaryAsset()`. The destinations are fixed, so caller identity
  doesn't affect where funds go. A keeper, the UI, or even a holder can
  trigger distribution without trusted operator availability.
- **Bps invariant at deploy.** Constructor reverts (`InvalidBps`) if
  `stakingBps + opsBps > 10_000`. The reserve leg is always the non-negative
  remainder.
- **Staking-asset sanity check.** Constructor reverts
  (`StakingAssetMismatch`) if `stakingDest.rewardsToken() != feeAsset`.
  Catches a misconfigured staking wiring before a single tx flows through.
- **Min-distribute floor.** Synthetix StakingRewards has a known pathology
  where notifying it with dust shrinks the active `rewardRate`. The
  `minDistribute` immutable makes `distribute()` revert (`BelowMinDistribute`)
  below the floor, preventing rate griefing.

## Distribution math

```
toStaking = (balance * stakingBps) / 10_000
toOps     = (balance * opsBps)     / 10_000
toReserve = balance - toStaking - toOps   // remainder absorbs rounding
```

With `stakingBps = 6000`, `opsBps = 1500`, a balance of 10 WETH produces
6 WETH to staking, 1.5 WETH to ops and 2.5 WETH to reserve. The split is
exact; integer-division rounding is credited to the reserve leg so every wei
lands in exactly one bucket.

The `previewDistribute()` view returns `(currentBalance, wouldGoToStaking,
wouldGoToOps, wouldGoToReserve, callable)` for UIs and keepers.

## Failure semantics

- `distribute()` reverts atomically if the staking contract's `notify` fails.
  No leg moves. This protects the reserve/ops legs from an inconsistent state
  where staking saw funds but didn't accept them.
- `distribute()` reverts (`BelowMinDistribute`) if the balance is below
  `minDistribute`.
- `forwardSecondaryAsset()` reverts (`NothingToForward`) if no secondary
  asset was configured or the balance is zero.
- Zero-value legs are skipped (no zero-amount transfers / notifies).

## Constructor

```solidity
constructor(
    IERC20  _feeAsset,        // WETH
    IERC20  _secondaryAsset,  // ETHX (may be address(0) to disable forwarding)
    address _stakingDest,     // ETHXStaking (must expose rewardsToken() == WETH)
    address _opsDest,         // ops wallet
    address _reserveDest,     // StrategicReserve
    uint16  _stakingBps,      // 6000
    uint16  _opsBps,          // 1500  (reserve = 10_000 - 6000 - 1500 = 2500)
    uint256 _minDistribute    // e.g. 1e15 (0.001 WETH)
)
```

## Suggested configuration

| Parameter        | v1.0 value     | Why |
|------------------|----------------|-----|
| `stakingBps`     | 6000 (60%)     | Bulk of LP fees pays ETHX stakers real WETH yield. |
| `opsBps`         | 1500 (15%)     | Fixed, on-chain-visible operations slice. |
| reserve (resid.) | 2500 (25%)     | Long-term reserve; residual builder. |
| `minDistribute`  | 0.001 WETH     | Avoids dust dilution of `rewardRate`. |
| `secondaryAsset` | ETHX           | Forwarded raw to reserve, not split. |

## Wiring

1. Deploy `StrategicReserve` first.
2. Deploy `FeeSplitter(weth, ethx, ETHXStaking, opsWallet, StrategicReserve,
   6000, 1500, 1e15)`.
3. Call `LiquidityManager.setFeeReceiver(feeSplitter)`. (Only the LM owner
   can do this.)
4. Anyone may now call `LiquidityManager.collectFees()` to pull V3 fees
   into the FeeSplitter, then `FeeSplitter.distribute()` to route the WETH
   leg and `FeeSplitter.forwardSecondaryAsset()` to sweep the ETHX leg to
   the reserve.

The `script/deploy-extensions.js` script automates steps 1-3 if you pass
`POINT_LIQUIDITY_MANAGER=1`. The split values come from the
`STAKING_BPS` / `OPS_BPS` / `OPS_DEST` env vars (defaults 6000 / 1500 /
required), matching `script/addresses.js`.

## Tests

`test/js/unit/24-fee-splitter.test.js` — covers constructor validation
(zero-address, bps invariant, staking-asset mismatch), three-leg distribute
math (incl. edge cases and rounding to reserve), atomic reverts, secondary
asset forwarding, `previewDistribute`, and immutability of the setter surface.
