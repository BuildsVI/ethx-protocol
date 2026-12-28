// SPDX-License-Identifier: MIT
// Unit tests for ETHX (hub / registry / junior token).

const { expect } = require("chai");
const { ethers } = require("hardhat");
const { deployProtocol, WAD } = require("../_fixtures");

describe("ETHX hub / registry", function () {
  this.timeout(120_000);

  it("is finalized exactly once and rejects further registration", async () => {
    const f = await deployProtocol();
    const { contracts, addrs } = f;
    const { ETHX } = contracts;

    expect(await ETHX.isFinalized()).to.equal(true);

    // Factory cannot register more, because the immutable `factory` slot is
    // the ETHXDeployer contract — not even the deploy() caller can call it.
    // And finalize() rejects further calls regardless.
    const factoryAddr = await ETHX.factory();
    // Impersonate the factory and try to re-register: should revert with
    // AlreadyInitialized (because isFinalized == true).
    await ethers.provider.send("hardhat_impersonateAccount", [factoryAddr]);
    const factorySigner = await ethers.getSigner(factoryAddr);
    // Fund it so it can pay gas.
    await ethers.provider.send("hardhat_setBalance", [factoryAddr, "0x21e19e0c9bab2400000"]);
    const TREASURY_ID = await ETHX.TREASURY();
    await expect(
      ETHX.connect(factorySigner).registerModule(TREASURY_ID, addrs.ethr)
    ).to.be.reverted;
    await expect(ETHX.connect(factorySigner).finalize()).to.be.reverted;
    await ethers.provider.send("hardhat_stopImpersonatingAccount", [factoryAddr]);
  });

  it("non-factory cannot ever register modules", async () => {
    const f = await deployProtocol();
    const { signers, contracts } = f;
    const { ETHX } = contracts;

    const fakeId = ethers.id("ETHX.FAKE_MODULE");
    await expect(
      ETHX.connect(signers.deployer).registerModule(fakeId, signers.alice.address)
    ).to.be.reverted;
    await expect(
      ETHX.connect(signers.governor).registerModule(fakeId, signers.alice.address)
    ).to.be.reverted;
  });

  it("mintFromATM is gated to the JuniorATM module", async () => {
    const f = await deployProtocol();
    const { signers, contracts } = f;
    const { ETHX, JuniorATM } = contracts;

    // Direct mint by random EOA: revert.
    await expect(
      ETHX.connect(signers.alice).mintFromATM(signers.alice.address, 1n * WAD)
    ).to.be.reverted;

    // Even by governor: revert (only JUNIOR_ATM module).
    await expect(
      ETHX.connect(signers.governor).mintFromATM(signers.governor.address, 1n * WAD)
    ).to.be.reverted;

    // But the JuniorATM contract can — verified indirectly via impersonation.
    const atmAddr = await JuniorATM.getAddress();
    await ethers.provider.send("hardhat_impersonateAccount", [atmAddr]);
    await ethers.provider.send("hardhat_setBalance", [atmAddr, "0x21e19e0c9bab2400000"]);
    const atmSigner = await ethers.getSigner(atmAddr);
    const before = await ETHX.balanceOf(signers.alice.address);
    await ETHX.connect(atmSigner).mintFromATM(signers.alice.address, 1n * WAD);
    expect(await ETHX.balanceOf(signers.alice.address)).to.equal(before + 1n * WAD);
    await ethers.provider.send("hardhat_stopImpersonatingAccount", [atmAddr]);
  });

  it("governor can rotate governor/guardian; non-governor cannot", async () => {
    const f = await deployProtocol();
    const { signers, contracts } = f;
    const { ETHX } = contracts;

    await expect(ETHX.connect(signers.alice).setGovernor(signers.alice.address))
      .to.be.reverted;

    await ETHX.connect(signers.governor).setGovernor(signers.alice.address);
    expect(await ETHX.governor()).to.equal(signers.alice.address);

    await expect(ETHX.connect(signers.governor).setGuardian(signers.bob.address))
      .to.be.reverted; // not gov anymore
    await ETHX.connect(signers.alice).setGuardian(signers.bob.address);
    expect(await ETHX.guardian()).to.equal(signers.bob.address);
  });

  it("ERC20Votes: balances initialize, votes accrue on delegate()", async () => {
    const f = await deployProtocol();
    const { signers, contracts } = f;
    const { ETHX } = contracts;

    const govBal = await ETHX.balanceOf(signers.governor.address);
    expect(govBal).to.equal(1_000_000n * WAD);

    // Governor delegates to self.
    await ETHX.connect(signers.governor).delegate(signers.governor.address);
    expect(await ETHX.getVotes(signers.governor.address)).to.equal(govBal);
  });
});
