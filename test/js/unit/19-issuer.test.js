// SPDX-License-Identifier: MIT
// Unit tests for the Issuer wrapper (periphery/Issuer.sol).

const { expect } = require("chai");
const { ethers } = require("hardhat");
const { deployProtocol, WAD, refreshFeed } = require("../_fixtures.js");

async function deployIssuer(f) {
  const Issuer = await ethers.getContractFactory("Issuer");
  const issuer = await Issuer.deploy(
    await f.mocks.weth.getAddress(),
    await f.contracts.ETHR.getAddress(),
    await f.contracts.SETHR.getAddress(),
    f.signers.governor.address,
  );
  await issuer.waitForDeployment();
  // Governor whitelists the issuer on ETHR's primary issuance.
  await f.contracts.ETHR.connect(f.signers.governor).setWhitelist(await issuer.getAddress(), true);
  return issuer;
}

describe("Issuer (periphery wrapper)", () => {
  it("deploys and is whitelisted", async () => {
    const f = await deployProtocol();
    const issuer = await deployIssuer(f);
    expect(await f.contracts.ETHR.isWhitelisted(await issuer.getAddress())).to.eq(true);
    expect(await issuer.weth()).to.eq(await f.mocks.weth.getAddress());
    expect(await issuer.ethr()).to.eq(await f.contracts.ETHR.getAddress());
    expect(await issuer.sethr()).to.eq(await f.contracts.SETHR.getAddress());
  });

  it("depositWETH: user supplies WETH, receives sETHR shares (zap)", async () => {
    const f = await deployProtocol();
    const issuer = await deployIssuer(f);
    const { alice } = f.signers;
    const wethIn = 5n * WAD;

    await f.mocks.weth.connect(alice).deposit({ value: wethIn });
    await f.mocks.weth.connect(alice).approve(await issuer.getAddress(), wethIn);

    const tx = await issuer.connect(alice).depositWETH(wethIn, alice.address, 0);
    await tx.wait();

    const sharesOut = await f.contracts.SETHR.balanceOf(alice.address);
    expect(sharesOut).to.be.gt(0n);

    // Issuer should hold no funds at rest.
    expect(await f.mocks.weth.balanceOf(await issuer.getAddress())).to.eq(0n);
    expect(await f.contracts.ETHR.balanceOf(await issuer.getAddress())).to.eq(0n);
    expect(await f.contracts.SETHR.balanceOf(await issuer.getAddress())).to.eq(0n);
  });

  it("depositETH: user sends native ETH and receives sETHR shares", async () => {
    const f = await deployProtocol();
    const issuer = await deployIssuer(f);
    const { alice } = f.signers;
    const value = 3n * WAD;

    const tx = await issuer.connect(alice).depositETH(alice.address, 0, { value });
    await tx.wait();

    expect(await f.contracts.SETHR.balanceOf(alice.address)).to.be.gt(0n);
    // Issuer should not retain ETH or WETH.
    expect(await ethers.provider.getBalance(await issuer.getAddress())).to.eq(0n);
    expect(await f.mocks.weth.balanceOf(await issuer.getAddress())).to.eq(0n);
  });

  it("depositETH: enforces minSharesOut slippage", async () => {
    const f = await deployProtocol();
    const issuer = await deployIssuer(f);
    const { alice } = f.signers;
    const value = 1n * WAD;

    // Quote, then demand way more than quote.
    const [, sharesQ] = await issuer.quoteDeposit(value);
    const tooMuch = sharesQ + 10n ** 18n;

    await expect(
      issuer.connect(alice).depositETH(alice.address, tooMuch, { value }),
    ).to.be.revertedWithCustomError(issuer, "SlippageShares");
  });

  it("mintETHR: user mints ETHR without staking", async () => {
    const f = await deployProtocol();
    const issuer = await deployIssuer(f);
    const { alice } = f.signers;
    const wethIn = 2n * WAD;

    await f.mocks.weth.connect(alice).deposit({ value: wethIn });
    await f.mocks.weth.connect(alice).approve(await issuer.getAddress(), wethIn);

    await issuer.connect(alice).mintETHR(wethIn, alice.address, 0);

    expect(await f.contracts.ETHR.balanceOf(alice.address)).to.be.gt(0n);
    expect(await f.contracts.SETHR.balanceOf(alice.address)).to.eq(0n);
  });

  it("mintETHRfromETH: native ETH path works", async () => {
    const f = await deployProtocol();
    const issuer = await deployIssuer(f);
    const { alice } = f.signers;

    await issuer.connect(alice).mintETHRfromETH(alice.address, 0, { value: 1n * WAD });
    expect(await f.contracts.ETHR.balanceOf(alice.address)).to.be.gt(0n);
  });

  it("redeemETHR: redeems for WETH by default", async () => {
    const f = await deployProtocol();
    const issuer = await deployIssuer(f);
    const { alice } = f.signers;

    // Mint via the issuer.
    await issuer.connect(alice).mintETHRfromETH(alice.address, 0, { value: 1n * WAD });
    const ethrBal = await f.contracts.ETHR.balanceOf(alice.address);

    await f.contracts.ETHR.connect(alice).approve(await issuer.getAddress(), ethrBal);

    const wethBefore = await f.mocks.weth.balanceOf(alice.address);
    await issuer.connect(alice).redeemETHR(ethrBal, alice.address, 0, false);
    const wethAfter = await f.mocks.weth.balanceOf(alice.address);
    expect(wethAfter - wethBefore).to.be.gt(0n);
  });

  it("redeemETHR with asETH=true unwraps and sends native ETH", async () => {
    const f = await deployProtocol();
    const issuer = await deployIssuer(f);
    const { alice } = f.signers;

    await issuer.connect(alice).mintETHRfromETH(alice.address, 0, { value: 1n * WAD });
    const ethrBal = await f.contracts.ETHR.balanceOf(alice.address);
    await f.contracts.ETHR.connect(alice).approve(await issuer.getAddress(), ethrBal);

    const balBefore = await ethers.provider.getBalance(alice.address);
    const tx = await issuer.connect(alice).redeemETHR(ethrBal, alice.address, 0, true);
    const rcpt = await tx.wait();
    const gasCost = rcpt.gasUsed * rcpt.gasPrice;
    const balAfter = await ethers.provider.getBalance(alice.address);

    // Net positive after gas
    expect(balAfter + gasCost - balBefore).to.be.gt(0n);
  });

  it("reverts on zero amount", async () => {
    const f = await deployProtocol();
    const issuer = await deployIssuer(f);
    const { alice } = f.signers;
    await expect(
      issuer.connect(alice).depositETH(alice.address, 0, { value: 0n }),
    ).to.be.revertedWithCustomError(issuer, "ZeroAmount");
    await expect(
      issuer.connect(alice).depositWETH(0n, alice.address, 0),
    ).to.be.revertedWithCustomError(issuer, "ZeroAmount");
  });

  it("pause blocks deposits, owner can unpause", async () => {
    const f = await deployProtocol();
    const issuer = await deployIssuer(f);
    const { alice, governor } = f.signers;

    await issuer.connect(governor).pause();
    await expect(
      issuer.connect(alice).depositETH(alice.address, 0, { value: 1n * WAD }),
    ).to.be.reverted;

    await issuer.connect(governor).unpause();
    await issuer.connect(alice).depositETH(alice.address, 0, { value: 1n * WAD });
    expect(await f.contracts.SETHR.balanceOf(alice.address)).to.be.gt(0n);
  });

  it("rescue: owner can sweep stray tokens", async () => {
    const f = await deployProtocol();
    const issuer = await deployIssuer(f);
    const { alice, governor } = f.signers;

    // Simulate an accident: send WETH directly to issuer
    await f.mocks.weth.connect(alice).deposit({ value: 1n * WAD });
    await f.mocks.weth.connect(alice).transfer(await issuer.getAddress(), 1n * WAD);
    expect(await f.mocks.weth.balanceOf(await issuer.getAddress())).to.eq(1n * WAD);

    await issuer.connect(governor).rescue(await f.mocks.weth.getAddress(), governor.address, 1n * WAD);
    expect(await f.mocks.weth.balanceOf(governor.address)).to.eq(1n * WAD);
  });

  it("only owner can pause/unpause/rescue", async () => {
    const f = await deployProtocol();
    const issuer = await deployIssuer(f);
    const { alice } = f.signers;

    await expect(issuer.connect(alice).pause()).to.be.reverted;
    await expect(issuer.connect(alice).unpause()).to.be.reverted;
    await expect(
      issuer.connect(alice).rescue(await f.mocks.weth.getAddress(), alice.address, 0n),
    ).to.be.reverted;
  });

  it("quoteDeposit and quoteRedeem return sensible values", async () => {
    const f = await deployProtocol();
    const issuer = await deployIssuer(f);

    const [ethrOut, sharesOut] = await issuer.quoteDeposit(1n * WAD);
    expect(ethrOut).to.be.gt(0n);
    expect(sharesOut).to.be.gt(0n);

    const [ethrOut2, wethOut] = await issuer.quoteRedeem(sharesOut);
    expect(ethrOut2).to.be.gt(0n);
    expect(wethOut).to.be.gt(0n);
  });
});
