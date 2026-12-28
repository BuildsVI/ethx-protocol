# ⛑ Emergency runbook — fast full halt + refund

If the platform or the token misbehaves during the launch window, we pull ALL
liquidity back to the deployer so trading stops, then refund holders pro-rata.

## The one button

```bash
npx hardhat run script/emergency-remove.js --network mainnet
```

That single command (`script/emergency-remove.js`), in order:

1. `LiquidityManager.emergencyRemoveLiquidity(0,0)` → **100% of the LP (ETHX +
   WETH + uncollected fees) goes to the deployer** `0x6C16…BbAA9`
   (`recoveryReceiver`, immutable). With ~0 liquidity left, pool swaps revert /
   hit catastrophic slippage → **trading is halted.**
2. `Issuer.pause()` → stops ETH→ETHR→sETHR.
3. `ETHXZapper.pause()` → stops ETH→ETHX→stake.

It does **not** pause `ETHXStaking` — stakers must stay able to unstake/claim.
It prints the exact ETHX/WETH amounts that landed back at the deployer.

Variants:
- `LIQUIDITY_ONLY=1 …` → only pull liquidity (single tx, absolute fastest).
- `PRIORITY_GWEI=5 …` → bump the priority fee so it lands in the next block.

## How to trigger it (in this chat)

Say **"EMERGENCIA"** (or "pull the liquidity"). I run the one command
immediately — no long back-and-forth. You'll get the tx hash + the recovered
amounts back in one message. That's the ≤2-3 message flow you asked for.

## Hard constraints (know these BEFORE you need them)

`emergencyRemoveLiquidity` is a **time-boxed** primitive, on purpose:

- ✅ Works only **before `mustLockBy`** = seed time + `LP_EMERGENCY_WINDOW_SECONDS`
  (set to the **7-day max** in `.env`). After that timestamp it is
  **permanently dead** on-chain.
- ✅ Works only while the LP is **not locked**. Once you call
  `LiquidityManager.lockUntil(...)`, the emergency button is gone for good
  (that's the whole point of the lock — it's the trust signal for traders).
- So the sequence is: **seed → test during the window (button live) → only
  `lockUntil` once you're confident.** Don't lock until you've tested.
- The script checks all of this and refuses with a clear message if the window
  expired or the LP is locked.

## After the pull: refund holders

The ETHX + WETH are now at the deployer. Refund with `script/refund.js`, which
reads a JSON of who is owed what and sends WETH from the deployer, logging every
transfer for an auditable trail.

1. Snapshot holders at the block just before the emergency tx (ETHX holders +
   pool state). Build `refund-input.json`:
   ```json
   {
     "snapshotBlock": 12345678,
     "lpRemovalTx": "0x…",
     "totalDueWeth": "…",
     "holders": [ { "address": "0x…", "wethDue": "1.23" }, … ]
   }
   ```
2. Dry-run first:
   ```bash
   HOLDERS_FILE=refund-input.json DRY_RUN=1 npx hardhat run script/refund.js --network mainnet
   ```
3. Broadcast (drop `DRY_RUN`). Every transfer is logged to `refunds/<ts>.json`.

I can build the holder snapshot from chain (ETHX Transfer events + the LP
removal amounts) and generate `refund-input.json` when the moment comes — it is
not needed until an emergency actually happens.

## Dry-run it before launch (recommended)

During the fork dry-run (LAUNCH-DAY step 3, anvil fork), after seeding on the
fork, run `emergency-remove.js --network localhost` once to see the full halt
work end-to-end with real amounts before mainnet.
