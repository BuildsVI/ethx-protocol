// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20}      from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ISwapRouter} from "../../src/interfaces/ISwapRouter.sol";

/// @notice Simple deterministic router for tests. Holds a balance of tokens
///         that callers can swap against at a fixed conversion rate.
contract MockSwapRouter is ISwapRouter {
    /// @dev rate is denominated as tokenOut per tokenIn, scaled by 1e18.
    mapping(bytes32 => uint256) public rate; // keccak(tokenIn,tokenOut) -> rate18

    function setRate(address tokenIn, address tokenOut, uint256 rate18) external {
        rate[keccak256(abi.encodePacked(tokenIn, tokenOut))] = rate18;
    }

    function swap(
        address tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 minAmountOut,
        address recipient
    ) external returns (uint256 amountOut) {
        IERC20(tokenIn).transferFrom(msg.sender, address(this), amountIn);
        uint256 r = rate[keccak256(abi.encodePacked(tokenIn, tokenOut))];
        require(r > 0, "no rate");
        amountOut = (amountIn * r) / 1e18;
        require(amountOut >= minAmountOut, "slippage");
        IERC20(tokenOut).transfer(recipient, amountOut);
    }
}
