# Governance — deployer owns everything (no multisig)

**Decision :** the deployer EOA
`0x0000000000000000000000000000000000000000` is the **permanent** owner of the
entire protocol. **No Safe, no multisig, no migration.** This document is the
authority map, how the deploy achieves it, the honest trust cost, and — the
reason for the choice — how to **recover accumulated value if the protocol
winds down**.

---

## 1. Authority map (verified against `src/`)

Everything resolves to the deployer:

| Class | Contracts | Authority source | Set by |
|------|-----------|------------------|--------|
| **A — delegated to ETHX** | ETHR, sETHR, Treasury, Buffer, YieldDistributor, PegController, JuniorATM, NAVOracle | `onlyGovernor` reads `ethx.governor()`; ETHR also `ethx.guardian()` | `addresses.js` `governor`/`guardian` (deploy.js) |
| **B — own `Ownable2Step`** | Issuer, ETHXStaking, ETHXZapper, LiquidityManager | `owner` set at construction | `addresses.js` `governor` (deploy.js) |
| **C — immutable governor** | StrategicReserve | `immutable governor` | `GOVERNOR` env of `deploy-extensions.js` |
| **D — ownerless** | FeeSplitter | none (fully immutable) | — |

Because Class A all read `ETHX.governor()` live, the deployer governs 8
contracts through one address. Class B are owned directly by the deployer.
Class C (the reserve) is governed by whatever `GOVERNOR` was passed to
`deploy-extensions.js`. Class D has no owner by design.

## 2. How the deploy makes the deployer own everything

1. **Core + periphery:** `script/addresses.js → mainnet` already has
   `governor = guardian = deployer`. `deploy.js` wires every `Ownable` owner
   and the ETHX governor/guardian to that address. With
   `AUTO_POST_DEPLOY=1` (deployer == governor) the post-deploy setup
   (whitelist Issuer + YieldDistributor, `Treasury.addAdapter`) runs
   automatically.
2. **Extensions:** run with **`GOVERNOR=<deployer>`** so
   `StrategicReserve.governor == deployer` (immutable). FeeSplitter is
   ownerless — nothing to set.
3. **Verify (DEPLOY_PROMPT step 16):** confirm `ETHX.governor()`,
   `ETHX.guardian()`, `Issuer.owner()`, `ETHXStaking.owner()`,
   `ETHXZapper.owner()`, `LiquidityManager.owner()`, and
   `StrategicReserve.governor()` all `== deployer`.

No transfer calls, no accept steps, no Safe.

## 3. Trust cost (disclose this — do not hide it)

A single hot key holds **full authority**: fees, adapters, oracle sources,
pause/denylist, LP custody, and reserve proposals. This is exactly the
"maximally trusted" configuration (**Option C**). Consequences:

- If the key is compromised, an attacker inherits everything the deployer can
  do (subject to the immutable bounds below).
- There is no second signer to stop a mistake or a theft.
- Users must be told, plainly, that the protocol is operated by a single EOA.
  Keep `web-static/governance.html` "Privilege surface" honest.

**Immutable bounds that still protect users even under key compromise:**

- `LiquidityManager.mustLockBy` — after the 24h emergency window,
  `emergencyRemoveLiquidity` is permanently dead; and after `lockUntil`, the
  LP cannot be removed until the lock expires.
- `StrategicReserve` — `queue`/`execute` only pay **contract** recipients,
  with a 48h delay and 10%/action cap. The reserve **cannot** be swept to an
  EOA in one move, even by the governor. There is no `setGovernor`, no
  emergency drain.
- `ETHR` fees capped ≤ 1%; ETHX post-finalize mint restricted to JuniorATM.

### Key-safety (mandatory since there's no multisig)

- Store the deployer key in **cold storage / hardware wallet**; never paste it
  anywhere but a local `.env` you control.
- Keep an offline backup (paper + metal) in a separate location.
- Consider a **watch-only** monitor that alerts on any privileged call or
  unexpected `Transfer` from the protocol contracts.
- Losing the key = losing all recovery ability described below.

## 4. Recovering value on wind-down ("if the protocol dies after X years")

This is the reason for the deployer-owns-all choice. Where the accumulated
value sits and how to get it back:

| Source | Where it accrues | Recoverable? | How |
|--------|------------------|--------------|-----|
| **Ops 15%** of LP fees | ops wallet `0xFE46…a451` (EOA) | ✅ immediately | it's already in your EOA; just spend it |
| **LP position** (the seeded 500M ETHX + 1 WETH + its earned fees not yet collected) | `LiquidityManager` NFT | ✅ after the 365d lock | as owner, call `recoverAfterUnlock()` once `lockUntil` passes. **Do NOT renounce LiquidityManager** or this is lost forever |
| **Staking 60%** of LP fees | `ETHXStaking` (paid to stakers as WETH) | ⚠️ partial | already-notified rewards belong to stakers; `rescue()` (onlyOwner) can pull only non-staked/non-committed tokens — do not treat staker rewards as recoverable |
| **Reserve 25%** of LP fees + ETHX | `StrategicReserve` | ✅ but not to an EOA directly | see below |

### Recovering the StrategicReserve

The v1.0 reserve is deliberately **un-drainable to an EOA**. Two paths:

- **(a) Contract-recipient route (works today, no new audit).** Deploy a
  minimal, pre-disclosed **recovery contract** that forwards whatever it
  receives to your EOA. Then, as governor, `queue → wait 48h → execute`
  transfers to that contract, repeatedly (10%/action cap ⇒ ~10 executes over
  ~2 weeks to drain it). Holders see every proposal on-chain — that
  transparency is the point.
- **(b) v1.1 sunset (the purpose-built feature).** The already-written
  `docs/ADDENDUM-RESERVE-v1.1.md` adds a **sunset**: after a fixed inactivity
  period the governor calls `triggerSunset()` then `sunsetSweep()` to move the
  whole reserve to a **pre-disclosed EOA** in one shot (no cap, no delay).
  Set `SUNSET_DESTINATION = deployer`. This is literally the "recover
  everything if it dies" mechanism — but it is a **separate, post-audit
  upgrade** and is **not** part of the v1.0 deploy. Ship it later if you want
  one-call reserve recovery instead of the ~2-week contract route.

> If reserve wind-down recovery matters to you, plan for v1.1 after launch.
> v1.0 alone recovers ops + LP directly and the reserve only via route (a).

## 5. What intentionally stays fixed

- `LiquidityManager.recoveryReceiver` — immutable = deployer (LP emergency
  destination during the 24h window).
- Reserve delay/cap and FeeSplitter split — immutable per deploy.
- These do not change under the deployer-owns-all model; they are contract
  constants, not governance settings.

## 6. If you ever change your mind

Adding a Safe **later** is possible for Class A + B (rotate `ETHX.setGovernor`
/ `setGuardian` and `transferOwnership`/`acceptOwnership` on the four Ownable
contracts) — but **not** for the StrategicReserve, whose governor is
immutable. Moving the reserve to a Safe would require deploying a new reserve
and migrating funds through the 48h/10% queue. So decide the reserve governor
before the extensions deploy; today that decision is: **the deployer.**
