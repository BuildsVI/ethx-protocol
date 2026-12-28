// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IPriceProvider} from "../../src/interfaces/IPriceProvider.sol";

contract MockPriceProvider is IPriceProvider {
    mapping(address => uint256) public price18;

    function setPrice(address token, uint256 p18) external {
        price18[token] = p18;
    }

    function priceUsd(address token) external view returns (uint256) {
        return price18[token];
    }
}
