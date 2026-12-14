// SPDX-License-Identifier: CC0-1.0
pragma solidity 0.9.0;

// Test fixtures for an in-memory chain. No privileged announcer or payment checks.
contract LocalAnnouncer {
    event Announcement(uint256 indexed schemeId, address indexed stealthAddress,
                       address indexed caller, bytes ephemeralPubKey, bytes metadata);

    function announce(uint256 schemeId, address to, bytes calldata key, bytes calldata metadata) external {
        emit Announcement(schemeId, to, msg.sender, key, metadata);
    }
}

// Only the ERC-20 surface used by the experiment. Trailing calldata is allowed.
contract LocalToken {
    mapping(address => uint256) public balanceOf;
    event Transfer(address indexed from, address indexed to, uint256 value);

    constructor() {
        balanceOf[msg.sender] = 1_000_000;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        emit Transfer(msg.sender, to, amount);
        return true;
    }
}
