# 2 Player Snake

A simple 2 player snake game made with html5 canvas and javascript.

One player moves with wasd, the other moves with arrow keys.

Game ends when they collide with one another (edges loop around).

## Online Multiplayer + MetaMask (Pages)

This version adds:
- Wallet connect via MetaMask.
- Client-side lobby with Firebase Realtime Database (host-authoritative).
- Optional on-chain wager with 10% fee and winner-takes-all payout via an escrow contract.

### Quick Start (offline)
- Open `index.html` on GitHub Pages or locally.
- Click the canvas to start. Arrow keys = Player 1, WASD = Player 2.

### Multiplayer Setup (Firebase)
GitHub Pages is static. Multiplayer uses Firebase Realtime Database from the browser.

1) Create a Firebase project and Realtime Database.
2) Create `firebase-config.js` in this folder with:
```
window.FIREBASE_CONFIG = {
  apiKey: "...",
  authDomain: "...",
  databaseURL: "...",
  projectId: "...",
  storageBucket: "...",
  messagingSenderId: "...",
  appId: "..."
};
```
3) Push to GitHub and open your Pages site.
4) Host clicks "Create Room" (enter a Room ID) and then clicks the canvas to start; guest clicks "Join Room" with the same Room ID. Host simulates and broadcasts the state; guest sends inputs.

### On-chain Wager (10% fee, winner takes all)
Requires deploying the provided contract and setting its address in `wager.js`.

1) Deploy `contracts/SnakeWager.sol` (e.g., via Remix) on your target EVM chain, passing your wallet (or fee recipient) to the constructor. Fee is 10% by default.
2) In `wager.js`, set `CONTRACT_ADDRESS` to the deployed address.
3) On the page, enable "Wager mode":
   - Enter ERC20 token address and stake amount (raw units, not decimals-formatted).
   - Click Approve to allow the contract to transfer your stake.
   - Host clicks Create Match; guest clicks Join Match.
4) Play the game. After a winner is determined, both players will need to sign the result (UI work-in-progress): the winner submits both signatures on-chain to settle. Note: settlement requires both signatures; players must cooperate to avoid funds being locked.

Security note: This is a demo and has not been audited. Use at your own risk.
