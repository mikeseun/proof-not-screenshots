// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

// PRACTICE ONLY. Anyone can pay anyone, so these badges prove nothing.
import {ProofBadgeBase, IERC7984} from "./ProofBadgeBase.sol";

contract ProofBadgeSandbox is ProofBadgeBase {
    constructor(IERC7984 _token) ProofBadgeBase(_token) {}

    function _checkPayment(address) internal view override {}
}
