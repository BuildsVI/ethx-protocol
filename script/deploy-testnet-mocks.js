// SPDX-License-Identifier: MIT
//
// Bootstraps mock external integrations on a fresh testnet so that the main
// deploy script can run end-to-end without depending on third-party deployments.
//
// Deploys: MockAaveV3Pool, MockSwapRouter (and prints addresses to paste into
// script/addresses.js).
//
// Usage:
//   npx hardhat run script/deploy-testnet-mocks.js --network baseSepolia

const { ethers, network } = require("hardhat");

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log("Deployer:", deployer.address);
  console.log("Network: ", network.name);

  // Use the canonical WETH address from the chain. Edit if needed.
  const WETH = "0x4200000000000000000000000000000000000006";

  console.log("\nDeploying MockAaveV3Pool …");
  const MockAaveV3Pool = await ethers.getContractFactory("MockAaveV3Pool");
  const pool = await MockAaveV3Pool.deploy(WETH);
  await pool.waitForDeployment();
  console.log("  MockAaveV3Pool: ", await pool.getAddress());

  console.log("\nDeploying MockSwapRouter …");
  const MockSwapRouter = await ethers.getContractFactory("MockSwapRouter");
  const router = await MockSwapRouter.deploy();
  await router.waitForDeployment();
  console.log("  MockSwapRouter: ", await router.getAddress());

  console.log(`
==================================================================
 Paste these into script/addresses.js under "${network.name}":
   aaveV3Pool:   "${await pool.getAddress()}",
   swapRouter:   "${await router.getAddress()}",
==================================================================
  `);
}

main().catch((e) => { console.error(e); process.exit(1); });
