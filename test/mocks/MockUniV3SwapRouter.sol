// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

interface IMintable { function mint(address to, uint256 amt) external; }

/// Mock Uniswap V3 SwapRouter for ETHX-zapper tests. Behaves as a constant-price
/// AMM with a configurable rate. Pulls tokenIn from sender (recipient signature
/// matches V3 exactly).
contract MockUniV3SwapRouter {
    using SafeERC20 for IERC20;

    /// rate[in][out] = how many `out` per 1e18 `in` (i.e., the price).
    mapping(address => mapping(address => uint256)) public rateOf;

    function setRate(address tokenIn, address tokenOut, uint256 rate) external {
        rateOf[tokenIn][tokenOut] = rate;
    }

    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint24  fee;
        address recipient;
        uint256 deadline;
        uint256 amountIn;
        uint256 amountOutMinimum;
        uint160 sqrtPriceLimitX96;
    }

    function exactInputSingle(ExactInputSingleParams calldata p) external payable returns (uint256 amountOut) {
        IERC20(p.tokenIn).safeTransferFrom(msg.sender, address(this), p.amountIn);
        uint256 rate = rateOf[p.tokenIn][p.tokenOut];
        require(rate > 0, "rate=0");
        amountOut = (p.amountIn * rate) / 1e18;
        require(amountOut >= p.amountOutMinimum, "slippage");
        // Mint or transfer; mint for simplicity.
        IMintable(p.tokenOut).mint(p.recipient, amountOut);
    }
}
