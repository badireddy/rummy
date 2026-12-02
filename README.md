# Rummy

13-card Indian rummy for 2–6 players, in the browser. Play at **https://badireddy.github.io/rummy/**

1. The host opens the page, types a name and taps **Start a table**.
2. Tap **Send on WhatsApp** to share the table link. Friends open it, type their name and they're in.
3. The host taps **Deal**. Scores add up round by round on the scoreboard. Lowest total wins.

Players' browsers connect directly to the host's browser (WebRTC via the free PeerJS service), so there's no server or sign-up. The host's device runs the game and stores the scores, so **the host needs to keep the page open**. If it reloads, the table and scores come back and players reconnect automatically.

Rules: two decks plus two printed jokers, a cut joker makes its rank wild, at least two sequences with one pure to declare, card points capped at 80, first drop 20, middle drop 40, wrong show 80.

Files: `index.html` (UI and networking), `engine.js` (rules and game state), `peerjs.min.js` (PeerJS 1.5.5, MIT, see `PEERJS-LICENSE`).
