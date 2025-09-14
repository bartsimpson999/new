// Lightweight multiplayer via Firebase Realtime Database (client-side only)
// Host-authoritative: host simula, invia stato; guest invia input.
(function(){
  var Multiplayer = {
    db: null,
    roomId: null,
    isHost: false,
    matchId: null,
    // Initialize Firebase app
    initFirebase: function(config){
      if (!firebase || !firebase.initializeApp) throw new Error('Firebase SDK not loaded');
      if (firebase.apps && firebase.apps.length) {
        this.db = firebase.database();
      } else {
        firebase.initializeApp(config);
        this.db = firebase.database();
      }
    },
    setMatchId: function(mid){ this.matchId = mid; },
    getMatchId: function(){ return this.matchId; },
    // Create room as host
    createRoom: async function(roomId){
      if (!this.db) throw new Error('Firebase non configurato');
      this.roomId = roomId;
      this.isHost = true;
      const roomRef = this.db.ref('rooms/' + roomId);
      await roomRef.set({ status: 'waiting', createdAt: Date.now() });
      // store host wallet (if available)
      try {
        if (window.ethereum){
          const accs = await window.ethereum.request({ method: 'eth_requestAccounts' });
          await roomRef.child('players/host').set({ address: accs[0] });
        }
      } catch(_){}
      // Listen to guest inputs
      this.db.ref('rooms/' + roomId + '/inputs/guest').on('value', (snap)=>{
        var ev = snap.val(); if (!ev) return;
        if (window.controller && window.controller.game && ev.dir) {
          // apply guest input to snake[1]
          try { window.controller.game.snakes[1].turn(ev.dir); } catch(e){}
        }
      });
      // Guest presence
      this.db.ref('rooms/' + roomId + '/guest').on('value', (snap)=>{
        if (snap.val()) {
          // Ready to start (host clicks canvas to start existing handler)
          this.db.ref('rooms/' + roomId + '/status').set('ready');
        }
      });
      // Listen result -> sign and (if winner) try to settle
      var roomRef = this.db.ref('rooms/' + roomId);
      var self = this;
      roomRef.child('result').on('value', async function(s){
        var v = s.val(); if (!v) return;
        try { await self.handleResultAndSettle(v); } catch(e){ console.warn('settle error', e); }
      });
      // Host pushes state periodically after game starts
      var originalRunStep = window.controller && window.controller.runStep;
      var self = this;
      if (originalRunStep) {
        // Monkey-patch to also push state after each step
        window.controller.runStep = function(){
          originalRunStep.call(window.controller);
          try { self.pushState(); } catch(e) {}
        };
      }
    },
    // Join room as guest
    joinRoom: async function(roomId){
      if (!this.db) throw new Error('Firebase non configurato');
      this.roomId = roomId; this.isHost = false;
      const roomRef = this.db.ref('rooms/' + roomId);
      const snap = await roomRef.get();
      if (!snap.exists()) throw new Error('Room non trovata');
      await roomRef.child('guest').set({ joinedAt: Date.now() });
      // store guest wallet (if available)
      try {
        if (window.ethereum){
          const accs = await window.ethereum.request({ method: 'eth_requestAccounts' });
          await roomRef.child('players/guest').set({ address: accs[0] });
        }
      } catch(_){}
      // Listen to state updates to render
      this.db.ref('rooms/' + roomId + '/state').on('value', (snap)=>{
        var st = snap.val(); if (!st || !window.controller) return;
        if (window.controller.game && window.controller.game.setState) {
          window.controller.game.setState(st);
          window.controller.clear();
          window.controller.render();
        }
      });
      // Override local keyboard to send inputs only (for guest)
      $(document).off('keydown');
      $('html').keydown((event)=>{
        var dir = keyToDir(event.keyCode);
        if (dir) this.db.ref('rooms/' + roomId + '/inputs/guest').set({ dir: dir, t: Date.now() });
      });
      // Disable click-to-start for guest
      try { $('#canvas').off('click'); } catch(_){}
      // Listen result -> sign and (if winner) try to settle
      var self = this;
      roomRef.child('result').on('value', async function(s){
        var v = s.val(); if (!v) return;
        try { await self.handleResultAndSettle(v); } catch(e){ console.warn('settle error', e); }
      });
    },
    pushState: function(){
      if (!this.isHost || !this.roomId || !window.controller) return;
      var g = window.controller.game;
      var st = {
        snakes: g.snakes.map(function(s){ return {
          body: s.body,
          length: s.length,
          direction: s.direction,
          oldDirection: s.oldDirection
        }; }),
        food: g.food
      };
      this.db.ref('rooms/' + this.roomId + '/state').set(st);
      // Check result: if lose, publish winner
      var losers = g.lose();
      if (losers && losers !== -1 && losers.length){
        var winner = losers.indexOf(1) !== -1 ? 2 : 1;
        this.db.ref('rooms/' + this.roomId + '/result').set({ winner: winner, t: Date.now() });
      }
    },
    setMatchId: function(mid){
      this.matchId = mid;
      if (this.db && this.roomId) this.db.ref('rooms/' + this.roomId + '/matchId').set(String(mid));
    },
    getMatchId: function(){ return this.matchId; },
    handleResultAndSettle: async function(res){
      if (!window.Wager || !window.Wager.CONTRACT_ADDRESS || window.Wager.CONTRACT_ADDRESS === '0x0000000000000000000000000000000000000000') return; // not configured
      const roomRef = this.db.ref('rooms/' + this.roomId);
      // resolve winner address using mapping: 1=host, 2=guest
      const players = (await roomRef.child('players').get()).val() || {};
      const winnerAddr = res.winner === 1 ? (players.host && players.host.address) : (players.guest && players.guest.address);
      if (!winnerAddr) return;
      // get matchId
      var mid = this.matchId;
      if (!mid){
        const midSnap = await roomRef.child('matchId').get();
        mid = midSnap.exists() ? midSnap.val() : null;
        this.matchId = mid;
      }
      if (!mid) return; // no wager
      // sign
      await window.Wager.ensureSigner();
      const sig = await window.Wager.signResult(mid, winnerAddr);
      await roomRef.child('signatures/' + (this.isHost ? 'host' : 'guest')).set(sig);
      // if we are the winner, try to submit once both signatures available
      const sigs = (await roomRef.child('signatures').get()).val() || {};
      if (sigs.host && sigs.guest){
        const sig1 = sigs.host; const sig2 = sigs.guest;
        const accounts = await window.ethereum.request({ method: 'eth_accounts' });
        const me = (accounts && accounts[0] || '').toLowerCase();
        if (me === winnerAddr.toLowerCase()){
          await window.Wager.submitResult(mid, winnerAddr, sig1, sig2);
        }
      }
    }
  };

  function keyToDir(k){
    switch(k){
      case 37: return 'west';
      case 38: return 'north';
      case 39: return 'east';
      case 40: return 'south';
      case 65: return 'west';
      case 87: return 'north';
      case 68: return 'east';
      case 83: return 'south';
      default: return null;
    }
  }

  window.Multiplayer = Multiplayer;
})();
