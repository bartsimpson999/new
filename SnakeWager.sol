// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
}

library ECDSA {
    function recover(bytes32 hash, bytes memory signature) internal pure returns (address) {
        if (signature.length != 65) revert("BadSigLen");
        bytes32 r; bytes32 s; uint8 v;
        assembly {
            r := mload(add(signature, 0x20))
            s := mload(add(signature, 0x40))
            v := byte(0, mload(add(signature, 0x60)))
        }
        if (v < 27) v += 27;
        require(v == 27 || v == 28, "BadV");
        return ecrecover(hash, v, r, s);
    }
}

contract SnakeWager {
    using ECDSA for bytes32;

    struct Match {
        address token;
        uint256 stake;
        address player1;
        address player2;
        bool p1Deposited;
        bool p2Deposited;
        bool settled;
    }

    address public owner;
    address public feeRecipient;
    uint256 public feeBps = 1000; // 10%

    Match[] public matches;

    event MatchCreated(uint256 indexed matchId, address indexed creator, address token, uint256 stake);
    event MatchJoined(uint256 indexed matchId, address indexed joiner);
    event MatchSettled(uint256 indexed matchId, address indexed winner, uint256 payout, uint256 fee);

    constructor(address _feeRecipient) {
        owner = msg.sender;
        feeRecipient = _feeRecipient == address(0) ? msg.sender : _feeRecipient;
    }

    function setFee(uint256 _bps) external {
        require(msg.sender == owner, "only owner");
        require(_bps <= 2000, "max 20%");
        feeBps = _bps;
    }

    function setFeeRecipient(address _r) external {
        require(msg.sender == owner, "only owner");
        feeRecipient = _r;
    }

    function createMatch(address token, uint256 stake) external returns (uint256 id) {
        require(stake > 0, "stake>0");
        matches.push();
        id = matches.length - 1;
        Match storage m = matches[id];
        m.token = token;
        m.stake = stake;
        m.player1 = msg.sender;
        _deposit(token, msg.sender, stake);
        m.p1Deposited = true;
        emit MatchCreated(id, msg.sender, token, stake);
    }

    function joinMatch(uint256 matchId) external {
        Match storage m = matches[matchId];
        require(!m.settled && m.player1 != address(0), "bad match");
        require(m.player2 == address(0), "taken");
        m.player2 = msg.sender;
        _deposit(m.token, msg.sender, m.stake);
        m.p2Deposited = true;
        emit MatchJoined(matchId, msg.sender);
    }

    // EIP-712 domain separator
    function _domainSeparatorV4() internal view returns (bytes32) {
        return keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256(bytes("SnakeWager")),
                keccak256(bytes("1")),
                block.chainid,
                address(this)
            )
        );
    }

    bytes32 private constant MATCHRESULT_TYPEHASH = keccak256("MatchResult(uint256 matchId,address winner)");

    function _hashResult(uint256 matchId, address winner) internal view returns (bytes32) {
        return keccak256(abi.encode(MATCHRESULT_TYPEHASH, matchId, winner));
    }

    function submitResult(uint256 matchId, address winner, bytes memory sig1, bytes memory sig2) external {
        Match storage m = matches[matchId];
        require(!m.settled && m.player1 != address(0) && m.player2 != address(0), "bad match");
        require(m.p1Deposited && m.p2Deposited, "not funded");
        require(winner == m.player1 || winner == m.player2, "bad winner");
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", _domainSeparatorV4(), _hashResult(matchId, winner)));
        address r1 = digest.recover(sig1);
        address r2 = digest.recover(sig2);
        require(
            (r1 == m.player1 && r2 == m.player2) || (r1 == m.player2 && r2 == m.player1),
            "bad sigs"
        );

        uint256 pot = m.stake * 2;
        uint256 fee = (pot * feeBps) / 10000;
        uint256 payout = pot - fee;
        m.settled = true;
        require(IERC20(m.token).transfer(feeRecipient, fee), "fee xfer fail");
        require(IERC20(m.token).transfer(winner, payout), "payout fail");
        emit MatchSettled(matchId, winner, payout, fee);
    }

    function _deposit(address token, address from, uint256 amount) internal {
        require(IERC20(token).transferFrom(from, address(this), amount), "xferFrom fail");
    }
}

