// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20}  from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IAaveV3Pool} from "../../src/interfaces/external/IAaveV3Pool.sol";

/// @notice A tiny interest-bearing aToken used by MockAaveV3Pool. Token rate
///         starts at 1:1 and ticks up via `accrue(bps)` to simulate yield.
contract MockAToken is ERC20 {
    address public underlying;
    address public pool;
    uint256 public index = 1e18; // 1e18 means 1 aToken == 1 underlying

    constructor(address u, address p) ERC20("Mock aToken", "aMOCK") {
        underlying = u;
        pool = p;
        // The pool will call asset.transferFrom(address(this), to, amount)
        // when withdrawing, so we must pre-approve it.
        IERC20(u).approve(p, type(uint256).max);
    }

    function mint(address to, uint256 underlyingAmount) external {
        require(msg.sender == pool, "only pool");
        uint256 shares = (underlyingAmount * 1e18) / index;
        _mint(to, shares);
    }

    function burn(address from, uint256 underlyingAmount) external returns (uint256 sharesBurned) {
        require(msg.sender == pool, "only pool");
        sharesBurned = (underlyingAmount * 1e18) / index;
        _burn(from, sharesBurned);
    }

    function accrue(uint256 bps) external {
        // Simulate interest by bumping the index.
        index = index + (index * bps) / 10_000;
    }

    /// @dev Balance reported in underlying units.
    function balanceOf(address account) public view override returns (uint256) {
        uint256 raw = super.balanceOf(account);
        return (raw * index) / 1e18;
    }
}

/// @notice Minimal mock of Aave v3 Pool. Supply pulls the underlying into an
///         escrow held by the aToken contract. Withdraw pays back from the
///         same escrow. The aToken's `index` grows when tests call `accrue`,
///         simulating supply yield.
contract MockAaveV3Pool is IAaveV3Pool {
    IERC20 public asset;
    MockAToken public aToken;

    constructor(address underlying_) {
        asset = IERC20(underlying_);
        aToken = new MockAToken(underlying_, address(this));
    }

    function supply(address /*asset_*/, uint256 amount, address onBehalfOf, uint16) external {
        asset.transferFrom(msg.sender, address(aToken), amount);
        aToken.mint(onBehalfOf, amount);
    }

    function withdraw(address /*asset_*/, uint256 amount, address to) external returns (uint256) {
        uint256 available = asset.balanceOf(address(aToken));
        uint256 take = amount > available ? available : amount;
        aToken.burn(msg.sender, take);
        // Pull from escrow to recipient.
        asset.transferFrom(address(aToken), to, take);
        return take;
    }

    function getReserveData(address /*asset_*/) external view returns (ReserveDataLegacy memory rd) {
        rd.aTokenAddress = address(aToken);
        rd.lastUpdateTimestamp = uint40(block.timestamp);
    }

    /// @notice Test helper: bump yield index by `bps`.
    function accrue(uint256 bps) external {
        aToken.accrue(bps);
    }
}
