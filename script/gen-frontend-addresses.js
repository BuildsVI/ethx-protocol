/* eslint-disable no-console */
/**
 * gen-frontend-addresses.js
 *
 * Reads the deployment artifacts written by script/deploy.js and
 * script/deploy-extensions.js and emits a single `frontend-addresses.json`
 * that the owner copies into the separate frontend repo (the one connected
 * to Vercel).
 *
 * Plain Node — no hardhat needed:
 *   node script/gen-frontend-addresses.js [network]
 *   NETWORK_KEY=mainnet node script/gen-frontend-addresses.js
 *
 * Defaults to `mainnet`. Reads:
 *   deployments/<network>.json              (core, required)
 *   deployments/<network>.extensions.json   (FeeSplitter + StrategicReserve, optional)
 *
 * Writes:
 *   frontend-addresses.json   (repo root, unless OUT= is set)
 *
 * The output contains:
 *   - `chainId`, `network`
 *   - `addresses`: a flat { Name: 0x… } map of every deployed contract + WETH
 *   - `webStaticConfig`: the exact object shape expected by
 *     web-static/assets/js/config.js -> CONTRACTS[network]
 *   - `meta`: deployer / governor / guardian / source artifacts, for auditing
 *
 * It also prints a ready-to-paste snippet and loudly warns about any missing
 * or zero addresses so nobody ships a half-wired frontend.
 */

const fs   = require("fs");
const path = require("path");

const CHAIN_IDS = {
  mainnet: 1,
  sepolia: 11155111,
  base: 8453,
  baseSepolia: 84532,
  localhost: 31337,
  hardhat: 31337,
};

// Canonical WETH per chain (fallback if the core artifact doesn't carry it).
const WETH_BY_CHAIN = {
  1:        "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2",
  11155111: "0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14",
  8453:     "0x4200000000000000000000000000000000000006",
};

const ZERO = "0x0000000000000000000000000000000000000000";

function isAddr(a) {
  return typeof a === "string" && /^0x[0-9a-fA-F]{40}$/.test(a) && a !== ZERO;
}

function main() {
  const network = process.argv[2] || process.env.NETWORK_KEY || "mainnet";
  const root = path.resolve(__dirname, "..");
  const corePath = path.join(root, "deployments", `${network}.json`);
  const extPath  = path.join(root, "deployments", `${network}.extensions.json`);

  if (!fs.existsSync(corePath)) {
    console.error(`✗ Core artifact not found: ${corePath}`);
    console.error(`  Run script/deploy.js --network ${network} first.`);
    process.exit(1);
  }
  const core = JSON.parse(fs.readFileSync(corePath, "utf8"));
  const ext  = fs.existsSync(extPath)
    ? JSON.parse(fs.readFileSync(extPath, "utf8"))
    : null;

  if (!ext) {
    console.warn(`⚠ Extensions artifact not found: ${extPath}`);
    console.warn(`  FeeSplitter / StrategicReserve will be blank. Run`);
    console.warn(`  script/deploy-extensions.js and re-run this generator.`);
  }

  const a = core.addrs || {};
  const chainId =
    (ext && Number(ext.chainId)) ||
    CHAIN_IDS[network] ||
    null;

  const weth =
    core.external?.weth ||
    (chainId && WETH_BY_CHAIN[chainId]) ||
    "";

  // Flat, complete map of every deployed contract.
  const addresses = {
    ETHX:             a.ETHX             || "",
    ETHR:             a.ETHR             || "",
    sETHR:            a.sETHR            || "",
    Treasury:         a.Treasury         || "",
    YieldDistributor: a.YieldDistributor || "",
    PegController:    a.PegController    || "",
    JuniorATM:        a.JuniorATM        || "",
    NAVOracle:        a.NAVOracle        || "",
    Buffer:           a.Buffer           || "",
    AaveV3Adapter:    a.AaveV3Adapter    || "",
    Issuer:           a.Issuer           || "",
    ETHXStaking:      a.ETHXStaking      || "",
    ETHXZapper:       a.ETHXZapper       || "",
    LiquidityManager: a.LiquidityManager || "",
    FeeSplitter:      ext?.contracts?.feeSplitter     || "",
    StrategicReserve: ext?.contracts?.strategicReserve || "",
    WETH:             weth,
  };

  // The subset/shape web-static/assets/js/config.js expects.
  const webStaticConfig = {
    ETHR:             addresses.ETHR,
    sETHR:            addresses.sETHR,
    ETHX:             addresses.ETHX,
    ETHXStaking:      addresses.ETHXStaking,
    Treasury:         addresses.Treasury,
    LiquidityManager: addresses.LiquidityManager,
    FeeSplitter:      addresses.FeeSplitter,
    StrategicReserve: addresses.StrategicReserve,
    WETH:             addresses.WETH,
  };

  const out = {
    network,
    chainId,
    generatedAt: new Date().toISOString(),
    source: {
      core: path.relative(root, corePath),
      extensions: ext ? path.relative(root, extPath) : null,
    },
    meta: {
      deployer: core.deployer || null,
      governor: core.governor || null,
      guardian: core.guardian || null,
    },
    addresses,
    webStaticConfig,
  };

  const outPath = process.env.OUT
    ? path.resolve(process.env.OUT)
    : path.join(root, "frontend-addresses.json");
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2) + "\n");

  // ---- Report ----
  console.log(`\n✓ Wrote ${path.relative(root, outPath)}  (network=${network}, chainId=${chainId ?? "?"})\n`);
  const missing = Object.entries(addresses).filter(([, v]) => !isAddr(v));
  for (const [k, v] of Object.entries(addresses)) {
    const ok = isAddr(v);
    console.log(`  ${ok ? "✓" : "✗"} ${k.padEnd(18)} ${v || "(missing)"}`);
  }
  if (missing.length) {
    console.log(`\n⚠ ${missing.length} address(es) missing/zero: ${missing.map(([k]) => k).join(", ")}`);
    console.log(`  The frontend will disable write actions for these until filled.`);
  }

  console.log(`\n── Paste into web-static/assets/js/config.js -> CONTRACTS.${network} ──`);
  console.log(JSON.stringify(webStaticConfig, null, 2));
  console.log(`\nHand frontend-addresses.json to the frontend repo (see docs/FRONTEND-INTEGRATION.md).`);
}

main();
