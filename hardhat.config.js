require("@nomicfoundation/hardhat-toolbox");
require("dotenv").config({ quiet: true });
const path = require("path");
const fs = require("fs");
const { subtask } = require("hardhat/config");
const {
  TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD,
  TASK_COMPILE_SOLIDITY_GET_SOURCE_PATHS,
} = require("hardhat/builtin-tasks/task-names");

// Use the locally-installed solc instead of downloading.
subtask(TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD, async (args, hre, runSuper) => {
  if (args.solcVersion === "0.8.24") {
    const compilerPath = require.resolve("solc/soljson.js");
    return {
      compilerPath,
      isSolcJs: true,
      version: args.solcVersion,
      longVersion: "0.8.24+commit.e11b9ed9",
    };
  }
  return runSuper();
});

// Add the test/mocks directory to the compile graph so we can deploy mocks
// from JavaScript tests via getContractFactory.
function walkSol(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkSol(full, out);
    else if (entry.isFile() && entry.name.endsWith(".sol")) out.push(full);
  }
  return out;
}

subtask(TASK_COMPILE_SOLIDITY_GET_SOURCE_PATHS, async (_, hre, runSuper) => {
  const fromSrc = await runSuper();
  const mocksDir = path.join(hre.config.paths.root, "test", "mocks");
  const fromMocks = walkSol(mocksDir);
  // De-duplicate just in case.
  return Array.from(new Set([...fromSrc, ...fromMocks]));
});

// ----- Account loading from .env ------------------------------------------
// Accepts either PRIVATE_KEY (single deployer) or DEPLOYER_PRIVATE_KEY.
// If neither is set, hardhat falls back to its built-in mnemonic for the
// in-process network and refuses to load external networks.
const PK = process.env.DEPLOYER_PRIVATE_KEY || process.env.PRIVATE_KEY;
const accounts = PK ? [PK.startsWith("0x") ? PK : `0x${PK}`] : [];

module.exports = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: { enabled: true, runs: 200 },
      evmVersion: "cancun",
    },
  },
  paths: {
    sources: "./src",
    tests:   "./test/js",
    cache:   "./cache",
    artifacts: "./artifacts",
  },
  networks: {
    hardhat: {
      hardfork: "cancun",
      allowUnlimitedContractSize: false,
      blockGasLimit: 60_000_000,
    },

    // Ethereum mainnet (PRIMARY LAUNCH VENUE)
    mainnet: {
      url:      process.env.MAINNET_RPC_URL || "https://eth.llamarpc.com",
      chainId:  1,
      accounts,
    },

    // Base mainnet (kept for parity / fork tests; NOT the launch venue)
    base: {
      url:      process.env.BASE_RPC_URL || "https://mainnet.base.org",
      chainId:  8453,
      accounts,
    },

    // Base Sepolia (testnet)
    baseSepolia: {
      url:      process.env.BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org",
      chainId:  84532,
      accounts,
    },

    // Optional: Sepolia (ETH testnet) for testing Aave v3 + Chainlink
    sepolia: {
      url:      process.env.SEPOLIA_RPC_URL || "https://rpc.sepolia.org",
      chainId:  11155111,
      accounts,
    },
  },
  etherscan: {
    apiKey: {
      mainnet:     process.env.ETHERSCAN_API_KEY     || "",
      sepolia:     process.env.ETHERSCAN_API_KEY     || "",
      base:        process.env.BASESCAN_API_KEY      || "",
      baseSepolia: process.env.BASESCAN_API_KEY      || "",
    },
    customChains: [
      {
        network: "base",
        chainId: 8453,
        urls: {
          apiURL:     "https://api.basescan.org/api",
          browserURL: "https://basescan.org",
        },
      },
      {
        network: "baseSepolia",
        chainId: 84532,
        urls: {
          apiURL:     "https://api-sepolia.basescan.org/api",
          browserURL: "https://sepolia.basescan.org",
        },
      },
    ],
  },
  mocha: {
    timeout: 120_000,
  },
};
