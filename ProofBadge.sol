// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

// Testnet prototype. Tested end to end on BSC testnet; not audited.

import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";

contract ProofBadge is ZamaBscConfig {
    address public immutable owner;
    IERC7984 public immutable token; // private test dollar (6 decimals)

    mapping(address => bool) public approvedMerchant;
    mapping(address => uint256) public merchantCount; // per affiliate
    mapping(address => mapping(address => bool)) private counted;
    mapping(address => euint64) private totals; // encrypted

    mapping(address => mapping(uint64 => ebool)) private pending;
    mapping(address => mapping(uint64 => uint256)) public verifiedAt; // 0 = not verified

    event MerchantSet(address indexed merchant, bool approved);
    event CommissionSent(address indexed merchant, address indexed affiliate);
    event ProofRequested(address indexed affiliate, uint64 level, ebool handle);
    event ProofResult(address indexed affiliate, uint64 level, bool passed);

    constructor(IERC7984 _token) {
        owner = msg.sender;
        token = _token;
    }

    function setMerchant(address merchant, bool approved) external {
        require(msg.sender == owner, "Only owner");
        approvedMerchant[merchant] = approved;
        emit MerchantSet(merchant, approved);
    }

    // The merchant must first call token.setOperator(thisContract, expiry).
    function payCommission(address affiliate, externalEuint64 encAmount, bytes calldata inputProof) external {
        require(approvedMerchant[msg.sender], "Merchant not approved");
        require(affiliate != msg.sender, "Cannot pay yourself");

        euint64 amount = FHE.fromExternal(encAmount, inputProof);
        FHE.allowTransient(amount, address(token));

        // Count what actually moved. It is zero if the balance is too low.
        euint64 sent = token.confidentialTransferFrom(msg.sender, affiliate, amount);

        euint64 total = FHE.add(totals[affiliate], sent);
        totals[affiliate] = total;
        FHE.allowThis(total);
        FHE.allow(total, affiliate);

        if (!counted[affiliate][msg.sender]) {
            counted[affiliate][msg.sender] = true;
            merchantCount[affiliate]++;
        }
        emit CommissionSent(msg.sender, affiliate);
    }

    // The affiliate uses this to read their own encrypted total.
    function myTotal() external view returns (euint64) {
        return totals[msg.sender];
    }

    // Step 1: compare privately and make only the yes/no answer readable.
    function requestProof(uint64 level) external {
        require(level == 100e6 || level == 1_000e6 || level == 10_000e6, "Unknown level");
        require(merchantCount[msg.sender] > 0, "No commissions yet");

        ebool passed = FHE.ge(totals[msg.sender], level);
        FHE.allowThis(passed);
        FHE.makePubliclyDecryptable(passed);
        pending[msg.sender][level] = passed;
        emit ProofRequested(msg.sender, level, passed);
    }

    // Step 2: submit the answer with Zama's signature, which is checked here.
    function finishProof(address affiliate, uint64 level, bool passed, bytes calldata decryptionProof) external {
        ebool handle = pending[affiliate][level];
        require(FHE.isInitialized(handle), "Nothing pending");

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = ebool.unwrap(handle);
        FHE.checkSignatures(handles, abi.encode(passed), decryptionProof);

        pending[affiliate][level] = ebool.wrap(bytes32(0));
        if (passed) verifiedAt[affiliate][level] = block.timestamp;
        emit ProofResult(affiliate, level, passed);
    }
}
