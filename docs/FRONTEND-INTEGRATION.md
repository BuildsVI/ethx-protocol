# Frontend integration & go-live

How the platform is wired, whether there's a "backend", and exactly what to do
after the mainnet deploy so Vercel serves a **fully functional** app.

---

## 1. Is there a backend?

**No server backend.** The dApp is **100% client-side**. It talks directly to
Ethereum via a public JSON-RPC endpoint and the user's injected wallet
(MetaMask / Rabby) using ethers v6. The "backend" is simply:

- the **deployed smart contracts**, plus
- a **public RPC** (`web-static` defaults to `ethereum-rpc.publicnode.com`).

There is nothing to host, no database, no API server, no env secrets on the
frontend. That's why Vercel can serve it as static files. State (TCV, RV,
mNAV, APRs, balances) is read live from chain on a polling cadence
(`config.js -> POLL`).

## 2. What's in this repo vs. the live platform

| Path | What it is | Deploy status |
|------|-----------|---------------|
| `web-static/` | Static HTML/CSS/JS dApp (ethers v6 via CDN). Pages: `index`, `mint`, `earn`, `withdraw`, `stats`, `governance` + `docs/`. Full web3 layer (`assets/js/web3.js`), actions (`actions.js`), state polling (`state.js`), UI (`ui.js`). | This is the Vercel-servable app per `PUSH_TO_GITHUB.md`. |
| `web/` | Next.js 14 reference app (wagmi/viem/RainbowKit). Has `lib/addresses.ts`. | Reference/parity — not the primary deploy. |
| `web-v2/` | Next.js 14 reference app (newer scaffold). `lib/` has only `cn.ts`/`format.ts` — **no `addresses.ts`**. | Reference/parity — not the primary deploy. |

> **The live platform is in a SEPARATE GitHub repo** (already connected to
> Vercel), per the owner. This repo's `web-static/` is the reference source of
> truth for that app's shape. Whatever is in the separate repo must satisfy
> §4 below to be functional against the mainnet contracts.

## 3. Generating addresses after deploy

After `script/deploy.js` and `script/deploy-extensions.js` have run and written
`deployments/mainnet.json` + `deployments/mainnet.extensions.json`:

```bash
node script/gen-frontend-addresses.js mainnet
```

This writes `frontend-addresses.json` (git-ignored — regenerate every deploy)
containing:

- `chainId`, `network`
- `addresses` — a flat `{ Name: 0x… }` map of **all 16 contracts + WETH**
- `webStaticConfig` — the exact object to paste into
  `web-static/assets/js/config.js -> CONTRACTS.mainnet`
- `meta` — deployer / governor / guardian + source artifact paths

It prints a paste-ready snippet and **loudly warns** about any missing/zero
address so you never ship a half-wired frontend.

**Hand-off:** copy `frontend-addresses.json` into the separate frontend repo
(or paste the `webStaticConfig` block into that repo's `config.js`), commit,
push → Vercel redeploys.

## 4. Frontend wiring — DONE (web-static is now on the real contracts)

The `web-static` dApp has been rewritten to match the shipped contracts and
verified (every ABI fragment checked selector-by-selector against the compiled
artifacts; all JS + inline page scripts parse). What changed:

1. **`abi.js` rewritten to the real surface** — ETHR
   (`mint(wethIn,minEthrOut,receiver)`, `redeem(...)`, `redemptionValue()`,
   `quoteMint`/`quoteRedeem`), sETHR cooldown **tickets** (`cooldown`→`claim`,
   `ticket()`), ETHXStaking (`unstake`/`claim`/`exit`), Treasury/NAVOracle NAV
   reads, StrategicReserve (`EXECUTION_DELAY`/`MAX_PER_ACTION_BPS`/
   `nextProposalId`), 3-leg FeeSplitter, plus new `Issuer`, `ETHXZapper`,
   `NAVOracle` and a Uniswap V3 `QuoterV2` ABI.
2. **Retail flows go through `Issuer`** — mint = `Issuer.mintETHRfromETH`,
   redeem = `Issuer.redeemETHR`, deposit ETH→sETHR = `Issuer.depositETH`.
   `ETHR.mint` (whitelist-gated) is no longer called by the UI.
3. **Par metadata fixed** — `META.parLabel` now states 1 ETHR ≈ $1 USD
   (par-targeting), and mint/redeem previews use on-chain `quoteMint`/
   `quoteRedeem` instead of the old hardcoded `×100`.
4. **Zap** uses `ETHXZapper.buyAndStakeETH` with a live min-out from the
   Uniswap V3 `QuoterV2` (staticCall). **Withdraw** uses the cooldown-ticket
   model (ids tracked in localStorage; claim when matured).
5. **Governance/stats reads fixed** — governor is read from `ETHX.governor()`
   (Treasury has no `governor()`); reserve getters use the real names.
6. `config.js` points `docsRepo`/`github` at the real repo; WETH + QuoterV2
   addresses pre-filled per network.

> Note: `web/` and `web-v2/` (the Next.js reference apps) were **not** rewritten
> — only `web-static`, which is the Vercel-served dApp. If you switch the live
> platform to a Next.js app, port these same fixes there.

### Still to do (after deploy)

- Paste the deployed addresses into `config.js → CONTRACTS.mainnet`
  (from `frontend-addresses.json`). Until then, reads show "—" and writes are
  disabled — by design.
- Fill `META.socials` and, once the audit lands, the `auditReports` link +
  `web-static/security.html`.
- Final click-through on mainnet (connect wallet → mint/stake/withdraw) — can
  only be done once contracts exist; see the go-live checklist (§5).

## 5. Go-live checklist (after audit + deploy + Safe migration)

- [ ] Contracts deployed; `deployments/mainnet.json` + `.extensions.json` exist.
- [ ] `node script/gen-frontend-addresses.js mainnet` run; all 16 addresses ✓.
- [ ] Frontend ABIs regenerated from artifacts (blocker #1).
- [ ] Retail mint wired through `Issuer` (blocker #2).
- [ ] `parPerEth` metadata corrected to USD par (blocker #3).
- [ ] Addresses pasted/committed in the live frontend repo (config.js or
      addresses.ts for chainId 1).
- [ ] `ACTIVE = 'mainnet'` in `config.js` (already the default).
- [ ] Governance page shows the **deployer EOA** as governor/guardian/owner
      everywhere (deployer-owns-all model — no Safe; see `docs/GOVERNANCE.md`).
- [ ] Audit report linked from `security.html`.
- [ ] Push to the frontend repo → Vercel redeploys → smoke-test connect wallet,
      read stats, do a tiny mint/stake on mainnet.

Until blockers #1–#3 are resolved in the live repo, the app will **render and
read** state but **write actions will fail**. Reads-only is not "completamente
funcional" — treat #1–#3 as launch-blocking for the frontend.
