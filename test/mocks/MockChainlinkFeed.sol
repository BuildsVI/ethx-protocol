// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract MockChainlinkFeed {
    int256  public answer;
    uint8   public decimals;
    uint256 public updatedAt;

    constructor(int256 initial, uint8 dec) {
        answer    = initial;
        decimals  = dec;
        updatedAt = block.timestamp;
    }

    function description() external pure returns (string memory) { return "MockFeed"; }
    function version() external pure returns (uint256) { return 1; }

    function setAnswer(int256 a) external {
        answer    = a;
        updatedAt = block.timestamp;
    }

    function setStale(uint256 ts) external {
        updatedAt = ts;
    }

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        return (1, answer, updatedAt, updatedAt, 1);
    }
}
