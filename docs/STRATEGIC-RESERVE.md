# StrategicReserve

`src/treasury/StrategicReserve.sol`

## What it is

A standalone, immutable, governor-timelocked reserve of WETH (and optionally
ETHX) accumulated from FeeSplitter. Modelled on the MicroStrategy / STRC
reserve pattern: the reserve accumulates passively, never trades
automatically, and can only be deployed via a queued proposal that respects
a fixed delay and per-action cap.

## Trust model

| Property              | Value                       | Why |
|-----------------------|-----------------------------|-----|
| `governor`            | Immutable address           | Multisig recommended; rotating governor requires deploying a new reserve. |
| `EXECUTION_DELAY`     | Immutable, 1–14 days        | Default 48h. Holders observe queued proposals and can exit before any outflow. |
| `EXECUTION_GRACE`     | Immutable, 1h–30 days       | Default 7d. After this, stale proposals expire and can be cleared by anyone. |
| `MAX_PER_ACTION_BPS`  | Immutable, (0, 10_000]      | Default 10%. Caps the fraction of the reserve a single proposal can move. |

The combination of (immutable delay) + (immutable cap) bounds the worst-case
outflow under full governor compromise:

- Worst-case rate: `MAX_PER_ACTION_BPS` of remaining balance every
  `EXECUTION_DELAY` seconds.
- With defaults (10% / 48h): even a fully compromised multisig requires
  ~7 sequential proposals over ~14 days to deplete the reserve below 50%.
- Holders see every queued proposal on-chain with full payload + countdown.

## What deployment means

A proposal is a tuple:

```
queue(IERC20 asset, address recipient, uint256 amount, string memo)
```

Recipient must be a **contract** (extcodesize > 0 checked at queue time;
EOAs rejected). Typical recipients:

- LiquidityManager — for new V3 positions or expansions
- An ETHX buyback contract — pre-disclosed, audited, deterministic route
- A migration vehicle — moves to a new reserve contract version
- Yield adapter — to deploy reserve WETH into Aave/Morpho/etc. with
  yield routed back

Memos are stored on-chain and emitted in `ProposalQueued`, so monitoring
tools can index governor intent.

## Lifecycle

```
queue ──── delay ────▶ executable ── grace ──▶ expired (anyone can clear)
   ↓
 cancel (governor anytime while Queued)
```

- `queue(asset, recipient, amount, memo)` — governor only
- `execute(id)` — governor only, after delay, before expiry. Re-checks cap
  at execute time (balance may have changed since queue).
- `cancel(id)` — governor only, while Queued.
- `expirePermissionless(id)` — anyone, after grace. Cleans up dead queued
  proposals.

## What it DOES NOT do

- No emergency drain. No `rescue` function. No `setGovernor`.
- No swap. The reserve holds whatever assets are sent. Deploying into a
  swap is itself a proposal that sends to a swap-executor contract.
- No automatic action on receipt. `notifyReceive` is a courtesy event
  emitter for off-chain accounting only.

## Suggested configuration

| Parameter            | Default        |
|----------------------|----------------|
| `EXECUTION_DELAY`    | 172800 (48h)   |
| `EXECUTION_GRACE`    | 604800 (7d)    |
| `MAX_PER_ACTION_BPS` | 1000 (10%)     |

For aggressive growth phases, the protocol can deploy a *second* reserve
with longer delays for strategic positions, and route a portion of fees
there. Reserves don't communicate — there is no aggregator. By design.

## Tests

`test/js/unit/25-strategic-reserve.test.js` — 28 tests covering constructor
validation (all delay/grace/cap bounds), queue validation (zero asset /
recipient / amount, EOA rejection, cap enforcement), execute lifecycle
(too-early, expired, double-execute, cap re-check), cancel, permissionless
expire, view consistency, and immutability of the privileged surface.
