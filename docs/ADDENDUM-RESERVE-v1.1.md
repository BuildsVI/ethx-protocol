# ETHX Protocol — StrategicReserve v1.1 Addendum

**Document type:** Audit addendum specification
**Author:** ETHX Protocol team
**Target reviewer:** external auditor
**Status:** Draft for review — **NOT deployment-ready until the reviewer implements and signs off**
**Base commit:** `7c02f02` (current audited bundle on `main`)
**Targets:** Ethereum mainnet

---

## 0. Purpose

This addendum specifies a v1.1 of `StrategicReserve` plus a new `ActivityRegistry` contract, designed to:

1. Reduce the existing `EXECUTION_DELAY` and increase the `MAX_PER_ACTION_BPS` to provide more operational flexibility for routine reserve deployments (buybacks, LP rebalancing, migration).
2. Add a **sunset mechanism**: if the protocol records zero on-chain activity for 30 consecutive days, the governor may trigger a sunset state and sweep the reserve to a pre-disclosed wallet for off-chain disposition.

The sunset mechanism is openly documented in the whitepaper and the contract source. It is **not a hidden backdoor**: it is a one-way state transition gated by an immutable inactivity precondition, with the destination address fixed at deployment and observable on-chain. It is modelled after the wind-down clauses in Yearn V1 vaults and several retired DeFi farms.

This addendum **does not** modify ETHR, ETHX, sETHR, the Aave adapter, the LiquidityManager fee logic, the Uniswap V3 LP fee tier, the FeeSplitter split percentages, or any pricing/oracle path.

---

## 1. Threat model summary

The current `StrategicReserve` at commit `7c02f02` guarantees holders:

- 48h observable window between any reserve disbursement being queued and executed.
- Per-action cap of 10% of the reserve balance.
- Contract-only recipients (EOA recipients are rejected).

After v1.1 holders will instead see:

- 24h observable window between queue and execute (reduced).
- Per-action cap of 35% (raised).
- Contract-only recipients **during normal operation** (unchanged).
- **After 30 days of recorded protocol inactivity**, the governor may trigger sunset and sweep the reserve to a pre-disclosed wallet (which may be an EOA, e.g. the governor's own).

Preserved protections:

- `EXECUTION_DELAY`, `MAX_PER_ACTION_BPS`, `sunsetDestination`, `SUNSET_INACTIVITY`, and `registry` are all immutable per deployment.
- All sunset transitions emit indexed events. Etherscan/Tenderly watchers can alert holders the moment `triggerSunset` is called or activity heartbeats stop being recorded.
- `triggerSunset` requires `registry.inactivityDuration() >= SUNSET_INACTIVITY`. The governor cannot force sunset while the protocol is alive.
- Sunset is a one-way transition. A heartbeat ping after sunset does not un-sunset.

Acknowledged centralisation risks (to be documented in the audit report):

- Loss of the governor key after sunset is triggered would permanently strand the reserve. The governor key must be backed up. We recommend rotating the governor to a multisig (Safe) before mainnet maturity; the v1.1 design is compatible with a multisig governor.
- A 35% cap combined with a 24h delay means the reserve can be drained by a compromised governor in ~3 sequential actions × 24h = ~72h of observable warning. This is the disclosed trade-off in exchange for operational flexibility.
- A premature sunset is impossible while any of the heartbeat-emitting contracts are being used. The risk is therefore not "early drain" but "stranded funds if the governor key is lost between deploy and the first activity".

---

## 2. New contract: `ActivityRegistry`

A new minimal contract whose only purpose is to record the timestamp of the most recent protocol activity event.

### 2.1 Storage

```
mapping(address => bool) public isAllowedCaller   // populated in constructor, read-only after
uint64 public lastActivity                         // updated by ping()
```

### 2.2 Constructor

```
constructor(address[] memory _allowedCallers)
```

- Reverts `EmptyCallerList` if `_allowedCallers.length == 0`.
- Reverts `ZeroAddress` if any caller is `address(0)`.
- Populates `isAllowedCaller[c] = true` for each entry.
- Sets `lastActivity = uint64(block.timestamp)`.

### 2.3 Functions

```
function ping() external
```

- Reverts `NotAllowedCaller` if `!isAllowedCaller[msg.sender]`.
- Sets `lastActivity = uint64(block.timestamp)`.
- Emits `Pinged(msg.sender, lastActivity)`.
- Gas target: < 25k in steady state.

```
function inactivityDuration() external view returns (uint64)
```

- Returns `uint64(block.timestamp) - lastActivity`. Constructor initialises `lastActivity` so underflow is unreachable in normal flow.

### 2.4 Events

```
event Pinged(address indexed caller, uint64 timestamp)
```

### 2.5 Errors

```
error NotAllowedCaller()
error ZeroAddress()
error EmptyCallerList()
```

### 2.6 Design rationale

- **Separate contract, not bolted onto `StrategicReserve`**: keeps the reserve's storage layout untouched for diff-clarity, and lets the registry be reused if other protocol components later want liveness signals.
- **Immutable allowlist** (populated in constructor, never mutated): prevents the governor from quietly adding or removing pingers after deployment. The full set is observable on-chain at deploy time.
- **No batched / multi-arg `ping`**: smallest possible attack surface.

---

## 3. Modified contract: `StrategicReserve` v1.1

### 3.1 Constructor signature

```
constructor(
    address _governor,
    uint64  _executionDelay,        // default 24h (was 48h)
    uint64  _executionGrace,        // unchanged, default 7 days
    uint16  _maxPerActionBps,       // default 3500 (was 1000)
    IActivityRegistry _registry,    // NEW
    address _sunsetDestination,     // NEW, immutable
    uint64  _sunsetInactivity       // NEW, default 30 days, bounded
)
```

Validation rules:

- `_executionDelay`: range `[1 hours, 14 days]`. (Floor reduced from `1 days` to allow the new 24h default; ceiling unchanged.)
- `_maxPerActionBps`: range `(0, 5000]`. (Ceiling reduced from `10000` to `5000` so the reserve can never be configured to drain in a single action.)
- `_registry`: must be a contract (`extcodesize > 0`).
- `_sunsetDestination`: must be non-zero. **May be an EOA.** This is the recovery wallet; permitting an EOA is intentional and disclosed.
- `_sunsetInactivity`: range `[7 days, 365 days]`. Default 30 days. Bounds prevent both trivial early sunset and effectively-disabled sunset.

### 3.2 New immutables

```
IActivityRegistry public immutable registry
address           public immutable sunsetDestination
uint64            public immutable SUNSET_INACTIVITY
```

### 3.3 New storage

```
bool   public sunsetTriggered
uint64 public sunsetTriggeredAt
```

### 3.4 New errors

```
error SunsetActive()
error SunsetNotTriggered()
error SunsetAlreadyTriggered()
error ProtocolStillActive(uint64 inactivityObserved, uint64 inactivityRequired)
```

### 3.5 New events

```
event SunsetTriggered(
    address indexed governor,
    uint64  indexed triggeredAt,
    uint64  lastActivityObserved,
    address indexed sunsetDestination
)

event SunsetSweep(
    address indexed token,
    uint256 amount,
    address indexed destination
)
```

### 3.6 New functions

```
function triggerSunset() external onlyGovernor
```

- Reverts `SunsetAlreadyTriggered` if `sunsetTriggered`.
- Reads `uint64 idle = registry.inactivityDuration()`.
- Reverts `ProtocolStillActive(idle, SUNSET_INACTIVITY)` if `idle < SUNSET_INACTIVITY`.
- Sets `sunsetTriggered = true`, `sunsetTriggeredAt = uint64(block.timestamp)`.
- Emits `SunsetTriggered`.

```
function sunsetSweep(IERC20 token, uint256 amount) external onlyGovernor nonReentrant
```

- Reverts `SunsetNotTriggered` if `!sunsetTriggered`.
- Reverts `ZeroAmount` if `amount == 0`.
- Reverts `InsufficientBalance` if `token.balanceOf(address(this)) < amount`.
- Transfers `amount` of `token` to the immutable `sunsetDestination`.
- Emits `SunsetSweep(address(token), amount, sunsetDestination)`.

Notes:
- Recipient is hard-coded to `sunsetDestination`. The governor cannot redirect mid-flight.
- No per-action cap, no delay: the gating is the 30-day inactivity precondition already met by `triggerSunset`.

### 3.7 Modified functions

`queue(...)`:
- **Add at the top:** `if (sunsetTriggered) revert SunsetActive();`
- All other logic unchanged.

`execute(...)`:
- **Add at the top:** `if (sunsetTriggered) revert SunsetActive();`
- All other logic unchanged. Pre-sunset queued proposals can no longer execute; they expire normally via the existing grace window.

`cancel(...)` and `expirePermissionless(...)`: **no change**.

`notifyReceive(...)`: **no change**. Reserve can continue to receive funds after sunset (e.g. tail fees from FeeSplitter).

### 3.8 New view

```
function isSunset() external view returns (
    bool    triggered,
    uint64  triggeredAt,
    address destination
)
```

Convenience getter for off-chain monitoring.

---

## 4. Heartbeat instrumentation

The following existing contracts must each be modified to call `registry.ping()` at the end of their main entry points.

### 4.1 `FeeSplitter`

- Add immutable: `IActivityRegistry public immutable registry`.
- Constructor: append `_registry` as the final parameter. Validate non-zero and contract.
- `distribute()`: append `registry.ping()` after the final event emission.

### 4.2 `ETHXZapper` (verify exact contract name against `src/periphery/`)

- Add immutable: `IActivityRegistry public immutable registry`.
- Constructor: append `_registry`. Validate non-zero and contract.
- All external mint / redeem / zap-in / zap-out entry points: append `registry.ping()` after state changes and event emission, before returning.

### 4.3 `ETHXStaking`

- Add immutable: `IActivityRegistry public immutable registry`.
- Constructor: append `_registry`. Validate non-zero and contract.
- `stake()`, `withdraw()`/`unstake()`, `getReward()`/`claim()`: append `registry.ping()` after state changes and event emission.

### 4.4 Registry allowlist at deployment

The `ActivityRegistry` constructor allowlist must contain exactly the deployed addresses of `FeeSplitter v1.1`, `ETHXZapper v1.1`, and `ETHXStaking v1.1`. Use CREATE2 for the registry and pre-compute its address so the three pingers can take it as a constructor argument; conversely, pre-compute the three pinger addresses so the registry constructor can take them. See §5.

### 4.5 Scope rationale

Instrumenting only these three contracts is intentional:

- **`FeeSplitter.distribute()`** captures all fee flow. Fees only accrue when there is on-chain swap volume, and they are economically attractive for any keeper to claim.
- **`ETHXZapper`** captures user mint/redeem flow directly.
- **`ETHXStaking`** captures the holder-side incentive flow.

Other contracts (`LiquidityManager`, `PegController`, `Treasury`, `JuniorATM`, `YieldDistributor`) are not instrumented because their activity is either purely internal/automated or downstream of the three above. Adding them would expand the attack surface (more contracts touching the registry) without materially improving liveness detection. The immutable allowlist makes it trivial to add additional pingers at a future v1.2 deployment if needed.

---

## 5. Deployment sequencing (CREATE2 recommended)

The cleanest path is CREATE2 for both the registry and the new reserve, with the three pinger addresses also CREATE2-deterministic.

Order:

1. Compute deterministic addresses for `FeeSplitter v1.1`, `ETHXZapper v1.1`, `ETHXStaking v1.1`, `ActivityRegistry`, and `StrategicReserve v1.1`.
2. Deploy `FeeSplitter v1.1`, `ETHXZapper v1.1`, `ETHXStaking v1.1` (CREATE2) with the predicted `ActivityRegistry` address baked in. `FeeSplitter v1.1` also takes the predicted `StrategicReserve v1.1` address as its `reserveDest`.
3. Deploy `ActivityRegistry` (CREATE2) with the three real pinger addresses in the allowlist.
4. Deploy `StrategicReserve v1.1` (CREATE2) with the real registry address, `_sunsetDestination = 0x0000000000000000000000000000000000000000`, `_executionDelay = 24 hours`, `_maxPerActionBps = 3500`, `_sunsetInactivity = 30 days`.
5. **Migrate funds** from the old `StrategicReserve` (`7c02f02` deploy) to the new one. Use the OLD reserve's existing `queue → 48h → execute` flow, with `recipient = new reserve address`. Given the old 10% cap, this takes ~10 sequential proposals, ~20 calendar days. **Holders see every proposal.** This is the intended trust narrative for the upgrade.
6. After migration, the old reserve is empty and the new one is fully funded with v1.1 parameters.

### 5.1 Alternative: post-deploy setter

If CREATE2 cross-references are too complex for the audit timeline, an alternative is a one-time `initRegistry(address)` setter on each pinger and on the reserve, callable only once by the governor. This trades the strict immutability guarantee for deployment simplicity. **the reviewer's call** — flag if you prefer this.

---

## 6. Test cases (for the reviewer's harness)

### 6.1 `ActivityRegistry`

| # | Test | Expected |
|---|------|----------|
| R1 | Constructor reverts on empty allowlist | revert `EmptyCallerList` |
| R2 | Constructor reverts on `address(0)` in list | revert `ZeroAddress` |
| R3 | `ping()` from non-allowed caller | revert `NotAllowedCaller` |
| R4 | `ping()` from allowed caller updates `lastActivity` | `lastActivity == block.timestamp` |
| R5 | `inactivityDuration` returns 0 right after a ping | passes |
| R6 | `inactivityDuration` returns N after warping N seconds | passes |

### 6.2 `StrategicReserve` v1.1

| # | Test | Expected |
|---|------|----------|
| S1 | Constructor rejects `_executionDelay > 14 days` | revert `InvalidDelay` |
| S2 | Constructor rejects `_executionDelay < 1 hour` | revert `InvalidDelay` |
| S3 | Constructor rejects `_maxPerActionBps > 5000` | revert `InvalidCap` |
| S4 | Constructor rejects `_sunsetInactivity < 7 days` | revert |
| S5 | Constructor rejects `_sunsetInactivity > 365 days` | revert |
| S6 | Constructor rejects EOA `_registry` (no code) | revert |
| S7 | `triggerSunset` reverts when registry shows recent activity | revert `ProtocolStillActive` |
| S8 | Warp 30d after last ping, governor calls `triggerSunset` | success, event emitted |
| S9 | Non-governor calls `triggerSunset` | revert `NotGovernor` |
| S10 | Calling `triggerSunset` twice | second call reverts `SunsetAlreadyTriggered` |
| S11 | After sunset, `queue()` reverts `SunsetActive` | passes |
| S12 | After sunset, `execute()` on a pre-sunset queued proposal reverts | passes |
| S13 | After sunset, governor calls `sunsetSweep` to drain WETH | success, funds reach `sunsetDestination` |
| S14 | After sunset, non-governor calls `sunsetSweep` | revert `NotGovernor` |
| S15 | Before sunset, governor calls `sunsetSweep` | revert `SunsetNotTriggered` |
| S16 | `sunsetSweep` ignores the per-action cap | confirm full balance transferable in one call |
| S17 | Heartbeat ping after sunset is triggered does NOT untrigger | sunset is one-way |
| S18 | Migration scenario: ten sequential 35%-cap proposals to new reserve | end state: old reserve empty, new reserve full |

### 6.3 Heartbeat integration

| # | Test | Expected |
|---|------|----------|
| H1 | `FeeSplitter.distribute()` calls `registry.ping()` exactly once per call | observe event |
| H2 | `ETHXZapper` mint/redeem entry points each ping once per call | observe event |
| H3 | `ETHXStaking.stake/unstake/getReward` each ping once per call | observe event |
| H4 | Ping from a non-allowlisted contract reverts in the registry | revert `NotAllowedCaller` |

### 6.4 Fuzz / invariant

- Fuzz `_executionDelay`, `_maxPerActionBps`, `_sunsetInactivity` across the allowed ranges; assert constructor succeeds and parameters round-trip.
- Invariant: `sunsetTriggered` can only transition `false → true`, never the reverse.
- Invariant: post-sunset, no `proposals[id].status` can transition from `Queued` to `Executed`.
- Invariant: `sunsetSweep` only transfers to `sunsetDestination`.

---

## 7. Open questions for the reviewer

1. **CREATE2 vs post-deploy setter** (§5): preference?
2. **Migration cap window**: during the ~20-day migration window the old and new reserves are both live. Do you want an additional guardrail (e.g. an off-chain monitoring requirement, or a pause on the old reserve after the first migration proposal)?
3. **Activity griefing**: an attacker could spam `FeeSplitter.distribute()` via tiny fee donations to keep the heartbeat fresh and prevent sunset. Currently `distribute()` reverts below `minDistribute`, which makes the griefing economically costly. Confirm acceptable, or recommend a separate keeper-pingable function.
4. **Sunset destination changeability**: the destination is immutable per deployment. Rotating it requires deploying a new reserve and migrating. Confirm trade-off.
5. **Cap ceiling at 5000 bps**: we've reduced the hard ceiling from `10000` to `5000`. If you want to retain a higher ceiling for future flexibility, flag it.
6. **Governor key rotation**: should we add an immutable `proposeGovernor` / `acceptGovernor` two-step rotation in this addendum, or leave it for v1.2?

---

## 8. Out of scope

- ETHR / ETHX / sETHR token contracts.
- Aave V3 adapter.
- Uniswap V3 LP fee tier (already `10000` in `7c02f02`).
- FeeSplitter split percentages (60 / 25 / 15 already in `7c02f02`).
- NAV oracle, peg controller, yield distributor.

---

## 9. Summary diff against `7c02f02`

| Component | Change | Estimated LOC |
|---|---|---|
| `ActivityRegistry.sol` | NEW | ~80 |
| `StrategicReserve.sol` | MODIFIED — 3 immutables, 1 storage var, 2 functions, 4 errors, 2 events, sunset gates on queue/execute | ~100 |
| `FeeSplitter.sol` | MODIFIED — 1 immutable, 1 line in `distribute()`, constructor arg | ~10 |
| `ETHXZapper.sol` | MODIFIED — 1 immutable, 1 line per entry point | ~15 |
| `ETHXStaking.sol` | MODIFIED — 1 immutable, 1 line per entry point | ~15 |
| Deploy script | MODIFIED — CREATE2 sequencing, new constructor args | ~80 |
| `.env.example` | MODIFIED — new variables | ~10 |
| `docs/STRATEGIC-RESERVE.md` | MODIFIED — document v1.1 | ~60 |
| `web-static/docs/whitepaper.html` | MODIFIED — disclose sunset openly | ~40 |
| Test suite | NEW + MODIFIED | ~250 |

Estimated total: ~660 lines added/modified.

---

## 10. Sign-off checklist

- [ ] the reviewer: spec reviewed
- [ ] the reviewer: implementation written and PR opened
- [ ] the reviewer: tests reviewed
- [ ] the reviewer: addendum certificate issued
- [ ] ETHX team: governor key backed up (paper + cold storage)
- [ ] ETHX team: mainnet deployment of v1.1 reserve
- [ ] ETHX team: ~20-day migration of funds from `7c02f02` reserve to v1.1 reserve completed
- [ ] ETHX team: whitepaper updated on production domain
- [ ] ETHX team: Etherscan source verification of all v1.1 contracts
