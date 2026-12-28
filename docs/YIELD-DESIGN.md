# Yield design

The protocol has **two parallel yield streams**, one per tranche. They are
independent of each other — funded from different sources, paid in different
ways, and assumed by different risk profiles. Holders pick which they want.

## Quick map

| Token   | Tranche | What it is                                  | Yield source                              | How yield is received                | Risk                                                  |
| ------- | ------- | ------------------------------------------- | ----------------------------------------- | ------------------------------------ | ----------------------------------------------------- |
| ETHR    | Senior  | Par-stable claim on Treasury (≈ $1 target)  | —                                         | None until staked                    | RV floats below $1 in stress; ETHX absorbs first      |
| sETHR   | Senior  | ERC-4626 vault wrapping ETHR                | Base Aave V3 yield via AaveV3Adapter      | Price-per-share grows (no rebase)    | Same as ETHR; redemption ≤ Redemption Value           |
| ETHX    | Junior  | Tradeable equity token (Uniswap V3)         | Performance fees + ATM income split       | Pay-as-staked via ETHXStaking        | Market price; first-loss; no par guarantee            |
| sETHX   | —       | Non-transferable receipt of ETHX stake      | (same as ETHX above)                      | WETH rewards drip linearly           | Same as ETHX; sETHX itself is non-transferable        |

## sETHR (senior) yield

**Source.** Treasury custodies user deposits. The `AaveV3Adapter` deploys idle
WETH into Aave V3 (Ethereum mainnet pool `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2`).
Yield accrues continuously on the aWETH balance.

**Path to the holder.**

```
Aave V3 (aWETH grows)
  → AaveV3Adapter.harvest()   (anyone can poke; pulls accrued interest as WETH)
  → Treasury (treasury receives WETH)
  → Engine.distribute()       (governor-called, weekly)
       ├── perfFee%  → perfFeeReceiver (used to seed ETHX rewards, see below)
       └── remainder → YieldDistributor
              → mints ETHR pro-rata to sETHR's holdings of ETHR
              → sETHR's `totalAssets` grows
              → price-per-share rises
              → holders' balance is unchanged, but each share is worth more ETHR
```

This is the standard ERC-4626 "share appreciation" pattern. Holders do not
need to claim. Withdrawal flow: `sETHR.cooldown(shares)` → wait 7 days →
`sETHR.claim(ticketId, receiver)` → receive ETHR → optionally `redeemETHR`
back to WETH/ETH via `Issuer` or the `PegController`.

**Risk.** sETHR is *senior*. In adverse Treasury performance:
1. The buffer (USDC reserve ≥ 6 months of target dividend) is drawn first.
2. Then ETHX absorbs losses (its claim on TCV is the residual after ETHR's RV).
3. Only after ETHX is exhausted does sETHR's RV fall below par.

In other words, sETHR is *backed* but not *guaranteed*. The Redemption Value
of ETHR floats with Treasury performance.

## ETHX (junior) yield — `ETHXStaking`

**Source.** Two independent streams converge into the staking contract's
WETH reward balance:

1. **Performance fees.** `Engine.distribute()` routes `perfFeeBps` (e.g. 20%
   of net yield) to `perfFeeReceiver`. The governor multisig wires this to
   the `ETHXStaking` distributor address.
2. **At-The-Market (ATM) income.** When `JuniorATM` mints fresh ETHX above
   mNAV and sells it for WETH, the WETH proceeds (net of slippage and a
   small treasury cut) are routed to `ETHXStaking`.

Both are pushed into the staking contract by calling

```solidity
WETH.transfer(staking, amount);          // pre-transfer (anti-phantom)
staking.notifyRewardAmount(amount);       // distributor-only
```

The contract enforces `rewardRate * rewardsDuration ≤ WETH.balanceOf(staking)`,
so phantom notifications revert.

**Path to the holder.**

```
ETHX holder
  → approve ETHX → ETHXStaking
  → stake(amount)
  → contract mints sETHX 1:1 (non-transferable)
  → Synthetix rewardPerToken accrues over time
  → earned(account) grows
  → claim() / exit() → WETH payout
  → unstake() returns the ETHX
```

The zapper (`ETHXZapper`) bundles "buy ETHX on Uniswap + stake" into a single
transaction so new users can go from ETH to a yielding ETHX stake in one
click.

**Reward duration.** Default 7 days. Each `notifyRewardAmount` either starts
a new epoch (if previous expired) or extends the current one by the new amount
plus leftover, restretched over `rewardsDuration` from now. This is the
canonical Synthetix `StakingRewards` behaviour.

**Risk.** ETHX is *junior*. Its market price reflects:
- Market cap = NAV × (junior float) + speculative premium
- NAV = (TCV − ETHR.totalSupply × RV) / ETHX.junior_supply
- Drawdowns hit ETHX first. ETHX can trade at any market price independently
  of NAV. The yield from staking helps absorb realized P&L, but does not
  guarantee principal.

sETHX is non-transferable specifically so the NAV oracle remains correct —
otherwise transferring sETHX would create off-books ETHX claims that NAV could
not see.

## Why two streams, not one

A single combined stream would force a tradeoff between paying sETHR (senior)
and paying ETHX (junior). Splitting allows:

- **Senior stays predictable.** sETHR receives steady base yield. The
  governor can tune `perfFeeBps` over time to balance attractiveness of
  ETHX vs. expected returns on sETHR.
- **Junior accrues *premium* yield.** ETHX absorbs first loss, so it deserves
  excess return. Performance fees + ATM income are typically chunky and
  irregular — perfect for the Synthetix-style staker that smooths via
  `rewardsDuration`.
- **Senior is unaffected by junior demand.** sETHR APR does not depend on
  how many users stake ETHX. The two are decoupled.

## Configurable splits

The relevant knobs (all governor-controlled, no immutables):

| Param                            | Where set         | Effect                                                  |
| -------------------------------- | ----------------- | ------------------------------------------------------- |
| `perfFeeBps`                     | `Engine`          | % of distributed yield routed to performance pool       |
| `ethxStakingRewardsDuration`     | `ETHXStaking`     | Smoothing window for ETHX rewards                       |
| `rewardsDuration` reset cadence  | governor ops      | How often to call `notifyRewardAmount`                  |
| `atmEpochIssueCap`               | `JuniorATM`       | Daily cap on premium-to-NAV ETHX minting                |
| `bufferTargetMonths`             | `Buffer`          | Months of dividend held in USDC as senior cushion       |

## Operational checklist (per epoch, weekly)

1. `AaveV3Adapter.harvest()` — pull WETH from Aave.
2. `Engine.distribute()` — split into perfFee + sETHR yield.
3. `ETHXStaking.notifyRewardAmount(perfFeeAmount)` — fund junior rewards
   for the next 7 days (after pre-transferring WETH).
4. Verify `Buffer` USDC ≥ `bufferTargetMonths × targetDividendBps × ETHR.totalSupply`.
   Top up if necessary.

## What the frontend exposes

The `web/app/earn` page shows both tabs:

- **ETHX** — zap (ETH → ETHX → stake) + direct stake + claim.
- **sETHR** — deposit (ETH → ETHR → sETHR) + cooldown/claim.
- **Withdraw** — both flows under one selector.

The Analytics page surfaces TCV, RV, mNAV, sETHR price-per-share, ETHX
staking APR, claimable rewards, and historical Engine distributions.

## What the frontend does **not** promise

We do not display "fixed APR" anywhere. Both yields are variable and depend on
upstream realized performance. The UI shows the *currently-active reward rate
implied by `rewardRate × rewardsDuration / totalStaked`* — i.e. what the
contract is paying *now*, not a projection.
