// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @title ExplorerDemo - events and transactions for the explorer to show.
/// @notice Simple on purpose: create an item, sell it, leave a note. The `seed` script
///         uses it to produce activity.
contract ExplorerDemo {
    event ItemCreated(uint256 indexed id, address indexed owner, string name, uint256 price);
    event ItemSold(uint256 indexed id, address indexed buyer, uint256 price);
    event Note(string message);

    error WrongPrice(uint256 expected, uint256 received);
    error NotOwner(uint256 id, address caller);
    error TransferFailed(address to);

    uint256 public nextId = 1;

    mapping(uint256 => address) public ownerOf;
    mapping(uint256 => uint256) public priceOf;
    mapping(uint256 => string) public nameOf;

    function createItem(string calldata name, uint256 price) external returns (uint256 id) {
        id = nextId++;
        ownerOf[id] = msg.sender;
        priceOf[id] = price;
        nameOf[id] = name;
        emit ItemCreated(id, msg.sender, name, price);
    }

    function buyItem(uint256 id) external payable {
        uint256 price = priceOf[id];
        if (msg.value != price) revert WrongPrice(price, msg.value);

        address seller = ownerOf[id];
        if (seller == msg.sender) revert NotOwner(id, msg.sender);

        ownerOf[id] = msg.sender;

        (bool ok, ) = seller.call{value: msg.value}("");
        if (!ok) revert TransferFailed(seller);

        emit ItemSold(id, msg.sender, msg.value);
    }

    function note(string calldata message) external {
        emit Note(message);
    }

    /// @notice Always fails, to show what a failed transaction looks like. The fee is
    ///         still paid.
    function fail(string calldata reason) external pure {
        revert(reason);
    }
}
