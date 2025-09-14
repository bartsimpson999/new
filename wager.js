// On-chain wager escrow integration (Ethers.js v5 UMD)
// Requires a deployed SnakeWager contract; set CONTRACT_ADDRESS below.
(function(){
  const CONTRACT_ADDRESS = '0x0000000000000000000000000000000000000000'; // TODO: replace with deployed address
  const ABI = [
    {
      "inputs": [
        {"internalType":"address","name":"token","type":"address"},
        {"internalType":"uint256","name":"stake","type":"uint256"}
      ], "name":"createMatch", "outputs":[{"internalType":"uint256","name":"","type":"uint256"}], "stateMutability":"nonpayable","type":"function"
    },
    { "inputs":[{"internalType":"uint256","name":"matchId","type":"uint256"}], "name":"joinMatch", "outputs":[], "stateMutability":"nonpayable","type":"function" },
    { "inputs":[{"internalType":"uint256","name":"matchId","type":"uint256"},{"internalType":"address","name":"winner","type":"address"},{"internalType":"bytes","name":"sig1","type":"bytes"},{"internalType":"bytes","name":"sig2","type":"bytes"}], "name":"submitResult", "outputs":[], "stateMutability":"nonpayable","type":"function" },
    { "inputs":[], "name":"feeBps", "outputs":[{"internalType":"uint256","name":"","type":"uint256"}], "stateMutability":"view","type":"function" },
    { "inputs":[], "name":"owner", "outputs":[{"internalType":"address","name":"","type":"address"}], "stateMutability":"view","type":"function" }
  ];
  const ERC20_ABI = [
    {"constant":false,"inputs":[{"name":"_spender","type":"address"},{"name":"_value","type":"uint256"}],"name":"approve","outputs":[{"name":"","type":"bool"}],"type":"function"},
    {"constant":true,"inputs":[{"name":"","type":"address"},{"name":"","type":"address"}],"name":"allowance","outputs":[{"name":"","type":"uint256"}],"type":"function"}
  ];

  const Wager = {
    CONTRACT_ADDRESS: CONTRACT_ADDRESS,
    provider: null, signer: null, contract: null,
    async ensureSigner(){
      if (!window.ethereum) throw new Error('MetaMask non disponibile');
      if (!this.provider) this.provider = new ethers.providers.Web3Provider(window.ethereum);
      await this.provider.send('eth_requestAccounts', []);
      this.signer = this.provider.getSigner();
      this.contract = new ethers.Contract(CONTRACT_ADDRESS, ABI, this.signer);
      return this.signer;
    },
    async approve(tokenAddr, spender, amount){
      const token = new ethers.Contract(tokenAddr, ERC20_ABI, this.signer);
      const tx = await token.approve(spender, ethers.BigNumber.from(amount));
      return await tx.wait();
    },
    async createMatch(tokenAddr, stake){
      const tx = await this.contract.createMatch(tokenAddr, ethers.BigNumber.from(stake));
      const rc = await tx.wait();
      // naive parse: assume first event or read return via callStatic before sending
      try {
        const ret = await this.contract.callStatic.createMatch(tokenAddr, ethers.BigNumber.from(stake));
        return ret.toString();
      } catch(e){
        return null;
      }
    },
    async joinMatch(matchId){
      const tx = await this.contract.joinMatch(ethers.BigNumber.from(matchId));
      return await tx.wait();
    },
    async signResult(matchId, winnerAddress){
      const chainId = (await this.provider.getNetwork()).chainId;
      const domain = { name: 'SnakeWager', version: '1', chainId: chainId, verifyingContract: CONTRACT_ADDRESS };
      const types = { MatchResult: [ { name: 'matchId', type: 'uint256' }, { name: 'winner', type: 'address' } ] };
      const value = { matchId: ethers.BigNumber.from(matchId).toString(), winner: winnerAddress };
      const signer = this.signer;
      const sig = await signer._signTypedData(domain, types, value);
      return sig;
    },
    async submitResult(matchId, winnerAddress, sig1, sig2){
      const tx = await this.contract.submitResult(ethers.BigNumber.from(matchId), winnerAddress, sig1, sig2);
      return await tx.wait();
    }
  };

  window.Wager = Wager;
})();

