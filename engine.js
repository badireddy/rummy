/* 13-card Indian Rummy engine: rules, validation, scoring and the host's game state.
   Pure logic, no DOM or network. Used by index.html and by tests. */
(function (root) {
  'use strict';
  const SUITS = ['S', 'H', 'D', 'C'];
  const MAX_PLAYERS = 6;
  const CAP = 80, FIRST_DROP = 20, MIDDLE_DROP = 40, WRONG_SHOW = 80;

  function rnd(n) {
    if (root.crypto && root.crypto.getRandomValues) {
      const a = new Uint32Array(1); root.crypto.getRandomValues(a); return a[0] % n;
    }
    return Math.floor(Math.random() * n);
  }
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  // Two standard decks plus two printed jokers = 106 cards.
  function makeDeck() {
    const d = []; let id = 0;
    for (let k = 0; k < 2; k++) for (const s of SUITS) for (let r = 1; r <= 13; r++) d.push({ id: 'c' + (id++), r, s });
    d.push({ id: 'c' + (id++), r: 0, s: 'J' }); d.push({ id: 'c' + (id++), r: 0, s: 'J' });
    return shuffle(d);
  }

  const isWild = (c, wr) => c.s === 'J' || c.r === wr;
  const value = (c, wr) => isWild(c, wr) ? 0 : (c.r === 1 || c.r > 10 ? 10 : c.r);

  function runOK(ranks) { // distinct consecutive ranks, ace low or high, no wrap
    const t = rs => { const s = [...rs].sort((a, b) => a - b); for (let i = 1; i < s.length; i++) if (s[i] !== s[i - 1] + 1) return false; return true; };
    return t(ranks) || (ranks.includes(1) && t(ranks.map(r => r === 1 ? 14 : r)));
  }
  function isPureSeq(cards) {
    if (cards.length < 3 || cards.some(c => c.s === 'J')) return false;
    if (cards.some(c => c.s !== cards[0].s)) return false;
    return runOK(cards.map(c => c.r));
  }
  function isSeq(cards, wr) {
    if (cards.length < 3) return false;
    const nat = cards.filter(c => !isWild(c, wr));
    if (!nat.length) return true;
    if (nat.some(c => c.s !== nat[0].s)) return false;
    const fits = rs => {
      const s = [...rs].sort((a, b) => a - b);
      for (let i = 1; i < s.length; i++) if (s[i] === s[i - 1]) return false;
      const span = s[s.length - 1] - s[0] + 1;
      return span <= cards.length; // gaps and ends are filled by jokers; a 13-wide window always fits
    };
    const rs = nat.map(c => c.r);
    return fits(rs) || (rs.includes(1) && fits(rs.map(r => r === 1 ? 14 : r)));
  }
  function isSet(cards, wr) {
    if (cards.length < 3 || cards.length > 4) return false;
    const nat = cards.filter(c => !isWild(c, wr));
    if (!nat.length) return true;
    if (nat.some(c => c.r !== nat[0].r)) return false;
    return new Set(nat.map(c => c.s)).size === nat.length;
  }
  function classify(cards, wr) {
    if (isPureSeq(cards)) return 'pure';
    if (isSeq(cards, wr)) return 'seq';
    if (isSet(cards, wr)) return 'set';
    return 'none';
  }
  function validDeclare(groups, wr) {
    const n = groups.reduce((a, g) => a + g.length, 0);
    if (n !== 13) return { ok: false, why: 'Need all 13 cards in groups' };
    const k = groups.map(g => classify(g, wr));
    if (k.includes('none')) return { ok: false, why: 'Some groups are not valid sets or sequences' };
    if (!k.includes('pure')) return { ok: false, why: 'No pure sequence' };
    if (k.filter(x => x === 'pure' || x === 'seq').length < 2) return { ok: false, why: 'Need two sequences' };
    return { ok: true };
  }
  // Points for a non-winner, from how they arranged their hand.
  function scoreHand(groups, wr) {
    const k = groups.map(g => classify(g, wr));
    const seqs = k.filter(x => x === 'pure' || x === 'seq').length;
    let pts = 0;
    groups.forEach((g, i) => {
      let counts;
      if (!k.includes('pure')) counts = true;
      else if (seqs < 2) counts = k[i] !== 'pure';
      else counts = k[i] === 'none';
      if (counts) for (const c of g) pts += value(c, wr);
    });
    return Math.min(CAP, pts);
  }

  /* ---------------- Host game state ---------------- */
  function newTable(code) {
    return { v: 1, code, phase: 'lobby', round: 0, players: [], seat: [], dealer: -1, deck: [], open: [], wild: null, wr: 0,
      hands: {}, arr: {}, turn: 0, drew: false, played: {}, out: {}, shows: {}, winner: null, history: [], log: [], pidSeq: 0 };
  }
  const P = (S, token) => S.players.find(p => p.token === token);
  function log(S, msg) { S.log.push(msg); if (S.log.length > 40) S.log.shift(); }
  const nameOf = (S, t) => (P(S, t) || {}).name || 'Someone';

  function join(S, token, name) {
    name = String(name || '').trim().slice(0, 16) || 'Player';
    let p = P(S, token);
    if (p) { p.name = name; return { ok: true, p }; }
    if (S.players.length >= MAX_PLAYERS) return { ok: false, why: 'Table is full (6 players)' };
    p = { token, pid: 'p' + (++S.pidSeq), name, total: 0 };
    S.players.push(p);
    log(S, name + ' joined');
    return { ok: true, p };
  }
  function removePlayer(S, pid) {
    if (S.phase === 'play' || S.phase === 'show') return { ok: false, why: 'Finish the round first' };
    const i = S.players.findIndex(p => p.pid === pid);
    if (i < 0) return { ok: false };
    log(S, S.players[i].name + ' left the table');
    S.players.splice(i, 1);
    return { ok: true };
  }

  function deal(S) {
    if (S.players.length < 2) return { ok: false, why: 'Need at least 2 players' };
    S.round++; S.phase = 'play';
    S.seat = S.players.map(p => p.token);
    S.dealer = (S.dealer + 1) % S.seat.length;
    S.deck = makeDeck(); S.hands = {}; S.arr = {}; S.played = {}; S.out = {}; S.shows = {}; S.winner = null;
    for (const t of S.seat) S.hands[t] = S.deck.splice(0, 13);
    S.wild = S.deck.pop();
    S.wr = S.wild.s === 'J' ? 1 : S.wild.r; // printed joker as cut joker makes aces wild
    S.open = [S.deck.pop()];
    S.turn = (S.dealer + 1) % S.seat.length; S.drew = false;
    log(S, 'Round ' + S.round + ' dealt');
    return { ok: true };
  }
  const active = S => S.seat.filter(t => !S.out[t]);
  const turnToken = S => S.seat[S.turn];
  function advance(S) {
    const n = S.seat.length;
    for (let k = 1; k <= n; k++) { const i = (S.turn + k) % n; if (!S.out[S.seat[i]]) { S.turn = i; break; } }
    S.drew = false;
  }
  function checkLastStanding(S) {
    const a = active(S);
    if (a.length === 1 && S.phase === 'play') {
      S.winner = a[0];
      S.shows[a[0]] = { groups: groupsFor(S, a[0]), points: 0 };
      log(S, nameOf(S, a[0]) + ' wins, everyone else is out');
      finishRound(S);
    }
  }
  function myTurn(S, token) {
    if (S.phase !== 'play') return 'The round is not in play';
    if (turnToken(S) !== token) return 'Not your turn';
    return null;
  }
  function draw(S, token, from) {
    const e = myTurn(S, token); if (e) return { ok: false, why: e };
    if (S.drew) return { ok: false, why: 'Already drew, now discard' };
    let c;
    if (from === 'open') { if (!S.open.length) return { ok: false, why: 'Open pile is empty' }; c = S.open.pop(); }
    else {
      if (!S.deck.length) { const top = S.open.pop(); S.deck = shuffle(S.open); S.open = [top]; log(S, 'Deck reshuffled'); }
      if (!S.deck.length) return { ok: false, why: 'No cards left' };
      c = S.deck.pop();
    }
    S.hands[token].push(c); S.drew = true; S.played[token] = true;
    log(S, nameOf(S, token) + (from === 'open' ? ' picked up the open card' : ' drew from the deck'));
    return { ok: true, card: c };
  }
  function takeCard(S, token, id) {
    const h = S.hands[token]; const i = h.findIndex(c => c.id === id);
    return i < 0 ? null : h.splice(i, 1)[0];
  }
  function discard(S, token, id) {
    const e = myTurn(S, token); if (e) return { ok: false, why: e };
    if (!S.drew) return { ok: false, why: 'Draw a card first' };
    const c = takeCard(S, token, id); if (!c) return { ok: false, why: 'Card not in hand' };
    S.open.push(c); advance(S);
    return { ok: true };
  }
  function drop(S, token) {
    const e = myTurn(S, token); if (e) return { ok: false, why: e };
    if (S.drew) return { ok: false, why: 'You can only drop before drawing' };
    const pts = S.played[token] ? MIDDLE_DROP : FIRST_DROP;
    S.out[token] = { kind: 'drop', pts };
    log(S, nameOf(S, token) + ' dropped (' + pts + ')');
    advance(S); checkLastStanding(S);
    return { ok: true };
  }
  // Resolve a client's arrangement (arrays of ids) against the real hand.
  function resolveGroups(S, token, idGroups, expect) {
    const hand = S.hands[token] || []; const map = new Map(hand.map(c => [c.id, c])); const seen = new Set();
    const out = [];
    for (const g of (Array.isArray(idGroups) ? idGroups : [])) {
      const cg = [];
      for (const id of (Array.isArray(g) ? g : [])) { const c = map.get(id); if (!c || seen.has(id)) return null; seen.add(id); cg.push(c); }
      if (cg.length) out.push(cg);
    }
    if (seen.size !== expect) return null;
    return out;
  }
  function groupsFor(S, token) { // stored arrangement, with any leftover cards as one extra group
    const hand = S.hands[token] || []; const map = new Map(hand.map(c => [c.id, c])); const seen = new Set(); const out = [];
    for (const g of (S.arr[token] || [])) { const cg = []; for (const id of g) { if (map.has(id) && !seen.has(id)) { seen.add(id); cg.push(map.get(id)); } } if (cg.length) out.push(cg); }
    const rest = hand.filter(c => !seen.has(c.id)); if (rest.length) out.push(rest);
    return out;
  }
  function setArrangement(S, token, idGroups) {
    if (!S.hands[token]) return { ok: false };
    S.arr[token] = (Array.isArray(idGroups) ? idGroups : []).slice(0, 20).map(g => (Array.isArray(g) ? g : []).slice(0, 14).map(String));
    return { ok: true };
  }
  function declare(S, token, finishId, idGroups) {
    const e = myTurn(S, token); if (e) return { ok: false, why: e };
    if (!S.drew || S.hands[token].length !== 14) return { ok: false, why: 'Draw first, then declare with 14 cards' };
    const fin = S.hands[token].find(c => c.id === finishId); if (!fin) return { ok: false, why: 'Pick the card to finish with' };
    const rest = (idGroups || []).map(g => (g || []).filter(id => id !== finishId));
    S.hands[token] = S.hands[token].filter(c => c.id !== finishId);
    const groups = resolveGroups(S, token, rest, 13);
    const v = groups ? validDeclare(groups, S.wr) : { ok: false, why: 'Arrangement does not match your hand' };
    S.open.push(fin);
    if (!v.ok) {
      S.out[token] = { kind: 'wrong', pts: WRONG_SHOW, why: v.why, groups: groups || groupsFor(S, token) };
      log(S, nameOf(S, token) + ' made a wrong show (' + v.why + ') and takes 80');
      advance(S); checkLastStanding(S);
      return { ok: true, valid: false, why: v.why };
    }
    S.winner = token; S.phase = 'show';
    S.arr[token] = groups.map(g => g.map(c => c.id));
    S.shows[token] = { groups, points: 0 };
    log(S, nameOf(S, token) + ' declared');
    return { ok: true, valid: true };
  }
  function show(S, token, idGroups) {
    if (S.phase !== 'show') return { ok: false, why: 'No declaration to respond to' };
    if (token === S.winner || S.out[token] || !S.hands[token]) return { ok: false, why: 'Nothing to submit' };
    if (S.shows[token]) return { ok: false, why: 'Already submitted' };
    const groups = resolveGroups(S, token, idGroups, S.hands[token].length) || groupsFor(S, token);
    S.shows[token] = { groups, points: scoreHand(groups, S.wr) };
    S.arr[token] = groups.map(g => g.map(c => c.id));
    if (active(S).every(t => S.shows[t])) finishRound(S);
    return { ok: true };
  }
  function forceFinish(S) {
    if (S.phase !== 'show') return { ok: false };
    for (const t of active(S)) if (!S.shows[t]) { const g = groupsFor(S, t); S.shows[t] = { groups: g, points: scoreHand(g, S.wr) }; }
    finishRound(S); return { ok: true };
  }
  function finishRound(S) {
    const scores = {};
    for (const t of S.seat) {
      const pts = S.out[t] ? S.out[t].pts : (S.shows[t] ? S.shows[t].points : 0);
      const p = P(S, t); if (p) { p.total += pts; scores[p.pid] = pts; }
    }
    const w = P(S, S.winner);
    S.history.push({ round: S.round, winner: w ? w.pid : null, scores, names: Object.fromEntries(S.players.map(p => [p.pid, p.name])) });
    S.phase = 'done';
  }
  function resetScores(S) {
    if (S.phase === 'play' || S.phase === 'show') return { ok: false, why: 'Finish the round first' };
    S.players.forEach(p => p.total = 0); S.history = []; S.round = 0; S.phase = 'lobby'; log(S, 'Scores reset'); return { ok: true };
  }

  // What one player is allowed to see.
  function view(S, token, connected) {
    const reveal = S.phase === 'show' || S.phase === 'done';
    const players = S.players.map(p => {
      const inRound = S.seat.includes(p.token) && S.phase !== 'lobby';
      const o = S.out[p.token];
      return { pid: p.pid, name: p.name, total: p.total, inRound, out: o ? o.kind : null, outPts: o ? o.pts : null,
        count: inRound && S.hands[p.token] ? S.hands[p.token].length : 0, connected: !!(connected && connected[p.pid]),
        turn: S.phase === 'play' && turnToken(S) === p.token, winner: S.winner === p.token, submitted: !!S.shows[p.token] };
    });
    const me = P(S, token);
    let results = null;
    if (reveal) results = S.seat.map(t => {
      const p = P(S, t); const o = S.out[t]; const sh = S.shows[t];
      const groups = sh ? sh.groups : (o && o.groups) || (S.phase === 'done' ? groupsFor(S, t) : null);
      return { pid: p ? p.pid : '', name: nameOf(S, t), winner: S.winner === t, out: o ? o.kind : null, why: o && o.why || null,
        points: o ? o.pts : (sh ? sh.points : null), groups: groups ? groups.map(g => ({ cards: g, kind: classify(g, S.wr) })) : null };
    });
    return {
      code: S.code, phase: S.phase, round: S.round, players, me: me ? me.pid : null,
      inRound: !!(me && S.seat.includes(token) && S.phase !== 'lobby'),
      myTurn: S.phase === 'play' && turnToken(S) === token, drew: S.drew, played: !!S.played[token],
      out: S.out[token] ? S.out[token].kind : null, submitted: !!S.shows[token],
      hand: S.hands[token] || [], arr: S.arr[token] || null,
      openTop: S.open.length ? S.open[S.open.length - 1] : null, openCount: S.open.length, closedCount: S.deck.length,
      wild: S.wild, wr: S.wr, results, history: S.history, log: S.log.slice(-6)
    };
  }

  const api = { SUITS, makeDeck, shuffle, isWild, value, isPureSeq, isSeq, isSet, classify, validDeclare, scoreHand,
    newTable, join, removePlayer, deal, draw, discard, drop, declare, show, forceFinish, setArrangement, resetScores, view, groupsFor, active };
  root.Rummy = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
