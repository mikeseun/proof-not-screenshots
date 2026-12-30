// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

// Testnet prototype, not audited.
import {ProofBadgeBase, IERC7984} from "./ProofBadgeBase.sol";

contract ProofBadge is ProofBadgeBase {
    address public immutable owner;
    mapping(address => bool) public approvedMerchant;
    event MerchantSet(address indexed merchant, bool approved);

    constructor(IERC7984 _token) ProofBadgeBase(_token) {
        owner = msg.sender;
    }

    function setMerchant(address merchant, bool approved) external {
        require(msg.sender == owner, "Only owner");
        approvedMerchant[merchant] = approved;
        emit MerchantSet(merchant, approved);
    }

    function _checkPayment(address affiliate) internal view override {
        require(approvedMerchant[msg.sender], "Merchant not approved");
        require(affiliate != msg.sender, "Cannot pay yourself");
    }
}
