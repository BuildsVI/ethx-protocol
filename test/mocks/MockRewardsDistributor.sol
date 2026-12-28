// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @notice Test-only mock of a Synthetix-style StakingRewards target used by
///         FeeSplitter. Exposes the two methods FeeSplitter calls and records
///         what it saw, so tests can assert behaviour.
contract MockRewardsDistributor {
    address public rewardsToken;
    uint256 public lastNotified;
    uint256 public totalNotified;
    uint256 public lastNotifierBalance;
    bool    public shouldRevertOnNotify;

    constructor(address _rewardsToken) {
        rewardsToken = _rewardsToken;
    }

    function notifyRewardAmount(uint256 reward) external {
        require(!shouldRevertOnNotify, "notify-revert");
        lastNotified = reward;
        totalNotified += reward;
        lastNotifierBalance = IERC20(rewardsToken).balanceOf(address(this));
    }

    function setShouldRevertOnNotify(bool v) external {
        shouldRevertOnNotify = v;
    }
}
