// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// Minimal mock of Uniswap V3 NonfungiblePositionManager for unit tests.
/// Tracks per-token positions with simple bookkeeping. Treats `liquidity`
/// as 1:1 with deposited amount0 (purely for testing — not realistic).
contract MockNonfungiblePositionManager is ERC721 {
    using SafeERC20 for IERC20;

    struct Position {
        address token0;
        address token1;
        uint24  fee;
        int24   tickLower;
        int24   tickUpper;
        uint128 liquidity;
        uint128 owed0;
        uint128 owed1;
        uint256 reserve0;
        uint256 reserve1;
    }

    uint256 public nextId = 1;
    mapping(uint256 => Position) public pos;

    constructor() ERC721("Mock V3 LP", "mV3LP") {}

    struct MintParams {
        address token0; address token1; uint24 fee;
        int24 tickLower; int24 tickUpper;
        uint256 amount0Desired; uint256 amount1Desired;
        uint256 amount0Min; uint256 amount1Min;
        address recipient; uint256 deadline;
    }
    function mint(MintParams calldata p)
        external
        returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1)
    {
        IERC20(p.token0).safeTransferFrom(msg.sender, address(this), p.amount0Desired);
        IERC20(p.token1).safeTransferFrom(msg.sender, address(this), p.amount1Desired);

        tokenId = nextId++;
        _mint(p.recipient, tokenId);

        liquidity = uint128(p.amount0Desired); // mock: liq = amount0
        amount0 = p.amount0Desired;
        amount1 = p.amount1Desired;

        pos[tokenId] = Position({
            token0: p.token0, token1: p.token1, fee: p.fee,
            tickLower: p.tickLower, tickUpper: p.tickUpper,
            liquidity: liquidity, owed0: 0, owed1: 0,
            reserve0: amount0, reserve1: amount1
        });
    }

    struct IncreaseLiquidityParams {
        uint256 tokenId; uint256 amount0Desired; uint256 amount1Desired;
        uint256 amount0Min; uint256 amount1Min; uint256 deadline;
    }
    function increaseLiquidity(IncreaseLiquidityParams calldata p)
        external
        returns (uint128 liquidity, uint256 amount0, uint256 amount1)
    {
        Position storage P = pos[p.tokenId];
        IERC20(P.token0).safeTransferFrom(msg.sender, address(this), p.amount0Desired);
        IERC20(P.token1).safeTransferFrom(msg.sender, address(this), p.amount1Desired);
        liquidity = uint128(p.amount0Desired);
        amount0 = p.amount0Desired;
        amount1 = p.amount1Desired;
        P.liquidity += liquidity;
        P.reserve0  += amount0;
        P.reserve1  += amount1;
    }

    struct DecreaseLiquidityParams {
        uint256 tokenId; uint128 liquidity;
        uint256 amount0Min; uint256 amount1Min; uint256 deadline;
    }
    function decreaseLiquidity(DecreaseLiquidityParams calldata p)
        external
        returns (uint256 amount0, uint256 amount1)
    {
        Position storage P = pos[p.tokenId];
        require(P.liquidity >= p.liquidity, "liq");
        // Proportional withdraw
        amount0 = (P.reserve0 * p.liquidity) / P.liquidity;
        amount1 = (P.reserve1 * p.liquidity) / P.liquidity;
        P.liquidity -= p.liquidity;
        P.reserve0  -= amount0;
        P.reserve1  -= amount1;
        // Move to "owed" so collect can pull
        P.owed0 += uint128(amount0);
        P.owed1 += uint128(amount1);
    }

    struct CollectParams {
        uint256 tokenId; address recipient;
        uint128 amount0Max; uint128 amount1Max;
    }
    function collect(CollectParams calldata p)
        external
        returns (uint256 amount0, uint256 amount1)
    {
        Position storage P = pos[p.tokenId];
        amount0 = P.owed0 < p.amount0Max ? P.owed0 : p.amount0Max;
        amount1 = P.owed1 < p.amount1Max ? P.owed1 : p.amount1Max;
        P.owed0 -= uint128(amount0);
        P.owed1 -= uint128(amount1);
        if (amount0 > 0) IERC20(P.token0).safeTransfer(p.recipient, amount0);
        if (amount1 > 0) IERC20(P.token1).safeTransfer(p.recipient, amount1);
    }

    function positions(uint256 tokenId)
        external
        view
        returns (
            uint96 nonce, address operator, address token0, address token1, uint24 fee,
            int24 tickLower, int24 tickUpper, uint128 liquidity,
            uint256 fg0, uint256 fg1, uint128 owed0, uint128 owed1
        )
    {
        Position memory P = pos[tokenId];
        return (0, address(0), P.token0, P.token1, P.fee, P.tickLower, P.tickUpper,
                P.liquidity, 0, 0, P.owed0, P.owed1);
    }

    function burn(uint256 tokenId) external { _burn(tokenId); }

    /// Test helper: simulate fee accrual on a position.
    function accrueFees(uint256 tokenId, uint128 fee0, uint128 fee1) external {
        pos[tokenId].owed0 += fee0;
        pos[tokenId].owed1 += fee1;
    }
}
