// SPDX-License-Identifier: MIT
const { expect } = require("chai");
const { ethers } = require("hardhat");

const WAD = 10n ** 18n;
const POOL_FEE = 3000;

async function setup() {
  const [deployer, owner, distributor, alice] = await ethers.getSigners();

  const WETH = await ethers.getContractFactory("MockWETH");
  const weth = await WETH.deploy(); await weth.waitForDeployment();

  const ERC = await ethers.getContractFactory("MockERC20");
  const ethx = await ERC.deploy("ETHX", "ETHX", 18); await ethx.waitForDeployment();

  const Router = await ethers.getContractFactory("MockUniV3SwapRouter");
  const router = await Router.deploy(); await router.waitForDeployment();
  // 1 WETH → 100 ETHX
  await router.setRate(await weth.getAddress(), await ethx.getAddress(), 100n * WAD);

  const Staking = await ethers.getContractFactory("ETHXStaking");
  const staking = await Staking.deploy(
    await ethx.getAddress(),
    await weth.getAddress(),
    owner.address,
    distributor.address,
    7n * 86_400n,
  );
  await staking.waitForDeployment();

  const Zapper = await ethers.getContractFactory("ETHXZapper");
  const zapper = await Zapper.deploy(
    await weth.getAddress(),
    await ethx.getAddress(),
    await router.getAddress(),
    await staking.getAddress(),
    POOL_FEE,
    owner.address,
  );
  await zapper.waitForDeployment();

  return { deployer, owner, distributor, alice, weth, ethx, router, staking, zapper };
}

describe("ETHXZapper", () => {
  it("buyAndStakeETH: native ETH → ETHX → staked", async () => {
    const s = await setup();
    const value = 1n * WAD;
    await s.zapper.connect(s.alice).buyAndStakeETH(0n, s.alice.address, { value });

    // 1 WETH × 100 = 100 ETHX staked
    expect(await s.staking.balanceOf(s.alice.address)).to.eq(100n * WAD);
    // Zapper should be empty
    expect(await s.weth.balanceOf(await s.zapper.getAddress())).to.eq(0n);
    expect(await s.ethx.balanceOf(await s.zapper.getAddress())).to.eq(0n);
  });

  it("buyAndStakeWETH: pre-wrapped WETH path", async () => {
    const s = await setup();
    await s.weth.connect(s.alice).deposit({ value: 2n * WAD });
    await s.weth.connect(s.alice).approve(await s.zapper.getAddress(), 2n * WAD);
    await s.zapper.connect(s.alice).buyAndStakeWETH(2n * WAD, 0n, s.alice.address);
    expect(await s.staking.balanceOf(s.alice.address)).to.eq(200n * WAD);
  });

  it("slippage guard enforces minEthxOut", async () => {
    const s = await setup();
    // Demand 1000 ETHX from 1 WETH (rate = 100), so will revert
    await expect(
      s.zapper.connect(s.alice).buyAndStakeETH(1_000n * WAD, s.alice.address, { value: 1n * WAD }),
    ).to.be.revertedWith("slippage");
  });

  it("zero amount reverts", async () => {
    const s = await setup();
    await expect(
      s.zapper.connect(s.alice).buyAndStakeETH(0n, s.alice.address, { value: 0n }),
    ).to.be.revertedWithCustomError(s.zapper, "ZeroAmount");
  });

  it("pause blocks zaps; owner can unpause", async () => {
    const s = await setup();
    await s.zapper.connect(s.owner).pause();
    await expect(
      s.zapper.connect(s.alice).buyAndStakeETH(0n, s.alice.address, { value: 1n * WAD }),
    ).to.be.reverted;
    await s.zapper.connect(s.owner).unpause();
    await s.zapper.connect(s.alice).buyAndStakeETH(0n, s.alice.address, { value: 1n * WAD });
    expect(await s.staking.balanceOf(s.alice.address)).to.eq(100n * WAD);
  });

  it("end-to-end: zap + reward distribution + claim", async () => {
    const s = await setup();
    await s.zapper.connect(s.alice).buyAndStakeETH(0n, s.alice.address, { value: 1n * WAD });

    // Distributor sends rewards
    await s.weth.connect(s.distributor).deposit({ value: 5n * WAD });
    await s.weth.connect(s.distributor).transfer(await s.staking.getAddress(), 5n * WAD);
    await s.staking.connect(s.distributor).notifyRewardAmount(5n * WAD);

    // Wait full period
    await ethers.provider.send("evm_increaseTime", [7 * 86_400 + 60]);
    await ethers.provider.send("evm_mine", []);

    const before = await s.weth.balanceOf(s.alice.address);
    await s.staking.connect(s.alice).claim();
    const after = await s.weth.balanceOf(s.alice.address);
    // Alice was sole staker → should get ~5 WETH (less dust)
    expect(after - before).to.be.gt(49n * WAD / 10n); // > 4.9
    expect(after - before).to.be.lte(5n * WAD);
  });
});
