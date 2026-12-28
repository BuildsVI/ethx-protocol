# ETHR / ETHX Protocol

An Ethereum-native, par-targeting, ETH-collateralised two-tranche protocol inspired by Strategy's STRC perpetual preferred.
ETHR (senior, target $1) · sETHR (ERC-4626 savings vault) · ETHX (junior + module registry).

Start with [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), then `YIELD-DESIGN.md`, `GOVERNANCE.md` and `EMERGENCY.md`.

```bash
forge install   # dependencies are not vendored
forge build && forge test
```
