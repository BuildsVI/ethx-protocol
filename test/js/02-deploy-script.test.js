// SPDX-License-Identifier: MIT
// Smoke test for the deploy script logic — directly invokes the ProtocolFactory
// using the same parameter shape as script/deploy.js. Verifies that the
// deployment artifact would be valid before sending it to a real network.

const { expect } = require("chai");
const { deployProtocol } = require("./_fixtures");

describe("Deploy script — parameter shape sanity", function () {
  this.timeout(120_000);

  it("end-to-end deploys with mainnet-style parameters via fixture", async () => {
    const f = await deployProtocol({
      pegEpochLength:     86_400n,
      initialDividendBps: 350,
      atmEpochLength:     86_400n,
      atmEpochIssueCap:   10_000n * 10n ** 18n,
      sethrCooldown:      7n * 86_400n,
      sethrVesting:       14n * 86_400n,
      bufferTargetMonths: 6,
    });
    const { contracts, addrs } = f;
    expect(await contracts.ETHX.isFinalized()).to.equal(true);
    expect(addrs.ethx).to.not.equal("0x0000000000000000000000000000000000000000");
  });
});
