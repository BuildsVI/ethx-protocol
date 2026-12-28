// SPDX-License-Identifier: MIT
// Unit tests for sETHR (ERC-4626 senior savings vault).

const { expect } = require("chai");
const { ethers } = require("hardhat");
const { deployProtocol, mintEthrFromArb, advanceTime, WAD } = require("../_fixtures");

describe("sETHR — savings vault", function () {
  this.timeout(120_000);

  async function bootstrap(f) {
    const { signers, contracts } = f;
    const { arb, alice } = signers;
    const { ETHR, SETHR } = contracts;
    // Arb mints 30k ETHR and sends 10k to alice.
    await mintEthrFromArb(f, 10n * WAD);
    await ETHR.connect(arb).transfer(alice.address, 10_000n * WAD);
    await ETHR.connect(alice).approve(await SETHR.getAddress(), 10_000n * WAD);
  }

  it("deposit mints shares 1:1 on bootstrap", async () => {
    const f = await deployProtocol();
    await bootstrap(f);
    const { signers, contracts } = f;
    const { alice } = signers;
    const { SETHR } = contracts;

    await SETHR.connect(alice).deposit(1_000n * WAD, alice.address);
    expect(await SETHR.balanceOf(alice.address)).to.equal(1_000n * WAD);
    expect(await SETHR.totalAssets()).to.equal(1_000n * WAD);
  });

  it("cooldown burns shares + emits ticket; claim works after period", async () => {
    const f = await deployProtocol();
    await bootstrap(f);
    const { signers, contracts, params } = f;
    const { alice } = signers;
    const { ETHR, SETHR } = contracts;

    await SETHR.connect(alice).deposit(5_000n * WAD, alice.address);
    const sharesBefore = await SETHR.balanceOf(alice.address);

    const tx = await SETHR.connect(alice).cooldown(sharesBefore);
    const receipt = await tx.wait();
    const evt = receipt.logs
      .map((l) => { try { return SETHR.interface.parseLog(l); } catch { return null; } })
      .find((p) => p && p.name === "CooldownStarted");
    expect(evt).to.not.be.undefined;
    const ticketId = evt.args.ticketId;

    expect(await SETHR.balanceOf(alice.address)).to.equal(0n);

    // Can't claim before maturity.
    await expect(SETHR.connect(alice).claim(ticketId, alice.address)).to.be.reverted;

    // Advance past cooldown.
    await advanceTime(params.sethrCooldown);

    const ethrBefore = await ETHR.balanceOf(alice.address);
    await SETHR.connect(alice).claim(ticketId, alice.address);
    expect(await ETHR.balanceOf(alice.address)).to.be.gt(ethrBefore);

    // Re-claim must fail.
    await expect(SETHR.connect(alice).claim(ticketId, alice.address)).to.be.reverted;
  });

  it("strictMode blocks instant withdraw/redeem", async () => {
    const f = await deployProtocol();
    await bootstrap(f);
    const { signers, contracts } = f;
    const { governor, alice } = signers;
    const { SETHR } = contracts;

    await SETHR.connect(alice).deposit(1_000n * WAD, alice.address);
    await SETHR.connect(governor).setStrictMode(true);

    await expect(
      SETHR.connect(alice).withdraw(100n * WAD, alice.address, alice.address)
    ).to.be.reverted;
    await expect(
      SETHR.connect(alice).redeem(100n * WAD, alice.address, alice.address)
    ).to.be.reverted;
  });

  it("dropYield only callable by YieldDistributor", async () => {
    const f = await deployProtocol();
    await bootstrap(f);
    const { signers, contracts } = f;
    const { alice } = signers;
    const { SETHR, ETHR } = contracts;

    await ETHR.connect(alice).approve(await SETHR.getAddress(), 100n * WAD);
    await expect(SETHR.connect(alice).dropYield(100n * WAD)).to.be.reverted;
  });

  it("totalAssets excludes unvested yield, vests linearly", async () => {
    const f = await deployProtocol();
    const { signers, mocks, contracts, params, addrs } = f;
    const { governor, arb, alice } = signers;
    const { ETHR, SETHR, YieldDistributor } = contracts;

    // Bootstrap deposits
    await mintEthrFromArb(f, 10n * WAD);
    await ETHR.connect(arb).transfer(alice.address, 10_000n * WAD);
    await ETHR.connect(alice).approve(await SETHR.getAddress(), 10_000n * WAD);
    await SETHR.connect(alice).deposit(10_000n * WAD, alice.address);

    const taBefore = await SETHR.totalAssets();

    // Simulate the distributor dropping 100 ETHR of yield.
    // To do this we impersonate the distributor and transfer ETHR + call.
    // But the easier path: send ETHR straight to the vault as if dropYield
    // was called — except dropYield mutates `unvested`/`vestStart`/`vestEnd`,
    // so we must actually call it from the distributor's address.
    await ETHR.connect(governor).setWhitelist(addrs.yieldDistributor, true);
    const distAddr = addrs.yieldDistributor;
    // Mint extra ETHR to the distributor via arb path: arb mints, transfers.
    await mintEthrFromArb(f, 1n * WAD);
    await ETHR.connect(arb).transfer(distAddr, 100n * WAD);

    await ethers.provider.send("hardhat_impersonateAccount", [distAddr]);
    await ethers.provider.send("hardhat_setBalance", [distAddr, "0x21e19e0c9bab2400000"]);
    const distSigner = await ethers.getSigner(distAddr);
    await ETHR.connect(distSigner).approve(await SETHR.getAddress(), 100n * WAD);
    await SETHR.connect(distSigner).dropYield(100n * WAD);
    await ethers.provider.send("hardhat_stopImpersonatingAccount", [distAddr]);

    const taImmediately = await SETHR.totalAssets();
    // Should be ≈ taBefore (yield is locked).
    expect(taImmediately).to.be.closeTo(taBefore, WAD);

    // Half way through vesting → ~50 ETHR vested.
    await advanceTime(BigInt(params.sethrVesting) / 2n);
    const taHalf = await SETHR.totalAssets();
    expect(taHalf - taBefore).to.be.closeTo(50n * WAD, 2n * WAD);

    // After full vesting → full 100 ETHR vested.
    await advanceTime(BigInt(params.sethrVesting) / 2n + 10n);
    const taFull = await SETHR.totalAssets();
    expect(taFull - taBefore).to.equal(100n * WAD);
  });

  it("governor controls cooldown/vesting periods (≤ caps)", async () => {
    const f = await deployProtocol();
    const { signers, contracts } = f;
    const { governor, alice } = signers;
    const { SETHR } = contracts;

    await SETHR.connect(governor).setCooldownPeriod(30 * 86400);
    await expect(SETHR.connect(governor).setCooldownPeriod(31 * 86400)).to.be.reverted;

    await SETHR.connect(governor).setVestingPeriod(60 * 86400);
    await expect(SETHR.connect(governor).setVestingPeriod(61 * 86400)).to.be.reverted;

    await expect(SETHR.connect(alice).setCooldownPeriod(1)).to.be.reverted;
  });
});
