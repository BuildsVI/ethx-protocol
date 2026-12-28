// SPDX-License-Identifier: MIT
// Unit tests for NAVOracle (chainlink + pluggable providers + breakers).

const { expect } = require("chai");
const { ethers } = require("hardhat");
const { deployProtocol, mintEthrFromArb, WAD } = require("../_fixtures");

describe("NAVOracle", function () {
  this.timeout(120_000);

  it("ethUsd normalizes Chainlink 8-decimal answer to 1e18", async () => {
    const f = await deployProtocol();
    const { contracts } = f;
    expect(await contracts.NAVOracle.ethUsd()).to.equal(3000n * WAD);
  });

  it("reverts on stale feed (>heartbeat)", async () => {
    const f = await deployProtocol();
    const { contracts } = f;
    // Default heartbeat = 1 hour. Advance 2 hours.
    await ethers.provider.send("evm_increaseTime", [2 * 3600]);
    await ethers.provider.send("evm_mine", []);
    await expect(contracts.NAVOracle.ethUsd()).to.be.reverted;
  });

  it("reverts on non-positive answer", async () => {
    const f = await deployProtocol();
    const { mocks, contracts } = f;
    await mocks.ethUsdFeed.setAnswer(0);
    await expect(contracts.NAVOracle.ethUsd()).to.be.reverted;
    await mocks.ethUsdFeed.setAnswer(-1);
    await expect(contracts.NAVOracle.ethUsd()).to.be.reverted;
  });

  it("ethxUsd falls back to NAV when no provider configured", async () => {
    const f = await deployProtocol();
    const { contracts } = f;
    const { NAVOracle } = contracts;
    // No mint → juniorNAV = 0 → ethxNAV = 0.
    expect(await NAVOracle.ethxUsd()).to.equal(0n);

    // Mint ETHR; junior NAV stays ~0 since liab matches.
    await mintEthrFromArb(f, 10n * WAD);
    const nav = await NAVOracle.ethxUsd();
    expect(nav).to.be.gte(0n);
  });

  it("ethrUsd falls back to par when no provider configured", async () => {
    const f = await deployProtocol();
    const { contracts } = f;
    expect(await contracts.NAVOracle.ethrUsd()).to.equal(WAD);
  });

  it("ethxProvider / ethrProvider hot-swap by governor only", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts } = f;
    const { governor, alice } = signers;
    const { NAVOracle, ETHR } = contracts;

    await expect(
      NAVOracle.connect(alice).setEthxProvider(await mocks.ethxProvider.getAddress())
    ).to.be.reverted;
    await NAVOracle.connect(governor).setEthxProvider(await mocks.ethxProvider.getAddress());

    await mocks.ethrProvider.setPrice(await ETHR.getAddress(), 9999n * WAD / 10_000n); // $0.9999
    await NAVOracle.connect(governor).setEthrProvider(await mocks.ethrProvider.getAddress());
    expect(await NAVOracle.ethrUsd()).to.equal(9999n * WAD / 10_000n);
  });

  it("assertHealthy reverts when RV drops below band", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts } = f;
    const { governor } = signers;
    const { NAVOracle } = contracts;

    // No ETHR yet → RV = par → healthy.
    await expect(NAVOracle.assertHealthy()).to.not.be.reverted;

    // Mint and crash ETH price by ~50%.
    await mintEthrFromArb(f, 10n * WAD);
    await mocks.ethUsdFeed.setAnswer(1500n * 10n ** 8n);
    await expect(NAVOracle.assertHealthy()).to.be.reverted;
  });

  it("setRvLowerBandBps enforces ≤2000 cap", async () => {
    const f = await deployProtocol();
    const { signers, contracts } = f;
    const { governor } = signers;
    const { NAVOracle } = contracts;
    await NAVOracle.connect(governor).setRvLowerBandBps(2_000);
    await expect(NAVOracle.connect(governor).setRvLowerBandBps(2_001)).to.be.reverted;
  });
});
