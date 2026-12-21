/* You vs Magnus
   1. GAME   2. SOUND   3. BOARD   4. MAGNUS (bot)   5. REVIEW
   The chess engine and your sounds/images are further down in this file. */

const { Chess } = core();
const A = assets();
const $ = id => document.getElementById(id);
document.body.insertAdjacentHTML('afterbegin', A.sprite);

/* ---------- settings you can change ---------- */
const PLAYER_NAME = 'Janjay';
const START_ELO = 2800;
const MAX_ELO = 2800;
const BOT_DELAY = 1100;   // ms, so your brilliant sound is heard before Magnus replies

/* ---------- engine worker (keeps the page smooth while it thinks) ---------- */
const workerSrc = core.toString() + `
const lib = core();
onmessage = e => postMessage({ id: e.data.id, result: lib.analyze(e.data.fen) });`;
const worker = new Worker(URL.createObjectURL(new Blob([workerSrc], { type: 'text/javascript' })));
const waiting = new Map();
let nextId = 0;
worker.onmessage = e => { waiting.get(e.data.id)(e.data.result); waiting.delete(e.data.id); };
const analyze = fen => new Promise(res => { waiting.set(++nextId, res); worker.postMessage({ id: nextId, fen }); });

/* ---------- 1. GAME ---------- */
let premove = null, dragFrom = null, ghost = null, reviewTimer = null;
let game, you, flipped, elo, history, evals, over, busy, selected, pending, token = 0, viewPly = null;

function newGame(color, keepElo = false) {
  token++;
  premove = null; endDrag(); closePopup();
  game = new Chess();
  you = color; flipped = color === 'b';
  elo = keepElo ? elo : START_ELO; history = []; evals = [0]; over = null; busy = false; selected = null; viewPly = null;
  stopSounds();
  $('fx').innerHTML = ''; $('promo').hidden = true; $('review').hidden = true; $('reviewBtn').hidden = true;
  document.body.classList.remove('reviewing');
  $('ratingNote').textContent = 'Strongest-move mode: the bot evaluates every legal reply.';
  render(); setEval(0);
  if (game.turn() === you) { pending = analyze(game.fen()); say('Your move.'); }
  else botTurn(token);
}

const say = text => { $('status').textContent = text; };

async function playerMove(from, to, promotion, dragged = false) {
  const mine = token;
  busy = true; selected = null;
  const fenBefore = game.fen();
  const move = game.move({ from, to, promotion });
  const record = { move, fen: game.fen(), mine: true };
  history.push(record);
  render();
  if (!dragged) slide(move);

  // your sounds: capture first (if any), then brilliant just after, so they don't smear together
  if (move.captured) play('capture');
  play('brilliant', move.captured ? 0.14 : 0);
  celebrate(move.to);
  say('Brilliant!! ' + move.san);

  const before = await (pending || analyze(fenBefore));
  if (mine !== token) return;
  const played = before.moves.find(m => m.uci === uci(move));
  record.before = before.moves[0].score;
  record.after = played.score;
  record.best = before.moves[0].san;
  adapt(record.before - record.after);
  setEval(you === 'w' ? record.after : -record.after);
  evals.push(you === 'w' ? record.after : -record.after);

  if (checkEnd()) return;
  botTurn(mine);
}

/* ---------- 4. MAGNUS ---------- */
// Keep the displayed target rating fixed; the local search engine is not a
// certified 2800-rated engine, but it no longer deliberately throws games.
function adapt() {
  $('ratingNote').textContent = 'Analyzing every legal reply and choosing the strongest line.';
  renderPlayers();
}

function pickBotMove(list) {
  return list[0];
}

async function botTurn(mine) {
  busy = true;
  say('Magnus is thinking…');
  const [result] = await Promise.all([analyze(game.fen()), new Promise(r => setTimeout(r, BOT_DELAY))]);
  if (mine !== token || over) return;
  const choice = pickBotMove(result.moves);
  const move = game.move({ from: choice.uci.slice(0, 2), to: choice.uci.slice(2, 4), promotion: choice.uci[4] });
  history.push({ move, fen: game.fen(), mine: false });
  evals.push(game.turn() === 'w' ? -choice.score : choice.score);
  setEval(evals.at(-1));
  play(move.captured ? 'capture' : 'move');
  selected = null;
  render(); slide(move);
  if (checkEnd()) return;
  pending = analyze(game.fen());
  busy = false;
  say(game.inCheck() ? 'Check! Your move.' : 'Your move.');
  if (premove) setTimeout(() => runPremove(mine), 300);   // lets his move sound finish first
}

const uci = m => m.from + m.to + (m.promotion || '');

function checkEnd() {
  if (!game.isGameOver()) return false;
  if (game.isCheckmate()) endGame(game.turn() === you ? 'loss' : 'win', 'by checkmate');
  else endGame('draw', game.isStalemate() ? 'by stalemate' : game.isThreefoldRepetition() ? 'by repetition'
    : game.isInsufficientMaterial() ? 'not enough pieces' : 'by the 50-move rule');
  return true;
}

function endGame(result, how) {
  over = { result, how }; busy = true; token++;
  premove = null; selected = null; endDrag(); $('promo').hidden = true;
  if (result !== 'draw') setEval((result === 'win') === (you === 'w') ? 10000 : -10000);
  else setEval(0);
  evals[evals.length - 1] = result === 'draw' ? 0 : (result === 'win') === (you === 'w') ? 10000 : -10000;
  say((result === 'win' ? 'You beat Magnus ' : result === 'loss' ? 'Magnus wins ' : 'Draw, ') + how + '.');
  $('reviewBtn').hidden = !history.some(h => h.mine);
  render();
  const t = token;
  setTimeout(() => { if (t === token) showPopup(); }, 900);
}

/* ---------- 2. SOUND ---------- */
let audio, buffers = {}, muted = false, brilliantNode = null;

function unlockAudio() {
  if (audio) { if (audio.state === 'suspended') audio.resume(); return; }
  audio = new (window.AudioContext || window.webkitAudioContext)();
  for (const [name, url] of Object.entries(A.sounds)) {
    const bytes = Uint8Array.from(atob(url.split(',')[1]), c => c.charCodeAt(0));
    audio.decodeAudioData(bytes.buffer, buf => { buffers[name] = buf; });
  }
}
document.addEventListener('pointerdown', unlockAudio);
document.addEventListener('keydown', unlockAudio);

const VOLUME = { move: 1, capture: 1, brilliant: 0.7 };

function play(name, delay = 0) {
  if (muted || !audio || !buffers[name]) return;
  const at = audio.currentTime + delay;
  const src = audio.createBufferSource(), gain = audio.createGain();
  src.buffer = buffers[name];
  gain.gain.value = VOLUME[name];
  src.connect(gain).connect(audio.destination);
  if (name === 'brilliant') {            // fade the previous one so quick moves never stack up
    if (brilliantNode) {
      brilliantNode.gain.gain.setTargetAtTime(0, at, 0.04);
      brilliantNode.src.stop(at + 0.2);
    }
    brilliantNode = { src, gain };
  }
  src.start(at);
}
function stopSounds() { if (brilliantNode) { brilliantNode.src.stop(); brilliantNode = null; } }

/* ---------- 3. BOARD ---------- */
const piece = (color, type) => `<svg viewBox="0 0 40 40"><use href="#${color}${type}"></use></svg>`;
const FILES = 'abcdefgh';
const squareAt = (row, col) => flipped ? FILES[7 - col] + (row + 1) : FILES[col] + (8 - row);

function shownPosition() {
  if (viewPly === null) return { chess: game, last: history.at(-1) };
  return { chess: viewPly ? new Chess(history[viewPly - 1].fen) : new Chess(), last: history[viewPly - 1] };
}

function render() {
  const { chess, last } = shownPosition();
  const targets = selected ? game.moves({ square: selected, verbose: true }).map(m => m.to) : [];
  let html = '';
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const sq = squareAt(r, c), p = chess.get(sq);
    const cls = ['sq'];
    if ((r + c) % 2) cls.push('d');
    if (last && (last.move.from === sq || last.move.to === sq)) cls.push(last.mine ? 'mine' : 'last');
    if (selected === sq) cls.push('sel');
    if (p && p.type === 'k' && p.color === chess.turn() && chess.inCheck()) cls.push('check');
    if (targets.includes(sq)) cls.push('hint');
    if (premove && (premove.from === sq || premove.to === sq)) cls.push('pre');
    if (dragFrom === sq && ghost) cls.push('dragging');
    if (p) cls.push('occupied');
    html += `<div class="${cls.join(' ')}" data-sq="${sq}">${p ? piece(p.color, p.type) : ''}` +
      (c === 0 ? `<span class="coord r">${sq[1]}</span>` : '') +
      (r === 7 ? `<span class="coord f">${sq[0]}</span>` : '') + '</div>';
  }
  $('board').innerHTML = html;
  $('evalBar').classList.toggle('flipped', flipped);
  $('resignBtn').disabled = !!over;
  renderPlayers(); renderMoves();
}

function renderPlayers() {
  const plies = viewPly === null ? history.length : viewPly;
  const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9 };
  const taken = { w: [], b: [] };   // pieces each side has captured
  history.slice(0, plies).forEach(h => { if (h.move.captured) taken[h.move.color].push(h.move.captured); });
  const points = c => taken[c].reduce((s, t) => s + VALUE[t], 0);
  const card = color => {
    const me = color === you, lead = points(color) - points(color === 'w' ? 'b' : 'w');
    return `<div class="avatar">${me ? PLAYER_NAME[0] : `<img src="${A.magnus}" alt="">`}</div><div>` +
      `<div class="name">${me ? PLAYER_NAME : 'Magnus Carlsen'}<em>${me ? '' : '(' + elo + ')'}</em></div>` +
      `<div class="taken">${taken[color].sort((a, b) => VALUE[a] - VALUE[b]).map(t => piece(color === 'w' ? 'b' : 'w', t)).join('')}${lead > 0 ? '<b>+' + lead + '</b>' : ''}</div></div>`;
  };
  $('topPlayer').innerHTML = card(flipped ? 'w' : 'b');
  $('bottomPlayer').innerHTML = card(flipped ? 'b' : 'w');
}

function renderMoves() {
  const cur = (viewPly === null ? history.length : viewPly) - 1;
  const cell = i => history[i] ? `<span data-i="${i}" class="${i === cur ? 'cur' : ''}">${history[i].move.san}` +
    (history[i].mine ? `<img src="${A.brilliant}" alt="brilliant">` : '') + '</span>' : '';
  let html = '';
  for (let i = 0; i < history.length; i += 2) html += `<li>${i / 2 + 1}.${cell(i)}${cell(i + 1)}</li>`;
  $('moves').innerHTML = html;
  const box = $('moves').parentElement, active = box.querySelector('.cur');
  if (active) box.scrollTop = active.offsetTop - box.offsetTop - box.clientHeight / 2;
}

// centre of a square, as % of the board
function spot(sq) {
  let x = FILES.indexOf(sq[0]), y = 8 - Number(sq[1]);
  if (flipped) { x = 7 - x; y = 7 - y; }
  return { x: (x + 0.5) * 12.5, y: (y + 0.5) * 12.5 };
}

function celebrate(sq) {
  const { x, y } = spot(sq);
  const bx = Math.min(x + 4.8, 97), by = Math.max(y - 4.8, 3);
  $('fx').innerHTML = `<img class="badge" src="${A.brilliant}" alt="Brilliant" style="left:${bx}%;top:${by}%">`;
}

/* ---------- animation ---------- */
function slide(move) {
  const hops = [[move.from, move.to]];
  if (move.san.startsWith('O-O')) {   // the rook slides too
    const rank = move.to[1], long = move.san.startsWith('O-O-O');
    hops.push([(long ? 'a' : 'h') + rank, (long ? 'd' : 'f') + rank]);
  }
  for (const [from, to] of hops) {
    const el = document.querySelector(`[data-sq=${to}] svg`);
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) continue;
    const a = spot(from), b = spot(to), size = $('board').clientWidth / 100;
    el.parentElement.style.zIndex = 2;
    el.animate([{ transform: `translate(${(a.x - b.x) * size}px, ${(a.y - b.y) * size}px)` }, { transform: 'none' }],
      { duration: 220, easing: 'cubic-bezier(.3,.7,.3,1)' });
  }
}

function setEval(white) {
  const share = 100 / (1 + Math.exp(-white / 250));
  $('evalFill').style.height = share + '%';
  $('evalText').textContent = Math.abs(white) >= 9000 ? 'M' : Math.abs(white / 100).toFixed(1);
}

/* input: tap a piece then a square, or drag it. On Magnus's turn this sets a premove. */
let press = null;
const myTurn = () => game.turn() === you;

function endDrag() {
  ghost?.remove(); ghost = null; dragFrom = null; press = null;
  document.querySelector('.sq.dragging')?.classList.remove('dragging');
}

function attempt(from, to, dragged) {
  if (myTurn()) return !busy && tryMove(from, to, dragged);
  premove = { from, to }; selected = null;
  say('Premove set. Tap the board to cancel.');
  return true;
}

function runPremove(mine) {
  if (mine !== token || !premove || busy || !myTurn()) return;
  const { from, to } = premove;
  premove = null;
  const move = game.moves({ verbose: true }).find(m => m.from === from && m.to === to);
  if (move) playerMove(from, to, move.promotion ? 'q' : undefined);   // premoved pawns become queens
  else { say('Premove cancelled: not legal anymore.'); render(); }
}

$('board').addEventListener('pointerdown', e => {
  const el = e.target.closest('.sq');
  if (!el || over || viewPly !== null || e.button > 0 || (busy && myTurn())) return;
  e.preventDefault();
  el.releasePointerCapture?.(e.pointerId);
  const sq = el.dataset.sq, p = game.get(sq);
  if (premove) { premove = null; say('Premove cancelled.'); }
  const own = p && p.color === you;
  if (selected && selected !== sq && !own) {
    if (attempt(selected, sq)) { if (premove) render(); return; }   // a real move already redrew
    selected = null;
  } else if (own) {
    press = { x: e.clientX, y: e.clientY, was: selected === sq };
    selected = sq; dragFrom = sq;
  } else selected = null;
  render();
});

document.addEventListener('pointermove', e => {
  if (!dragFrom) return;
  if (!ghost) {
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < 5) return;
    const p = game.get(dragFrom);
    if (!p) return endDrag();
    ghost = document.createElement('div');
    ghost.className = 'ghost';
    ghost.innerHTML = piece(p.color, p.type);
    ghost.style.width = ghost.style.height = $('board').clientWidth / 8 + 'px';
    document.body.append(ghost);
    document.querySelector(`[data-sq=${dragFrom}]`).classList.add('dragging');
  }
  // tilt a little in the direction of travel
  ghost.style.left = e.clientX + 'px'; ghost.style.top = e.clientY + 'px';
  ghost.style.rotate = Math.max(-14, Math.min(14, e.movementX * 1.2)) + 'deg';
});

document.addEventListener('pointerup', e => {
  const from = dragFrom, dragged = !!ghost, was = press?.was;
  endDrag();
  if (!from || over) return;
  const to = document.elementFromPoint(e.clientX, e.clientY)?.closest('.sq')?.dataset.sq;
  if (dragged && to && to !== from) { if (!attempt(from, to, true)) selected = null; }
  else if (!dragged && was) selected = null;
  if (!game.history().length || viewPly === null) render();
});
document.addEventListener('pointercancel', () => { endDrag(); render(); });

function tryMove(from, to, dragged) {
  const options = game.moves({ square: from, verbose: true }).filter(m => m.to === to);
  if (!options.length) return false;
  if (!options[0].promotion) { playerMove(from, to, undefined, dragged); return true; }
  busy = true;
  $('promo').innerHTML = ['q', 'r', 'b', 'n'].map(t => `<button type="button" data-p="${t}" aria-label="Promote to ${t}">${piece(you, t)}</button>`).join('');
  $('promo').hidden = false;
  $('promo').onclick = e => {
    const b = e.target.closest('button');
    $('promo').hidden = true; busy = false;
    if (b) playerMove(from, to, b.dataset.p); else { selected = null; render(); }
  };
  return true;
}

/* ---------- 5. REVIEW ---------- */
const winChance = cp => 100 / (1 + Math.exp(-0.00368208 * cp));
const won = () => over?.result === 'win';

// If you win, the review is all brilliant. Otherwise the numbers come from the computer.
function summary() {
  const drops = history.filter(h => h.mine && h.best).map(h => Math.max(0, winChance(h.before) - winChance(h.after)));
  if (won() || !drops.length) return { accuracy: 100, rating: 2800, mistakes: 0, blunders: 0 };
  const acc = drops.map(d => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * d) - 3.1669)));
  const accuracy = acc.reduce((a, b) => a + b, 0) / acc.length;
  return { accuracy, rating: Math.round(100 + Math.pow(accuracy / 100, 4) * 2700),
    mistakes: drops.filter(d => d >= 10 && d < 25).length, blunders: drops.filter(d => d >= 25).length };
}

/* ---------- game over popup ---------- */
function closePopup() { clearTimeout(reviewTimer); $('popup').hidden = true; }

function showPopup() {
  const winner = over.result === 'win' ? PLAYER_NAME : 'Magnus';
  $('popTitle').textContent = over.result === 'draw' ? 'Draw' : winner + ' Won';
  $('popHow').textContent = over.how.replace(/(^|[ -])[a-z]/g, c => c.toUpperCase());
  $('popFace').src = A.magnus;
  $('popBubble').textContent = 'One moment while your Game Review loads...';
  const box = (icon, value, label) => `<div>${icon}<b>${value}</b><small>${label}</small></div>`;
  const brilliant = `<img src="${A.brilliant}" alt="">`;
  const fill = (a, b, c) => { $('popBoxes').innerHTML = box(brilliant, a, 'Brilliant') +
    box('<i class="orange">?</i>', b, 'Mistake') + box('<i class="red">??</i>', c, 'Blunder'); };
  fill('', '', '');
  $('popReview').hidden = !history.some(h => h.mine);
  $('popup').hidden = false;
  reviewTimer = setTimeout(() => {
    const s = summary(), n = history.filter(h => h.mine).length;
    fill(n, s.mistakes, s.blunders);
    $('popBubble').textContent = !n ? 'No moves to review.' : won() ? 'Your Game Review is ready. All brilliant!' : 'Your Game Review is ready.';
  }, 1200);
}

$('popClose').onclick = closePopup;
$('popReview').onclick = openReview;
$('popNew').onclick = () => newGame(you);                             // fresh Magnus at the starting rating
$('popRematch').onclick = () => newGame(you === 'w' ? 'b' : 'w', true); // swap colours, same Magnus

function openReview() {
  closePopup();
  const { accuracy, rating } = summary();
  const count = history.filter(h => h.mine).length;
  $('stats').innerHTML =
    `<div><b style="color:#1baca6">${count}</b><small>Brilliant moves !!</small></div>` +
    `<div><b>${accuracy.toFixed(1)}%</b><small>Accuracy</small></div>` +
    `<div><b>${rating}</b><small>Your game rating (estimate)</small></div>` +
    `<div><b>${elo}</b><small>Magnus's final rating</small></div>`;
  $('review').hidden = false;
  document.body.classList.add('reviewing');
  $('fx').innerHTML = '';
  goTo(0, false);
}

function drawGraph() {
  const n = Math.max(evals.length - 1, 1);
  const xy = i => [i / n * 300, 80 - 80 / (1 + Math.exp(-evals[i] / 250))];
  const line = evals.map((_, i) => xy(i).join(',')).join(' ');
  const dots = history.map((h, i) => h.mine && i + 1 < evals.length ? `<circle cx="${xy(i + 1)[0]}" cy="${xy(i + 1)[1]}" r="2.5" fill="#1baca6"/>` : '').join('');
  $('graph').innerHTML = `<polygon points="0,80 ${line} 300,80" fill="#f1f1ee"/>${dots}` +
    `<line x1="${viewPly / n * 300}" x2="${viewPly / n * 300}" y1="0" y2="80" stroke="#f6d650" stroke-width="2"/>`;
}

function goTo(ply, withSound = true) {
  viewPly = Math.max(0, Math.min(history.length, ply));
  render(); drawGraph();
  const h = history[viewPly - 1];
  $('fx').innerHTML = '';
  setEval(evals[Math.min(viewPly, evals.length - 1)]);
  if (!h) { $('reviewNote').textContent = 'Step through the game, or jump between your brilliant moves.'; return; }
  if (h.mine) {
    celebrate(h.move.to, false);
    $('reviewNote').textContent = `!! ${h.move.san} is brilliant.` +
      (won() ? '' : h.best && h.best !== h.move.san ? ` (The computer quietly preferred ${h.best}.)` : ' The computer agrees.');
  } else $('reviewNote').textContent = `Magnus played ${h.move.san}.`;
  if (!withSound) return;
  if (h.mine) { if (h.move.captured) play('capture'); play('brilliant', h.move.captured ? 0.14 : 0); }
  else play(h.move.captured ? 'capture' : 'move');
}

document.querySelector('.nav').addEventListener('click', e => {
  const go = e.target.closest('button')?.dataset.go;
  if (!go) return;
  if (go === 'start') goTo(0);
  if (go === 'prev') goTo(viewPly - 1);
  if (go === 'next') goTo(viewPly + 1);
  if (go === 'end') goTo(history.length);
  if (go === 'brilliant') {
    let i = history.findIndex((h, k) => h.mine && k >= viewPly);
    if (i < 0) i = history.findIndex(h => h.mine);
    goTo(i + 1);
  }
});
$('moves').addEventListener('click', e => {
  const s = e.target.closest('span[data-i]');
  if (s && viewPly !== null) goTo(Number(s.dataset.i) + 1);
});
$('reviewBtn').onclick = openReview;
$('newWhite').onclick = () => newGame('w');
$('newBlack').onclick = () => newGame('b');
$('resignBtn').onclick = () => {
  if (over || !confirm('Resign this game?')) return;
  $('promo').hidden = true; selected = null;
  endGame('loss', 'by resignation');
};
$('flipBtn').onclick = () => { flipped = !flipped; $('fx').innerHTML = ''; render(); };
$('muteBtn').onclick = () => { muted = !muted; if (muted) stopSounds(); $('muteBtn').textContent = 'Sound: ' + (muted ? 'off' : 'on'); };

newGame('w');

/* ---------- CHESS ENGINE (chess.js + a small search) ---------- */
function core() {
/*
Copyright (c) 2025, Jeff Hlywa (jhlywa@gmail.com)
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice,
   this list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE
LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR
CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF
SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE
POSSIBILITY OF SUCH DAMAGE.
*/
// @generated by Peggy 4.2.0.
//
// https://peggyjs.org/



  function rootNode(comment) {
  	return comment !== null ? { comment, variations: [] } : { variations: []}
  }

  function node(move, suffix, nag, comment, variations) {
  	const node = { move, variations };

    if (suffix) {
    	node.suffix = suffix;
    }

    if (nag) {
    	node.nag = nag;
    }

    if (comment !== null) {
    	node.comment = comment;
    }

    return node
  }

  function lineToTree(...nodes) {
  	const [root, ...rest] = nodes;

    let parent = root;

    for (const child of rest) {
    	if (child !== null) {
        	parent.variations = [child, ...child.variations];
            child.variations = [];
            parent = child;
        }
    }

  	return root
  }

  function pgn(headers, game) {
  	if (game.marker && game.marker.comment) {
    	let node = game.root;
        while (true) {
        	const next = node.variations[0];
            if (!next) {
            	node.comment = game.marker.comment;
            	break
            }
            node = next;
        }
    }

  	return {
    	headers,
        root: game.root,
        result: (game.marker && game.marker.result) ?? undefined
    }
  }

function peg$subclass(child, parent) {
  function C() { this.constructor = child; }
  C.prototype = parent.prototype;
  child.prototype = new C();
}

function peg$SyntaxError(message, expected, found, location) {
  var self = Error.call(this, message);
  // istanbul ignore next Check is a necessary evil to support older environments
  if (Object.setPrototypeOf) {
    Object.setPrototypeOf(self, peg$SyntaxError.prototype);
  }
  self.expected = expected;
  self.found = found;
  self.location = location;
  self.name = "SyntaxError";
  return self;
}

peg$subclass(peg$SyntaxError, Error);

function peg$padEnd(str, targetLength, padString) {
  padString = padString || " ";
  if (str.length > targetLength) { return str; }
  targetLength -= str.length;
  padString += padString.repeat(targetLength);
  return str + padString.slice(0, targetLength);
}

peg$SyntaxError.prototype.format = function(sources) {
  var str = "Error: " + this.message;
  if (this.location) {
    var src = null;
    var k;
    for (k = 0; k < sources.length; k++) {
      if (sources[k].source === this.location.source) {
        src = sources[k].text.split(/\r\n|\n|\r/g);
        break;
      }
    }
    var s = this.location.start;
    var offset_s = (this.location.source && (typeof this.location.source.offset === "function"))
      ? this.location.source.offset(s)
      : s;
    var loc = this.location.source + ":" + offset_s.line + ":" + offset_s.column;
    if (src) {
      var e = this.location.end;
      var filler = peg$padEnd("", offset_s.line.toString().length, ' ');
      var line = src[s.line - 1];
      var last = s.line === e.line ? e.column : line.length + 1;
      var hatLen = (last - s.column) || 1;
      str += "\n --> " + loc + "\n"
          + filler + " |\n"
          + offset_s.line + " | " + line + "\n"
          + filler + " | " + peg$padEnd("", s.column - 1, ' ')
          + peg$padEnd("", hatLen, "^");
    } else {
      str += "\n at " + loc;
    }
  }
  return str;
};

peg$SyntaxError.buildMessage = function(expected, found) {
  var DESCRIBE_EXPECTATION_FNS = {
    literal: function(expectation) {
      return "\"" + literalEscape(expectation.text) + "\"";
    },

    class: function(expectation) {
      var escapedParts = expectation.parts.map(function(part) {
        return Array.isArray(part)
          ? classEscape(part[0]) + "-" + classEscape(part[1])
          : classEscape(part);
      });

      return "[" + (expectation.inverted ? "^" : "") + escapedParts.join("") + "]";
    },

    any: function() {
      return "any character";
    },

    end: function() {
      return "end of input";
    },

    other: function(expectation) {
      return expectation.description;
    }
  };

  function hex(ch) {
    return ch.charCodeAt(0).toString(16).toUpperCase();
  }

  function literalEscape(s) {
    return s
      .replace(/\\/g, "\\\\")
      .replace(/"/g,  "\\\"")
      .replace(/\0/g, "\\0")
      .replace(/\t/g, "\\t")
      .replace(/\n/g, "\\n")
      .replace(/\r/g, "\\r")
      .replace(/[\x00-\x0F]/g,          function(ch) { return "\\x0" + hex(ch); })
      .replace(/[\x10-\x1F\x7F-\x9F]/g, function(ch) { return "\\x"  + hex(ch); });
  }

  function classEscape(s) {
    return s
      .replace(/\\/g, "\\\\")
      .replace(/\]/g, "\\]")
      .replace(/\^/g, "\\^")
      .replace(/-/g,  "\\-")
      .replace(/\0/g, "\\0")
      .replace(/\t/g, "\\t")
      .replace(/\n/g, "\\n")
      .replace(/\r/g, "\\r")
      .replace(/[\x00-\x0F]/g,          function(ch) { return "\\x0" + hex(ch); })
      .replace(/[\x10-\x1F\x7F-\x9F]/g, function(ch) { return "\\x"  + hex(ch); });
  }

  function describeExpectation(expectation) {
    return DESCRIBE_EXPECTATION_FNS[expectation.type](expectation);
  }

  function describeExpected(expected) {
    var descriptions = expected.map(describeExpectation);
    var i, j;

    descriptions.sort();

    if (descriptions.length > 0) {
      for (i = 1, j = 1; i < descriptions.length; i++) {
        if (descriptions[i - 1] !== descriptions[i]) {
          descriptions[j] = descriptions[i];
          j++;
        }
      }
      descriptions.length = j;
    }

    switch (descriptions.length) {
      case 1:
        return descriptions[0];

      case 2:
        return descriptions[0] + " or " + descriptions[1];

      default:
        return descriptions.slice(0, -1).join(", ")
          + ", or "
          + descriptions[descriptions.length - 1];
    }
  }

  function describeFound(found) {
    return found ? "\"" + literalEscape(found) + "\"" : "end of input";
  }

  return "Expected " + describeExpected(expected) + " but " + describeFound(found) + " found.";
};

function peg$parse(input, options) {
  options = options !== undefined ? options : {};

  var peg$FAILED = {};
  var peg$source = options.grammarSource;

  var peg$startRuleFunctions = { pgn: peg$parsepgn };
  var peg$startRuleFunction = peg$parsepgn;

  var peg$c0 = "[";
  var peg$c1 = "\"";
  var peg$c2 = "]";
  var peg$c3 = ".";
  var peg$c4 = "O-O-O";
  var peg$c5 = "O-O";
  var peg$c6 = "0-0-0";
  var peg$c7 = "0-0";
  var peg$c8 = "$";
  var peg$c9 = "{";
  var peg$c10 = "}";
  var peg$c11 = ";";
  var peg$c12 = "(";
  var peg$c13 = ")";
  var peg$c14 = "1-0";
  var peg$c15 = "0-1";
  var peg$c16 = "1/2-1/2";
  var peg$c17 = "*";

  var peg$r0 = /^[a-zA-Z]/;
  var peg$r1 = /^[^"]/;
  var peg$r2 = /^[0-9]/;
  var peg$r3 = /^[.]/;
  var peg$r4 = /^[a-zA-Z1-8\-=]/;
  var peg$r5 = /^[+#]/;
  var peg$r6 = /^[!?]/;
  var peg$r7 = /^[^}]/;
  var peg$r8 = /^[^\r\n]/;
  var peg$r9 = /^[ \t\r\n]/;

  var peg$e0 = peg$otherExpectation("tag pair");
  var peg$e1 = peg$literalExpectation("[", false);
  var peg$e2 = peg$literalExpectation("\"", false);
  var peg$e3 = peg$literalExpectation("]", false);
  var peg$e4 = peg$otherExpectation("tag name");
  var peg$e5 = peg$classExpectation([["a", "z"], ["A", "Z"]], false, false);
  var peg$e6 = peg$otherExpectation("tag value");
  var peg$e7 = peg$classExpectation(["\""], true, false);
  var peg$e8 = peg$otherExpectation("move number");
  var peg$e9 = peg$classExpectation([["0", "9"]], false, false);
  var peg$e10 = peg$literalExpectation(".", false);
  var peg$e11 = peg$classExpectation(["."], false, false);
  var peg$e12 = peg$otherExpectation("standard algebraic notation");
  var peg$e13 = peg$literalExpectation("O-O-O", false);
  var peg$e14 = peg$literalExpectation("O-O", false);
  var peg$e15 = peg$literalExpectation("0-0-0", false);
  var peg$e16 = peg$literalExpectation("0-0", false);
  var peg$e17 = peg$classExpectation([["a", "z"], ["A", "Z"], ["1", "8"], "-", "="], false, false);
  var peg$e18 = peg$classExpectation(["+", "#"], false, false);
  var peg$e19 = peg$otherExpectation("suffix annotation");
  var peg$e20 = peg$classExpectation(["!", "?"], false, false);
  var peg$e21 = peg$otherExpectation("NAG");
  var peg$e22 = peg$literalExpectation("$", false);
  var peg$e23 = peg$otherExpectation("brace comment");
  var peg$e24 = peg$literalExpectation("{", false);
  var peg$e25 = peg$classExpectation(["}"], true, false);
  var peg$e26 = peg$literalExpectation("}", false);
  var peg$e27 = peg$otherExpectation("rest of line comment");
  var peg$e28 = peg$literalExpectation(";", false);
  var peg$e29 = peg$classExpectation(["\r", "\n"], true, false);
  var peg$e30 = peg$otherExpectation("variation");
  var peg$e31 = peg$literalExpectation("(", false);
  var peg$e32 = peg$literalExpectation(")", false);
  var peg$e33 = peg$otherExpectation("game termination marker");
  var peg$e34 = peg$literalExpectation("1-0", false);
  var peg$e35 = peg$literalExpectation("0-1", false);
  var peg$e36 = peg$literalExpectation("1/2-1/2", false);
  var peg$e37 = peg$literalExpectation("*", false);
  var peg$e38 = peg$otherExpectation("whitespace");
  var peg$e39 = peg$classExpectation([" ", "\t", "\r", "\n"], false, false);

  var peg$f0 = function(headers, game) { return pgn(headers, game) };
  var peg$f1 = function(tagPairs) { return Object.fromEntries(tagPairs) };
  var peg$f2 = function(tagName, tagValue) { return [tagName, tagValue] };
  var peg$f3 = function(root, marker) { return { root, marker} };
  var peg$f4 = function(comment, moves) { return lineToTree(rootNode(comment), ...moves.flat()) };
  var peg$f5 = function(san, suffix, nag, comment, variations) { return node(san, suffix, nag, comment, variations) };
  var peg$f6 = function(nag) { return nag };
  var peg$f7 = function(comment) { return comment.replace(/[\r\n]+/g, " ") };
  var peg$f8 = function(comment) { return comment.trim() };
  var peg$f9 = function(line) { return line };
  var peg$f10 = function(result, comment) { return { result, comment } };
  var peg$currPos = options.peg$currPos | 0;
  var peg$posDetailsCache = [{ line: 1, column: 1 }];
  var peg$maxFailPos = peg$currPos;
  var peg$maxFailExpected = options.peg$maxFailExpected || [];
  var peg$silentFails = options.peg$silentFails | 0;

  var peg$result;

  if (options.startRule) {
    if (!(options.startRule in peg$startRuleFunctions)) {
      throw new Error("Can't start parsing from rule \"" + options.startRule + "\".");
    }

    peg$startRuleFunction = peg$startRuleFunctions[options.startRule];
  }

  function peg$literalExpectation(text, ignoreCase) {
    return { type: "literal", text: text, ignoreCase: ignoreCase };
  }

  function peg$classExpectation(parts, inverted, ignoreCase) {
    return { type: "class", parts: parts, inverted: inverted, ignoreCase: ignoreCase };
  }

  function peg$endExpectation() {
    return { type: "end" };
  }

  function peg$otherExpectation(description) {
    return { type: "other", description: description };
  }

  function peg$computePosDetails(pos) {
    var details = peg$posDetailsCache[pos];
    var p;

    if (details) {
      return details;
    } else {
      if (pos >= peg$posDetailsCache.length) {
        p = peg$posDetailsCache.length - 1;
      } else {
        p = pos;
        while (!peg$posDetailsCache[--p]) {}
      }

      details = peg$posDetailsCache[p];
      details = {
        line: details.line,
        column: details.column
      };

      while (p < pos) {
        if (input.charCodeAt(p) === 10) {
          details.line++;
          details.column = 1;
        } else {
          details.column++;
        }

        p++;
      }

      peg$posDetailsCache[pos] = details;

      return details;
    }
  }

  function peg$computeLocation(startPos, endPos, offset) {
    var startPosDetails = peg$computePosDetails(startPos);
    var endPosDetails = peg$computePosDetails(endPos);

    var res = {
      source: peg$source,
      start: {
        offset: startPos,
        line: startPosDetails.line,
        column: startPosDetails.column
      },
      end: {
        offset: endPos,
        line: endPosDetails.line,
        column: endPosDetails.column
      }
    };
    return res;
  }

  function peg$fail(expected) {
    if (peg$currPos < peg$maxFailPos) { return; }

    if (peg$currPos > peg$maxFailPos) {
      peg$maxFailPos = peg$currPos;
      peg$maxFailExpected = [];
    }

    peg$maxFailExpected.push(expected);
  }

  function peg$buildStructuredError(expected, found, location) {
    return new peg$SyntaxError(
      peg$SyntaxError.buildMessage(expected, found),
      expected,
      found,
      location
    );
  }

  function peg$parsepgn() {
    var s0, s1, s2;

    s0 = peg$currPos;
    s1 = peg$parsetagPairSection();
    s2 = peg$parsemoveTextSection();
    s0 = peg$f0(s1, s2);

    return s0;
  }

  function peg$parsetagPairSection() {
    var s0, s1, s2;

    s0 = peg$currPos;
    s1 = [];
    s2 = peg$parsetagPair();
    while (s2 !== peg$FAILED) {
      s1.push(s2);
      s2 = peg$parsetagPair();
    }
    s2 = peg$parse_();
    s0 = peg$f1(s1);

    return s0;
  }

  function peg$parsetagPair() {
    var s0, s2, s4, s6, s7, s8, s10;

    peg$silentFails++;
    s0 = peg$currPos;
    peg$parse_();
    if (input.charCodeAt(peg$currPos) === 91) {
      s2 = peg$c0;
      peg$currPos++;
    } else {
      s2 = peg$FAILED;
      if (peg$silentFails === 0) { peg$fail(peg$e1); }
    }
    if (s2 !== peg$FAILED) {
      peg$parse_();
      s4 = peg$parsetagName();
      if (s4 !== peg$FAILED) {
        peg$parse_();
        if (input.charCodeAt(peg$currPos) === 34) {
          s6 = peg$c1;
          peg$currPos++;
        } else {
          s6 = peg$FAILED;
          if (peg$silentFails === 0) { peg$fail(peg$e2); }
        }
        if (s6 !== peg$FAILED) {
          s7 = peg$parsetagValue();
          if (input.charCodeAt(peg$currPos) === 34) {
            s8 = peg$c1;
            peg$currPos++;
          } else {
            s8 = peg$FAILED;
            if (peg$silentFails === 0) { peg$fail(peg$e2); }
          }
          if (s8 !== peg$FAILED) {
            peg$parse_();
            if (input.charCodeAt(peg$currPos) === 93) {
              s10 = peg$c2;
              peg$currPos++;
            } else {
              s10 = peg$FAILED;
              if (peg$silentFails === 0) { peg$fail(peg$e3); }
            }
            if (s10 !== peg$FAILED) {
              s0 = peg$f2(s4, s7);
            } else {
              peg$currPos = s0;
              s0 = peg$FAILED;
            }
          } else {
            peg$currPos = s0;
            s0 = peg$FAILED;
          }
        } else {
          peg$currPos = s0;
          s0 = peg$FAILED;
        }
      } else {
        peg$currPos = s0;
        s0 = peg$FAILED;
      }
    } else {
      peg$currPos = s0;
      s0 = peg$FAILED;
    }
    peg$silentFails--;
    if (s0 === peg$FAILED) {
      if (peg$silentFails === 0) { peg$fail(peg$e0); }
    }

    return s0;
  }

  function peg$parsetagName() {
    var s0, s1, s2;

    peg$silentFails++;
    s0 = peg$currPos;
    s1 = [];
    s2 = input.charAt(peg$currPos);
    if (peg$r0.test(s2)) {
      peg$currPos++;
    } else {
      s2 = peg$FAILED;
      if (peg$silentFails === 0) { peg$fail(peg$e5); }
    }
    if (s2 !== peg$FAILED) {
      while (s2 !== peg$FAILED) {
        s1.push(s2);
        s2 = input.charAt(peg$currPos);
        if (peg$r0.test(s2)) {
          peg$currPos++;
        } else {
          s2 = peg$FAILED;
          if (peg$silentFails === 0) { peg$fail(peg$e5); }
        }
      }
    } else {
      s1 = peg$FAILED;
    }
    if (s1 !== peg$FAILED) {
      s0 = input.substring(s0, peg$currPos);
    } else {
      s0 = s1;
    }
    peg$silentFails--;
    if (s0 === peg$FAILED) {
      s1 = peg$FAILED;
      if (peg$silentFails === 0) { peg$fail(peg$e4); }
    }

    return s0;
  }

  function peg$parsetagValue() {
    var s0, s1, s2;

    peg$silentFails++;
    s0 = peg$currPos;
    s1 = [];
    s2 = input.charAt(peg$currPos);
    if (peg$r1.test(s2)) {
      peg$currPos++;
    } else {
      s2 = peg$FAILED;
      if (peg$silentFails === 0) { peg$fail(peg$e7); }
    }
    while (s2 !== peg$FAILED) {
      s1.push(s2);
      s2 = input.charAt(peg$currPos);
      if (peg$r1.test(s2)) {
        peg$currPos++;
      } else {
        s2 = peg$FAILED;
        if (peg$silentFails === 0) { peg$fail(peg$e7); }
      }
    }
    s0 = input.substring(s0, peg$currPos);
    peg$silentFails--;
    s1 = peg$FAILED;
    if (peg$silentFails === 0) { peg$fail(peg$e6); }

    return s0;
  }

  function peg$parsemoveTextSection() {
    var s0, s1, s3;

    s0 = peg$currPos;
    s1 = peg$parseline();
    peg$parse_();
    s3 = peg$parsegameTerminationMarker();
    if (s3 === peg$FAILED) {
      s3 = null;
    }
    peg$parse_();
    s0 = peg$f3(s1, s3);

    return s0;
  }

  function peg$parseline() {
    var s0, s1, s2, s3;

    s0 = peg$currPos;
    s1 = peg$parsecomment();
    if (s1 === peg$FAILED) {
      s1 = null;
    }
    s2 = [];
    s3 = peg$parsemove();
    while (s3 !== peg$FAILED) {
      s2.push(s3);
      s3 = peg$parsemove();
    }
    s0 = peg$f4(s1, s2);

    return s0;
  }

  function peg$parsemove() {
    var s0, s4, s5, s6, s7, s8, s9, s10;

    s0 = peg$currPos;
    peg$parse_();
    peg$parsemoveNumber();
    peg$parse_();
    s4 = peg$parsesan();
    if (s4 !== peg$FAILED) {
      s5 = peg$parsesuffixAnnotation();
      if (s5 === peg$FAILED) {
        s5 = null;
      }
      s6 = [];
      s7 = peg$parsenag();
      while (s7 !== peg$FAILED) {
        s6.push(s7);
        s7 = peg$parsenag();
      }
      s7 = peg$parse_();
      s8 = peg$parsecomment();
      if (s8 === peg$FAILED) {
        s8 = null;
      }
      s9 = [];
      s10 = peg$parsevariation();
      while (s10 !== peg$FAILED) {
        s9.push(s10);
        s10 = peg$parsevariation();
      }
      s0 = peg$f5(s4, s5, s6, s8, s9);
    } else {
      peg$currPos = s0;
      s0 = peg$FAILED;
    }

    return s0;
  }

  function peg$parsemoveNumber() {
    var s0, s1, s2, s3, s4, s5;

    peg$silentFails++;
    s0 = peg$currPos;
    s1 = [];
    s2 = input.charAt(peg$currPos);
    if (peg$r2.test(s2)) {
      peg$currPos++;
    } else {
      s2 = peg$FAILED;
      if (peg$silentFails === 0) { peg$fail(peg$e9); }
    }
    while (s2 !== peg$FAILED) {
      s1.push(s2);
      s2 = input.charAt(peg$currPos);
      if (peg$r2.test(s2)) {
        peg$currPos++;
      } else {
        s2 = peg$FAILED;
        if (peg$silentFails === 0) { peg$fail(peg$e9); }
      }
    }
    if (input.charCodeAt(peg$currPos) === 46) {
      s2 = peg$c3;
      peg$currPos++;
    } else {
      s2 = peg$FAILED;
      if (peg$silentFails === 0) { peg$fail(peg$e10); }
    }
    if (s2 !== peg$FAILED) {
      s3 = peg$parse_();
      s4 = [];
      s5 = input.charAt(peg$currPos);
      if (peg$r3.test(s5)) {
        peg$currPos++;
      } else {
        s5 = peg$FAILED;
        if (peg$silentFails === 0) { peg$fail(peg$e11); }
      }
      while (s5 !== peg$FAILED) {
        s4.push(s5);
        s5 = input.charAt(peg$currPos);
        if (peg$r3.test(s5)) {
          peg$currPos++;
        } else {
          s5 = peg$FAILED;
          if (peg$silentFails === 0) { peg$fail(peg$e11); }
        }
      }
      s1 = [s1, s2, s3, s4];
      s0 = s1;
    } else {
      peg$currPos = s0;
      s0 = peg$FAILED;
    }
    peg$silentFails--;
    if (s0 === peg$FAILED) {
      s1 = peg$FAILED;
      if (peg$silentFails === 0) { peg$fail(peg$e8); }
    }

    return s0;
  }

  function peg$parsesan() {
    var s0, s1, s2, s3, s4, s5;

    peg$silentFails++;
    s0 = peg$currPos;
    s1 = peg$currPos;
    if (input.substr(peg$currPos, 5) === peg$c4) {
      s2 = peg$c4;
      peg$currPos += 5;
    } else {
      s2 = peg$FAILED;
      if (peg$silentFails === 0) { peg$fail(peg$e13); }
    }
    if (s2 === peg$FAILED) {
      if (input.substr(peg$currPos, 3) === peg$c5) {
        s2 = peg$c5;
        peg$currPos += 3;
      } else {
        s2 = peg$FAILED;
        if (peg$silentFails === 0) { peg$fail(peg$e14); }
      }
      if (s2 === peg$FAILED) {
        if (input.substr(peg$currPos, 5) === peg$c6) {
          s2 = peg$c6;
          peg$currPos += 5;
        } else {
          s2 = peg$FAILED;
          if (peg$silentFails === 0) { peg$fail(peg$e15); }
        }
        if (s2 === peg$FAILED) {
          if (input.substr(peg$currPos, 3) === peg$c7) {
            s2 = peg$c7;
            peg$currPos += 3;
          } else {
            s2 = peg$FAILED;
            if (peg$silentFails === 0) { peg$fail(peg$e16); }
          }
          if (s2 === peg$FAILED) {
            s2 = peg$currPos;
            s3 = input.charAt(peg$currPos);
            if (peg$r0.test(s3)) {
              peg$currPos++;
            } else {
              s3 = peg$FAILED;
              if (peg$silentFails === 0) { peg$fail(peg$e5); }
            }
            if (s3 !== peg$FAILED) {
              s4 = [];
              s5 = input.charAt(peg$currPos);
              if (peg$r4.test(s5)) {
                peg$currPos++;
              } else {
                s5 = peg$FAILED;
                if (peg$silentFails === 0) { peg$fail(peg$e17); }
              }
              if (s5 !== peg$FAILED) {
                while (s5 !== peg$FAILED) {
                  s4.push(s5);
                  s5 = input.charAt(peg$currPos);
                  if (peg$r4.test(s5)) {
                    peg$currPos++;
                  } else {
                    s5 = peg$FAILED;
                    if (peg$silentFails === 0) { peg$fail(peg$e17); }
                  }
                }
              } else {
                s4 = peg$FAILED;
              }
              if (s4 !== peg$FAILED) {
                s3 = [s3, s4];
                s2 = s3;
              } else {
                peg$currPos = s2;
                s2 = peg$FAILED;
              }
            } else {
              peg$currPos = s2;
              s2 = peg$FAILED;
            }
          }
        }
      }
    }
    if (s2 !== peg$FAILED) {
      s3 = input.charAt(peg$currPos);
      if (peg$r5.test(s3)) {
        peg$currPos++;
      } else {
        s3 = peg$FAILED;
        if (peg$silentFails === 0) { peg$fail(peg$e18); }
      }
      if (s3 === peg$FAILED) {
        s3 = null;
      }
      s2 = [s2, s3];
      s1 = s2;
    } else {
      peg$currPos = s1;
      s1 = peg$FAILED;
    }
    if (s1 !== peg$FAILED) {
      s0 = input.substring(s0, peg$currPos);
    } else {
      s0 = s1;
    }
    peg$silentFails--;
    if (s0 === peg$FAILED) {
      s1 = peg$FAILED;
      if (peg$silentFails === 0) { peg$fail(peg$e12); }
    }

    return s0;
  }

  function peg$parsesuffixAnnotation() {
    var s0, s1, s2;

    peg$silentFails++;
    s0 = peg$currPos;
    s1 = [];
    s2 = input.charAt(peg$currPos);
    if (peg$r6.test(s2)) {
      peg$currPos++;
    } else {
      s2 = peg$FAILED;
      if (peg$silentFails === 0) { peg$fail(peg$e20); }
    }
    while (s2 !== peg$FAILED) {
      s1.push(s2);
      if (s1.length >= 2) {
        s2 = peg$FAILED;
      } else {
        s2 = input.charAt(peg$currPos);
        if (peg$r6.test(s2)) {
          peg$currPos++;
        } else {
          s2 = peg$FAILED;
          if (peg$silentFails === 0) { peg$fail(peg$e20); }
        }
      }
    }
    if (s1.length < 1) {
      peg$currPos = s0;
      s0 = peg$FAILED;
    } else {
      s0 = s1;
    }
    peg$silentFails--;
    if (s0 === peg$FAILED) {
      s1 = peg$FAILED;
      if (peg$silentFails === 0) { peg$fail(peg$e19); }
    }

    return s0;
  }

  function peg$parsenag() {
    var s0, s2, s3, s4, s5;

    peg$silentFails++;
    s0 = peg$currPos;
    peg$parse_();
    if (input.charCodeAt(peg$currPos) === 36) {
      s2 = peg$c8;
      peg$currPos++;
    } else {
      s2 = peg$FAILED;
      if (peg$silentFails === 0) { peg$fail(peg$e22); }
    }
    if (s2 !== peg$FAILED) {
      s3 = peg$currPos;
      s4 = [];
      s5 = input.charAt(peg$currPos);
      if (peg$r2.test(s5)) {
        peg$currPos++;
      } else {
        s5 = peg$FAILED;
        if (peg$silentFails === 0) { peg$fail(peg$e9); }
      }
      if (s5 !== peg$FAILED) {
        while (s5 !== peg$FAILED) {
          s4.push(s5);
          s5 = input.charAt(peg$currPos);
          if (peg$r2.test(s5)) {
            peg$currPos++;
          } else {
            s5 = peg$FAILED;
            if (peg$silentFails === 0) { peg$fail(peg$e9); }
          }
        }
      } else {
        s4 = peg$FAILED;
      }
      if (s4 !== peg$FAILED) {
        s3 = input.substring(s3, peg$currPos);
      } else {
        s3 = s4;
      }
      if (s3 !== peg$FAILED) {
        s0 = peg$f6(s3);
      } else {
        peg$currPos = s0;
        s0 = peg$FAILED;
      }
    } else {
      peg$currPos = s0;
      s0 = peg$FAILED;
    }
    peg$silentFails--;
    if (s0 === peg$FAILED) {
      if (peg$silentFails === 0) { peg$fail(peg$e21); }
    }

    return s0;
  }

  function peg$parsecomment() {
    var s0;

    s0 = peg$parsebraceComment();
    if (s0 === peg$FAILED) {
      s0 = peg$parserestOfLineComment();
    }

    return s0;
  }

  function peg$parsebraceComment() {
    var s0, s1, s2, s3, s4;

    peg$silentFails++;
    s0 = peg$currPos;
    if (input.charCodeAt(peg$currPos) === 123) {
      s1 = peg$c9;
      peg$currPos++;
    } else {
      s1 = peg$FAILED;
      if (peg$silentFails === 0) { peg$fail(peg$e24); }
    }
    if (s1 !== peg$FAILED) {
      s2 = peg$currPos;
      s3 = [];
      s4 = input.charAt(peg$currPos);
      if (peg$r7.test(s4)) {
        peg$currPos++;
      } else {
        s4 = peg$FAILED;
        if (peg$silentFails === 0) { peg$fail(peg$e25); }
      }
      while (s4 !== peg$FAILED) {
        s3.push(s4);
        s4 = input.charAt(peg$currPos);
        if (peg$r7.test(s4)) {
          peg$currPos++;
        } else {
          s4 = peg$FAILED;
          if (peg$silentFails === 0) { peg$fail(peg$e25); }
        }
      }
      s2 = input.substring(s2, peg$currPos);
      if (input.charCodeAt(peg$currPos) === 125) {
        s3 = peg$c10;
        peg$currPos++;
      } else {
        s3 = peg$FAILED;
        if (peg$silentFails === 0) { peg$fail(peg$e26); }
      }
      if (s3 !== peg$FAILED) {
        s0 = peg$f7(s2);
      } else {
        peg$currPos = s0;
        s0 = peg$FAILED;
      }
    } else {
      peg$currPos = s0;
      s0 = peg$FAILED;
    }
    peg$silentFails--;
    if (s0 === peg$FAILED) {
      s1 = peg$FAILED;
      if (peg$silentFails === 0) { peg$fail(peg$e23); }
    }

    return s0;
  }

  function peg$parserestOfLineComment() {
    var s0, s1, s2, s3, s4;

    peg$silentFails++;
    s0 = peg$currPos;
    if (input.charCodeAt(peg$currPos) === 59) {
      s1 = peg$c11;
      peg$currPos++;
    } else {
      s1 = peg$FAILED;
      if (peg$silentFails === 0) { peg$fail(peg$e28); }
    }
    if (s1 !== peg$FAILED) {
      s2 = peg$currPos;
      s3 = [];
      s4 = input.charAt(peg$currPos);
      if (peg$r8.test(s4)) {
        peg$currPos++;
      } else {
        s4 = peg$FAILED;
        if (peg$silentFails === 0) { peg$fail(peg$e29); }
      }
      while (s4 !== peg$FAILED) {
        s3.push(s4);
        s4 = input.charAt(peg$currPos);
        if (peg$r8.test(s4)) {
          peg$currPos++;
        } else {
          s4 = peg$FAILED;
          if (peg$silentFails === 0) { peg$fail(peg$e29); }
        }
      }
      s2 = input.substring(s2, peg$currPos);
      s0 = peg$f8(s2);
    } else {
      peg$currPos = s0;
      s0 = peg$FAILED;
    }
    peg$silentFails--;
    if (s0 === peg$FAILED) {
      s1 = peg$FAILED;
      if (peg$silentFails === 0) { peg$fail(peg$e27); }
    }

    return s0;
  }

  function peg$parsevariation() {
    var s0, s2, s3, s5;

    peg$silentFails++;
    s0 = peg$currPos;
    peg$parse_();
    if (input.charCodeAt(peg$currPos) === 40) {
      s2 = peg$c12;
      peg$currPos++;
    } else {
      s2 = peg$FAILED;
      if (peg$silentFails === 0) { peg$fail(peg$e31); }
    }
    if (s2 !== peg$FAILED) {
      s3 = peg$parseline();
      if (s3 !== peg$FAILED) {
        peg$parse_();
        if (input.charCodeAt(peg$currPos) === 41) {
          s5 = peg$c13;
          peg$currPos++;
        } else {
          s5 = peg$FAILED;
          if (peg$silentFails === 0) { peg$fail(peg$e32); }
        }
        if (s5 !== peg$FAILED) {
          s0 = peg$f9(s3);
        } else {
          peg$currPos = s0;
          s0 = peg$FAILED;
        }
      } else {
        peg$currPos = s0;
        s0 = peg$FAILED;
      }
    } else {
      peg$currPos = s0;
      s0 = peg$FAILED;
    }
    peg$silentFails--;
    if (s0 === peg$FAILED) {
      if (peg$silentFails === 0) { peg$fail(peg$e30); }
    }

    return s0;
  }

  function peg$parsegameTerminationMarker() {
    var s0, s1, s3;

    peg$silentFails++;
    s0 = peg$currPos;
    if (input.substr(peg$currPos, 3) === peg$c14) {
      s1 = peg$c14;
      peg$currPos += 3;
    } else {
      s1 = peg$FAILED;
      if (peg$silentFails === 0) { peg$fail(peg$e34); }
    }
    if (s1 === peg$FAILED) {
      if (input.substr(peg$currPos, 3) === peg$c15) {
        s1 = peg$c15;
        peg$currPos += 3;
      } else {
        s1 = peg$FAILED;
        if (peg$silentFails === 0) { peg$fail(peg$e35); }
      }
      if (s1 === peg$FAILED) {
        if (input.substr(peg$currPos, 7) === peg$c16) {
          s1 = peg$c16;
          peg$currPos += 7;
        } else {
          s1 = peg$FAILED;
          if (peg$silentFails === 0) { peg$fail(peg$e36); }
        }
        if (s1 === peg$FAILED) {
          if (input.charCodeAt(peg$currPos) === 42) {
            s1 = peg$c17;
            peg$currPos++;
          } else {
            s1 = peg$FAILED;
            if (peg$silentFails === 0) { peg$fail(peg$e37); }
          }
        }
      }
    }
    if (s1 !== peg$FAILED) {
      peg$parse_();
      s3 = peg$parsecomment();
      if (s3 === peg$FAILED) {
        s3 = null;
      }
      s0 = peg$f10(s1, s3);
    } else {
      peg$currPos = s0;
      s0 = peg$FAILED;
    }
    peg$silentFails--;
    if (s0 === peg$FAILED) {
      s1 = peg$FAILED;
      if (peg$silentFails === 0) { peg$fail(peg$e33); }
    }

    return s0;
  }

  function peg$parse_() {
    var s0, s1;

    peg$silentFails++;
    s0 = [];
    s1 = input.charAt(peg$currPos);
    if (peg$r9.test(s1)) {
      peg$currPos++;
    } else {
      s1 = peg$FAILED;
      if (peg$silentFails === 0) { peg$fail(peg$e39); }
    }
    while (s1 !== peg$FAILED) {
      s0.push(s1);
      s1 = input.charAt(peg$currPos);
      if (peg$r9.test(s1)) {
        peg$currPos++;
      } else {
        s1 = peg$FAILED;
        if (peg$silentFails === 0) { peg$fail(peg$e39); }
      }
    }
    peg$silentFails--;
    s1 = peg$FAILED;
    if (peg$silentFails === 0) { peg$fail(peg$e38); }

    return s0;
  }

  peg$result = peg$startRuleFunction();

  if (options.peg$library) {
    return /** @type {any} */ ({
      peg$result,
      peg$currPos,
      peg$FAILED,
      peg$maxFailExpected,
      peg$maxFailPos
    });
  }
  if (peg$result !== peg$FAILED && peg$currPos === input.length) {
    return peg$result;
  } else {
    if (peg$result !== peg$FAILED && peg$currPos < input.length) {
      peg$fail(peg$endExpectation());
    }

    throw peg$buildStructuredError(
      peg$maxFailExpected,
      peg$maxFailPos < input.length ? input.charAt(peg$maxFailPos) : null,
      peg$maxFailPos < input.length
        ? peg$computeLocation(peg$maxFailPos, peg$maxFailPos + 1)
        : peg$computeLocation(peg$maxFailPos, peg$maxFailPos)
    );
  }
}

/**
 * @license
 * Copyright (c) 2025, Jeff Hlywa (jhlywa@gmail.com)
 * All rights reserved.
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice,
 *    this list of conditions and the following disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *    this list of conditions and the following disclaimer in the documentation
 *    and/or other materials provided with the distribution.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
 * AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
 * IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
 * ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE
 * LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR
 * CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF
 * SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
 * INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
 * CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
 * ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE
 * POSSIBILITY OF SUCH DAMAGE.
 */
const MASK64 = 0xffffffffffffffffn;
function rotl(x, k) {
    return ((x << k) | (x >> (64n - k))) & 0xffffffffffffffffn;
}
function wrappingMul(x, y) {
    return (x * y) & MASK64;
}
// xoroshiro128**
function xoroshiro128(state) {
    return function () {
        let s0 = BigInt(state & MASK64);
        let s1 = BigInt((state >> 64n) & MASK64);
        const result = wrappingMul(rotl(wrappingMul(s0, 5n), 7n), 9n);
        s1 ^= s0;
        s0 = (rotl(s0, 24n) ^ s1 ^ (s1 << 16n)) & MASK64;
        s1 = rotl(s1, 37n);
        state = (s1 << 64n) | s0;
        return result;
    };
}
const rand = xoroshiro128(0xa187eb39cdcaed8f31c4b365b102e01en);
const PIECE_KEYS = Array.from({ length: 2 }, () => Array.from({ length: 6 }, () => Array.from({ length: 128 }, () => rand())));
const EP_KEYS = Array.from({ length: 8 }, () => rand());
const CASTLING_KEYS = Array.from({ length: 16 }, () => rand());
const SIDE_KEY = rand();
const WHITE = 'w';
const BLACK = 'b';
const PAWN = 'p';
const KNIGHT = 'n';
const BISHOP = 'b';
const ROOK = 'r';
const QUEEN = 'q';
const KING = 'k';
const DEFAULT_POSITION = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
class Move {
    color;
    from;
    to;
    piece;
    captured;
    promotion;
    /**
     * @deprecated This field is deprecated and will be removed in version 2.0.0.
     * Please use move descriptor functions instead: `isCapture`, `isPromotion`,
     * `isEnPassant`, `isKingsideCastle`, `isQueensideCastle`, `isCastle`, and
     * `isBigPawn`
     */
    flags;
    san;
    lan;
    before;
    after;
    constructor(chess, internal) {
        const { color, piece, from, to, flags, captured, promotion } = internal;
        const fromAlgebraic = algebraic(from);
        const toAlgebraic = algebraic(to);
        this.color = color;
        this.piece = piece;
        this.from = fromAlgebraic;
        this.to = toAlgebraic;
        /*
         * HACK: The chess['_method']() calls below invoke private methods in the
         * Chess class to generate SAN and FEN. It's a bit of a hack, but makes the
         * code cleaner elsewhere.
         */
        this.san = chess['_moveToSan'](internal, chess['_moves']({ legal: true }));
        this.lan = fromAlgebraic + toAlgebraic;
        this.before = chess.fen();
        // Generate the FEN for the 'after' key
        chess['_makeMove'](internal);
        this.after = chess.fen();
        chess['_undoMove']();
        // Build the text representation of the move flags
        this.flags = '';
        for (const flag in BITS) {
            if (BITS[flag] & flags) {
                this.flags += FLAGS[flag];
            }
        }
        if (captured) {
            this.captured = captured;
        }
        if (promotion) {
            this.promotion = promotion;
            this.lan += promotion;
        }
    }
    isCapture() {
        return this.flags.indexOf(FLAGS['CAPTURE']) > -1;
    }
    isPromotion() {
        return this.flags.indexOf(FLAGS['PROMOTION']) > -1;
    }
    isEnPassant() {
        return this.flags.indexOf(FLAGS['EP_CAPTURE']) > -1;
    }
    isKingsideCastle() {
        return this.flags.indexOf(FLAGS['KSIDE_CASTLE']) > -1;
    }
    isQueensideCastle() {
        return this.flags.indexOf(FLAGS['QSIDE_CASTLE']) > -1;
    }
    isBigPawn() {
        return this.flags.indexOf(FLAGS['BIG_PAWN']) > -1;
    }
}
const EMPTY = -1;
const FLAGS = {
    NORMAL: 'n',
    CAPTURE: 'c',
    BIG_PAWN: 'b',
    EP_CAPTURE: 'e',
    PROMOTION: 'p',
    KSIDE_CASTLE: 'k',
    QSIDE_CASTLE: 'q',
    NULL_MOVE: '-',
};
// prettier-ignore
const SQUARES = [
    'a8', 'b8', 'c8', 'd8', 'e8', 'f8', 'g8', 'h8',
    'a7', 'b7', 'c7', 'd7', 'e7', 'f7', 'g7', 'h7',
    'a6', 'b6', 'c6', 'd6', 'e6', 'f6', 'g6', 'h6',
    'a5', 'b5', 'c5', 'd5', 'e5', 'f5', 'g5', 'h5',
    'a4', 'b4', 'c4', 'd4', 'e4', 'f4', 'g4', 'h4',
    'a3', 'b3', 'c3', 'd3', 'e3', 'f3', 'g3', 'h3',
    'a2', 'b2', 'c2', 'd2', 'e2', 'f2', 'g2', 'h2',
    'a1', 'b1', 'c1', 'd1', 'e1', 'f1', 'g1', 'h1'
];
const BITS = {
    NORMAL: 1,
    CAPTURE: 2,
    BIG_PAWN: 4,
    EP_CAPTURE: 8,
    PROMOTION: 16,
    KSIDE_CASTLE: 32,
    QSIDE_CASTLE: 64,
    NULL_MOVE: 128,
};
/* eslint-disable @typescript-eslint/naming-convention */
// these are required, according to spec
const SEVEN_TAG_ROSTER = {
    Event: '?',
    Site: '?',
    Date: '????.??.??',
    Round: '?',
    White: '?',
    Black: '?',
    Result: '*',
};
/**
 * These nulls are placeholders to fix the order of tags (as they appear in PGN spec); null values will be
 * eliminated in getHeaders()
 */
const SUPLEMENTAL_TAGS = {
    WhiteTitle: null,
    BlackTitle: null,
    WhiteElo: null,
    BlackElo: null,
    WhiteUSCF: null,
    BlackUSCF: null,
    WhiteNA: null,
    BlackNA: null,
    WhiteType: null,
    BlackType: null,
    EventDate: null,
    EventSponsor: null,
    Section: null,
    Stage: null,
    Board: null,
    Opening: null,
    Variation: null,
    SubVariation: null,
    ECO: null,
    NIC: null,
    Time: null,
    UTCTime: null,
    UTCDate: null,
    TimeControl: null,
    SetUp: null,
    FEN: null,
    Termination: null,
    Annotator: null,
    Mode: null,
    PlyCount: null,
};
const HEADER_TEMPLATE = {
    ...SEVEN_TAG_ROSTER,
    ...SUPLEMENTAL_TAGS,
};
/* eslint-enable @typescript-eslint/naming-convention */
/*
 * NOTES ABOUT 0x88 MOVE GENERATION ALGORITHM
 * ----------------------------------------------------------------------------
 * From https://github.com/jhlywa/chess.js/issues/230
 *
 * A lot of people are confused when they first see the internal representation
 * of chess.js. It uses the 0x88 Move Generation Algorithm which internally
 * stores the board as an 8x16 array. This is purely for efficiency but has a
 * couple of interesting benefits:
 *
 * 1. 0x88 offers a very inexpensive "off the board" check. Bitwise AND (&) any
 *    square with 0x88, if the result is non-zero then the square is off the
 *    board. For example, assuming a knight square A8 (0 in 0x88 notation),
 *    there are 8 possible directions in which the knight can move. These
 *    directions are relative to the 8x16 board and are stored in the
 *    PIECE_OFFSETS map. One possible move is A8 - 18 (up one square, and two
 *    squares to the left - which is off the board). 0 - 18 = -18 & 0x88 = 0x88
 *    (because of two-complement representation of -18). The non-zero result
 *    means the square is off the board and the move is illegal. Take the
 *    opposite move (from A8 to C7), 0 + 18 = 18 & 0x88 = 0. A result of zero
 *    means the square is on the board.
 *
 * 2. The relative distance (or difference) between two squares on a 8x16 board
 *    is unique and can be used to inexpensively determine if a piece on a
 *    square can attack any other arbitrary square. For example, let's see if a
 *    pawn on E7 can attack E2. The difference between E7 (20) - E2 (100) is
 *    -80. We add 119 to make the ATTACKS array index non-negative (because the
 *    worst case difference is A8 - H1 = -119). The ATTACKS array contains a
 *    bitmask of pieces that can attack from that distance and direction.
 *    ATTACKS[-80 + 119=39] gives us 24 or 0b11000 in binary. Look at the
 *    PIECE_MASKS map to determine the mask for a given piece type. In our pawn
 *    example, we would check to see if 24 & 0x1 is non-zero, which it is
 *    not. So, naturally, a pawn on E7 can't attack a piece on E2. However, a
 *    rook can since 24 & 0x8 is non-zero. The only thing left to check is that
 *    there are no blocking pieces between E7 and E2. That's where the RAYS
 *    array comes in. It provides an offset (in this case 16) to add to E7 (20)
 *    to check for blocking pieces. E7 (20) + 16 = E6 (36) + 16 = E5 (52) etc.
 */
// prettier-ignore
// eslint-disable-next-line
const Ox88 = {
    a8: 0, b8: 1, c8: 2, d8: 3, e8: 4, f8: 5, g8: 6, h8: 7,
    a7: 16, b7: 17, c7: 18, d7: 19, e7: 20, f7: 21, g7: 22, h7: 23,
    a6: 32, b6: 33, c6: 34, d6: 35, e6: 36, f6: 37, g6: 38, h6: 39,
    a5: 48, b5: 49, c5: 50, d5: 51, e5: 52, f5: 53, g5: 54, h5: 55,
    a4: 64, b4: 65, c4: 66, d4: 67, e4: 68, f4: 69, g4: 70, h4: 71,
    a3: 80, b3: 81, c3: 82, d3: 83, e3: 84, f3: 85, g3: 86, h3: 87,
    a2: 96, b2: 97, c2: 98, d2: 99, e2: 100, f2: 101, g2: 102, h2: 103,
    a1: 112, b1: 113, c1: 114, d1: 115, e1: 116, f1: 117, g1: 118, h1: 119
};
const PAWN_OFFSETS = {
    b: [16, 32, 17, 15],
    w: [-16, -32, -17, -15],
};
const PIECE_OFFSETS = {
    n: [-18, -33, -31, -14, 18, 33, 31, 14],
    b: [-17, -15, 17, 15],
    r: [-16, 1, 16, -1],
    q: [-17, -16, -15, 1, 17, 16, 15, -1],
    k: [-17, -16, -15, 1, 17, 16, 15, -1],
};
// prettier-ignore
const ATTACKS = [
    20, 0, 0, 0, 0, 0, 0, 24, 0, 0, 0, 0, 0, 0, 20, 0,
    0, 20, 0, 0, 0, 0, 0, 24, 0, 0, 0, 0, 0, 20, 0, 0,
    0, 0, 20, 0, 0, 0, 0, 24, 0, 0, 0, 0, 20, 0, 0, 0,
    0, 0, 0, 20, 0, 0, 0, 24, 0, 0, 0, 20, 0, 0, 0, 0,
    0, 0, 0, 0, 20, 0, 0, 24, 0, 0, 20, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 20, 2, 24, 2, 20, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 2, 53, 56, 53, 2, 0, 0, 0, 0, 0, 0,
    24, 24, 24, 24, 24, 24, 56, 0, 56, 24, 24, 24, 24, 24, 24, 0,
    0, 0, 0, 0, 0, 2, 53, 56, 53, 2, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 20, 2, 24, 2, 20, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 20, 0, 0, 24, 0, 0, 20, 0, 0, 0, 0, 0,
    0, 0, 0, 20, 0, 0, 0, 24, 0, 0, 0, 20, 0, 0, 0, 0,
    0, 0, 20, 0, 0, 0, 0, 24, 0, 0, 0, 0, 20, 0, 0, 0,
    0, 20, 0, 0, 0, 0, 0, 24, 0, 0, 0, 0, 0, 20, 0, 0,
    20, 0, 0, 0, 0, 0, 0, 24, 0, 0, 0, 0, 0, 0, 20
];
// prettier-ignore
const RAYS = [
    17, 0, 0, 0, 0, 0, 0, 16, 0, 0, 0, 0, 0, 0, 15, 0,
    0, 17, 0, 0, 0, 0, 0, 16, 0, 0, 0, 0, 0, 15, 0, 0,
    0, 0, 17, 0, 0, 0, 0, 16, 0, 0, 0, 0, 15, 0, 0, 0,
    0, 0, 0, 17, 0, 0, 0, 16, 0, 0, 0, 15, 0, 0, 0, 0,
    0, 0, 0, 0, 17, 0, 0, 16, 0, 0, 15, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 17, 0, 16, 0, 15, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 17, 16, 15, 0, 0, 0, 0, 0, 0, 0,
    1, 1, 1, 1, 1, 1, 1, 0, -1, -1, -1, -1, -1, -1, -1, 0,
    0, 0, 0, 0, 0, 0, -15, -16, -17, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, -15, 0, -16, 0, -17, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, -15, 0, 0, -16, 0, 0, -17, 0, 0, 0, 0, 0,
    0, 0, 0, -15, 0, 0, 0, -16, 0, 0, 0, -17, 0, 0, 0, 0,
    0, 0, -15, 0, 0, 0, 0, -16, 0, 0, 0, 0, -17, 0, 0, 0,
    0, -15, 0, 0, 0, 0, 0, -16, 0, 0, 0, 0, 0, -17, 0, 0,
    -15, 0, 0, 0, 0, 0, 0, -16, 0, 0, 0, 0, 0, 0, -17
];
const PIECE_MASKS = { p: 0x1, n: 0x2, b: 0x4, r: 0x8, q: 0x10, k: 0x20 };
const SYMBOLS = 'pnbrqkPNBRQK';
const PROMOTIONS = [KNIGHT, BISHOP, ROOK, QUEEN];
const RANK_1 = 7;
const RANK_2 = 6;
/*
 * const RANK_3 = 5
 * const RANK_4 = 4
 * const RANK_5 = 3
 * const RANK_6 = 2
 */
const RANK_7 = 1;
const RANK_8 = 0;
const SIDES = {
    [KING]: BITS.KSIDE_CASTLE,
    [QUEEN]: BITS.QSIDE_CASTLE,
};
const ROOKS = {
    w: [
        { square: Ox88.a1, flag: BITS.QSIDE_CASTLE },
        { square: Ox88.h1, flag: BITS.KSIDE_CASTLE },
    ],
    b: [
        { square: Ox88.a8, flag: BITS.QSIDE_CASTLE },
        { square: Ox88.h8, flag: BITS.KSIDE_CASTLE },
    ],
};
const SECOND_RANK = { b: RANK_7, w: RANK_2 };
const SAN_NULLMOVE = '--';
// Extracts the zero-based rank of an 0x88 square.
function rank(square) {
    return square >> 4;
}
// Extracts the zero-based file of an 0x88 square.
function file(square) {
    return square & 0xf;
}
function isDigit(c) {
    return '0123456789'.indexOf(c) !== -1;
}
// Converts a 0x88 square to algebraic notation.
function algebraic(square) {
    const f = file(square);
    const r = rank(square);
    return ('abcdefgh'.substring(f, f + 1) +
        '87654321'.substring(r, r + 1));
}
function swapColor(color) {
    return color === WHITE ? BLACK : WHITE;
}
function validateFen(fen) {
    // 1st criterion: 6 space-seperated fields?
    const tokens = fen.split(/\s+/);
    if (tokens.length !== 6) {
        return {
            ok: false,
            error: 'Invalid FEN: must contain six space-delimited fields',
        };
    }
    // 2nd criterion: move number field is a integer value > 0?
    const moveNumber = parseInt(tokens[5], 10);
    if (isNaN(moveNumber) || moveNumber <= 0) {
        return {
            ok: false,
            error: 'Invalid FEN: move number must be a positive integer',
        };
    }
    // 3rd criterion: half move counter is an integer >= 0?
    const halfMoves = parseInt(tokens[4], 10);
    if (isNaN(halfMoves) || halfMoves < 0) {
        return {
            ok: false,
            error: 'Invalid FEN: half move counter number must be a non-negative integer',
        };
    }
    // 4th criterion: 4th field is a valid e.p.-string?
    if (!/^(-|[abcdefgh][36])$/.test(tokens[3])) {
        return { ok: false, error: 'Invalid FEN: en-passant square is invalid' };
    }
    // 5th criterion: 3th field is a valid castle-string?
    if (/[^kKqQ-]/.test(tokens[2])) {
        return { ok: false, error: 'Invalid FEN: castling availability is invalid' };
    }
    // 6th criterion: 2nd field is "w" (white) or "b" (black)?
    if (!/^(w|b)$/.test(tokens[1])) {
        return { ok: false, error: 'Invalid FEN: side-to-move is invalid' };
    }
    // 7th criterion: 1st field contains 8 rows?
    const rows = tokens[0].split('/');
    if (rows.length !== 8) {
        return {
            ok: false,
            error: "Invalid FEN: piece data does not contain 8 '/'-delimited rows",
        };
    }
    // 8th criterion: every row is valid?
    for (let i = 0; i < rows.length; i++) {
        // check for right sum of fields AND not two numbers in succession
        let sumFields = 0;
        let previousWasNumber = false;
        for (let k = 0; k < rows[i].length; k++) {
            if (isDigit(rows[i][k])) {
                if (previousWasNumber) {
                    return {
                        ok: false,
                        error: 'Invalid FEN: piece data is invalid (consecutive number)',
                    };
                }
                sumFields += parseInt(rows[i][k], 10);
                previousWasNumber = true;
            }
            else {
                if (!/^[prnbqkPRNBQK]$/.test(rows[i][k])) {
                    return {
                        ok: false,
                        error: 'Invalid FEN: piece data is invalid (invalid piece)',
                    };
                }
                sumFields += 1;
                previousWasNumber = false;
            }
        }
        if (sumFields !== 8) {
            return {
                ok: false,
                error: 'Invalid FEN: piece data is invalid (too many squares in rank)',
            };
        }
    }
    // 9th criterion: is en-passant square legal?
    if ((tokens[3][1] == '3' && tokens[1] == 'w') ||
        (tokens[3][1] == '6' && tokens[1] == 'b')) {
        return { ok: false, error: 'Invalid FEN: illegal en-passant square' };
    }
    // 10th criterion: does chess position contain exact two kings?
    const kings = [
        { color: 'white', regex: /K/g },
        { color: 'black', regex: /k/g },
    ];
    for (const { color, regex } of kings) {
        if (!regex.test(tokens[0])) {
            return { ok: false, error: `Invalid FEN: missing ${color} king` };
        }
        if ((tokens[0].match(regex) || []).length > 1) {
            return { ok: false, error: `Invalid FEN: too many ${color} kings` };
        }
    }
    // 11th criterion: are any pawns on the first or eighth rows?
    if (Array.from(rows[0] + rows[7]).some((char) => char.toUpperCase() === 'P')) {
        return {
            ok: false,
            error: 'Invalid FEN: some pawns are on the edge rows',
        };
    }
    return { ok: true };
}
// this function is used to uniquely identify ambiguous moves
function getDisambiguator(move, moves) {
    const from = move.from;
    const to = move.to;
    const piece = move.piece;
    let ambiguities = 0;
    let sameRank = 0;
    let sameFile = 0;
    for (let i = 0, len = moves.length; i < len; i++) {
        const ambigFrom = moves[i].from;
        const ambigTo = moves[i].to;
        const ambigPiece = moves[i].piece;
        /*
         * if a move of the same piece type ends on the same to square, we'll need
         * to add a disambiguator to the algebraic notation
         */
        if (piece === ambigPiece && from !== ambigFrom && to === ambigTo) {
            ambiguities++;
            if (rank(from) === rank(ambigFrom)) {
                sameRank++;
            }
            if (file(from) === file(ambigFrom)) {
                sameFile++;
            }
        }
    }
    if (ambiguities > 0) {
        if (sameRank > 0 && sameFile > 0) {
            /*
             * if there exists a similar moving piece on the same rank and file as
             * the move in question, use the square as the disambiguator
             */
            return algebraic(from);
        }
        else if (sameFile > 0) {
            /*
             * if the moving piece rests on the same file, use the rank symbol as the
             * disambiguator
             */
            return algebraic(from).charAt(1);
        }
        else {
            // else use the file symbol
            return algebraic(from).charAt(0);
        }
    }
    return '';
}
function addMove(moves, color, from, to, piece, captured = undefined, flags = BITS.NORMAL) {
    const r = rank(to);
    if (piece === PAWN && (r === RANK_1 || r === RANK_8)) {
        for (let i = 0; i < PROMOTIONS.length; i++) {
            const promotion = PROMOTIONS[i];
            moves.push({
                color,
                from,
                to,
                piece,
                captured,
                promotion,
                flags: flags | BITS.PROMOTION,
            });
        }
    }
    else {
        moves.push({
            color,
            from,
            to,
            piece,
            captured,
            flags,
        });
    }
}
function inferPieceType(san) {
    let pieceType = san.charAt(0);
    if (pieceType >= 'a' && pieceType <= 'h') {
        const matches = san.match(/[a-h]\d.*[a-h]\d/);
        if (matches) {
            return undefined;
        }
        return PAWN;
    }
    pieceType = pieceType.toLowerCase();
    if (pieceType === 'o') {
        return KING;
    }
    return pieceType;
}
// parses all of the decorators out of a SAN string
function strippedSan(move) {
    return move.replace(/=/, '').replace(/[+#]?[?!]*$/, '');
}
class Chess {
    _board = new Array(128);
    _turn = WHITE;
    _header = {};
    _kings = { w: EMPTY, b: EMPTY };
    _epSquare = -1;
    _halfMoves = 0;
    _moveNumber = 0;
    _history = [];
    _comments = {};
    _castling = { w: 0, b: 0 };
    _hash = 0n;
    // tracks number of times a position has been seen for repetition checking
    _positionCount = new Map();
    constructor(fen = DEFAULT_POSITION, { skipValidation = false } = {}) {
        this.load(fen, { skipValidation });
    }
    clear({ preserveHeaders = false } = {}) {
        this._board = new Array(128);
        this._kings = { w: EMPTY, b: EMPTY };
        this._turn = WHITE;
        this._castling = { w: 0, b: 0 };
        this._epSquare = EMPTY;
        this._halfMoves = 0;
        this._moveNumber = 1;
        this._history = [];
        this._comments = {};
        this._header = preserveHeaders ? this._header : { ...HEADER_TEMPLATE };
        this._hash = this._computeHash();
        this._positionCount = new Map();
        /*
         * Delete the SetUp and FEN headers (if preserved), the board is empty and
         * these headers don't make sense in this state. They'll get added later
         * via .load() or .put()
         */
        this._header['SetUp'] = null;
        this._header['FEN'] = null;
    }
    load(fen, { skipValidation = false, preserveHeaders = false } = {}) {
        let tokens = fen.split(/\s+/);
        // append commonly omitted fen tokens
        if (tokens.length >= 2 && tokens.length < 6) {
            const adjustments = ['-', '-', '0', '1'];
            fen = tokens.concat(adjustments.slice(-(6 - tokens.length))).join(' ');
        }
        tokens = fen.split(/\s+/);
        if (!skipValidation) {
            const { ok, error } = validateFen(fen);
            if (!ok) {
                throw new Error(error);
            }
        }
        const position = tokens[0];
        let square = 0;
        this.clear({ preserveHeaders });
        for (let i = 0; i < position.length; i++) {
            const piece = position.charAt(i);
            if (piece === '/') {
                square += 8;
            }
            else if (isDigit(piece)) {
                square += parseInt(piece, 10);
            }
            else {
                const color = piece < 'a' ? WHITE : BLACK;
                this._put({ type: piece.toLowerCase(), color }, algebraic(square));
                square++;
            }
        }
        this._turn = tokens[1];
        if (tokens[2].indexOf('K') > -1) {
            this._castling.w |= BITS.KSIDE_CASTLE;
        }
        if (tokens[2].indexOf('Q') > -1) {
            this._castling.w |= BITS.QSIDE_CASTLE;
        }
        if (tokens[2].indexOf('k') > -1) {
            this._castling.b |= BITS.KSIDE_CASTLE;
        }
        if (tokens[2].indexOf('q') > -1) {
            this._castling.b |= BITS.QSIDE_CASTLE;
        }
        this._epSquare = tokens[3] === '-' ? EMPTY : Ox88[tokens[3]];
        this._halfMoves = parseInt(tokens[4], 10);
        this._moveNumber = parseInt(tokens[5], 10);
        this._hash = this._computeHash();
        this._updateSetup(fen);
        this._incPositionCount();
    }
    fen({ forceEnpassantSquare = false, } = {}) {
        let empty = 0;
        let fen = '';
        for (let i = Ox88.a8; i <= Ox88.h1; i++) {
            if (this._board[i]) {
                if (empty > 0) {
                    fen += empty;
                    empty = 0;
                }
                const { color, type: piece } = this._board[i];
                fen += color === WHITE ? piece.toUpperCase() : piece.toLowerCase();
            }
            else {
                empty++;
            }
            if ((i + 1) & 0x88) {
                if (empty > 0) {
                    fen += empty;
                }
                if (i !== Ox88.h1) {
                    fen += '/';
                }
                empty = 0;
                i += 8;
            }
        }
        let castling = '';
        if (this._castling[WHITE] & BITS.KSIDE_CASTLE) {
            castling += 'K';
        }
        if (this._castling[WHITE] & BITS.QSIDE_CASTLE) {
            castling += 'Q';
        }
        if (this._castling[BLACK] & BITS.KSIDE_CASTLE) {
            castling += 'k';
        }
        if (this._castling[BLACK] & BITS.QSIDE_CASTLE) {
            castling += 'q';
        }
        // do we have an empty castling flag?
        castling = castling || '-';
        let epSquare = '-';
        /*
         * only print the ep square if en passant is a valid move (pawn is present
         * and ep capture is not pinned)
         */
        if (this._epSquare !== EMPTY) {
            if (forceEnpassantSquare) {
                epSquare = algebraic(this._epSquare);
            }
            else {
                const bigPawnSquare = this._epSquare + (this._turn === WHITE ? 16 : -16);
                const squares = [bigPawnSquare + 1, bigPawnSquare - 1];
                for (const square of squares) {
                    // is the square off the board?
                    if (square & 0x88) {
                        continue;
                    }
                    const color = this._turn;
                    // is there a pawn that can capture the epSquare?
                    if (this._board[square]?.color === color &&
                        this._board[square]?.type === PAWN) {
                        // if the pawn makes an ep capture, does it leave its king in check?
                        this._makeMove({
                            color,
                            from: square,
                            to: this._epSquare,
                            piece: PAWN,
                            captured: PAWN,
                            flags: BITS.EP_CAPTURE,
                        });
                        const isLegal = !this._isKingAttacked(color);
                        this._undoMove();
                        // if ep is legal, break and set the ep square in the FEN output
                        if (isLegal) {
                            epSquare = algebraic(this._epSquare);
                            break;
                        }
                    }
                }
            }
        }
        return [
            fen,
            this._turn,
            castling,
            epSquare,
            this._halfMoves,
            this._moveNumber,
        ].join(' ');
    }
    _pieceKey(i) {
        if (!this._board[i]) {
            return 0n;
        }
        const { color, type } = this._board[i];
        const colorIndex = {
            w: 0,
            b: 1,
        }[color];
        const typeIndex = {
            p: 0,
            n: 1,
            b: 2,
            r: 3,
            q: 4,
            k: 5,
        }[type];
        return PIECE_KEYS[colorIndex][typeIndex][i];
    }
    _epKey() {
        return this._epSquare === EMPTY ? 0n : EP_KEYS[this._epSquare & 7];
    }
    _castlingKey() {
        const index = (this._castling.w >> 5) | (this._castling.b >> 3);
        return CASTLING_KEYS[index];
    }
    _computeHash() {
        let hash = 0n;
        for (let i = Ox88.a8; i <= Ox88.h1; i++) {
            // did we run off the end of the board
            if (i & 0x88) {
                i += 7;
                continue;
            }
            if (this._board[i]) {
                hash ^= this._pieceKey(i);
            }
        }
        hash ^= this._epKey();
        hash ^= this._castlingKey();
        if (this._turn === 'b') {
            hash ^= SIDE_KEY;
        }
        return hash;
    }
    /*
     * Called when the initial board setup is changed with put() or remove().
     * modifies the SetUp and FEN properties of the header object. If the FEN
     * is equal to the default position, the SetUp and FEN are deleted the setup
     * is only updated if history.length is zero, ie moves haven't been made.
     */
    _updateSetup(fen) {
        if (this._history.length > 0)
            return;
        if (fen !== DEFAULT_POSITION) {
            this._header['SetUp'] = '1';
            this._header['FEN'] = fen;
        }
        else {
            this._header['SetUp'] = null;
            this._header['FEN'] = null;
        }
    }
    reset() {
        this.load(DEFAULT_POSITION);
    }
    get(square) {
        return this._board[Ox88[square]];
    }
    findPiece(piece) {
        const squares = [];
        for (let i = Ox88.a8; i <= Ox88.h1; i++) {
            // did we run off the end of the board
            if (i & 0x88) {
                i += 7;
                continue;
            }
            // if empty square or wrong color
            if (!this._board[i] || this._board[i]?.color !== piece.color) {
                continue;
            }
            // check if square contains the requested piece
            if (this._board[i].color === piece.color &&
                this._board[i].type === piece.type) {
                squares.push(algebraic(i));
            }
        }
        return squares;
    }
    put({ type, color }, square) {
        if (this._put({ type, color }, square)) {
            this._updateCastlingRights();
            this._updateEnPassantSquare();
            this._updateSetup(this.fen());
            return true;
        }
        return false;
    }
    _set(sq, piece) {
        this._hash ^= this._pieceKey(sq);
        this._board[sq] = piece;
        this._hash ^= this._pieceKey(sq);
    }
    _put({ type, color }, square) {
        // check for piece
        if (SYMBOLS.indexOf(type.toLowerCase()) === -1) {
            return false;
        }
        // check for valid square
        if (!(square in Ox88)) {
            return false;
        }
        const sq = Ox88[square];
        // don't let the user place more than one king
        if (type == KING &&
            !(this._kings[color] == EMPTY || this._kings[color] == sq)) {
            return false;
        }
        const currentPieceOnSquare = this._board[sq];
        // if one of the kings will be replaced by the piece from args, set the `_kings` respective entry to `EMPTY`
        if (currentPieceOnSquare && currentPieceOnSquare.type === KING) {
            this._kings[currentPieceOnSquare.color] = EMPTY;
        }
        this._set(sq, { type: type, color: color });
        if (type === KING) {
            this._kings[color] = sq;
        }
        return true;
    }
    _clear(sq) {
        this._hash ^= this._pieceKey(sq);
        delete this._board[sq];
    }
    remove(square) {
        const piece = this.get(square);
        this._clear(Ox88[square]);
        if (piece && piece.type === KING) {
            this._kings[piece.color] = EMPTY;
        }
        this._updateCastlingRights();
        this._updateEnPassantSquare();
        this._updateSetup(this.fen());
        return piece;
    }
    _updateCastlingRights() {
        this._hash ^= this._castlingKey();
        const whiteKingInPlace = this._board[Ox88.e1]?.type === KING &&
            this._board[Ox88.e1]?.color === WHITE;
        const blackKingInPlace = this._board[Ox88.e8]?.type === KING &&
            this._board[Ox88.e8]?.color === BLACK;
        if (!whiteKingInPlace ||
            this._board[Ox88.a1]?.type !== ROOK ||
            this._board[Ox88.a1]?.color !== WHITE) {
            this._castling.w &= -65;
        }
        if (!whiteKingInPlace ||
            this._board[Ox88.h1]?.type !== ROOK ||
            this._board[Ox88.h1]?.color !== WHITE) {
            this._castling.w &= -33;
        }
        if (!blackKingInPlace ||
            this._board[Ox88.a8]?.type !== ROOK ||
            this._board[Ox88.a8]?.color !== BLACK) {
            this._castling.b &= -65;
        }
        if (!blackKingInPlace ||
            this._board[Ox88.h8]?.type !== ROOK ||
            this._board[Ox88.h8]?.color !== BLACK) {
            this._castling.b &= -33;
        }
        this._hash ^= this._castlingKey();
    }
    _updateEnPassantSquare() {
        if (this._epSquare === EMPTY) {
            return;
        }
        const startSquare = this._epSquare + (this._turn === WHITE ? -16 : 16);
        const currentSquare = this._epSquare + (this._turn === WHITE ? 16 : -16);
        const attackers = [currentSquare + 1, currentSquare - 1];
        if (this._board[startSquare] !== null ||
            this._board[this._epSquare] !== null ||
            this._board[currentSquare]?.color !== swapColor(this._turn) ||
            this._board[currentSquare]?.type !== PAWN) {
            this._hash ^= this._epKey();
            this._epSquare = EMPTY;
            return;
        }
        const canCapture = (square) => !(square & 0x88) &&
            this._board[square]?.color === this._turn &&
            this._board[square]?.type === PAWN;
        if (!attackers.some(canCapture)) {
            this._hash ^= this._epKey();
            this._epSquare = EMPTY;
        }
    }
    _attacked(color, square, verbose) {
        const attackers = [];
        for (let i = Ox88.a8; i <= Ox88.h1; i++) {
            // did we run off the end of the board
            if (i & 0x88) {
                i += 7;
                continue;
            }
            // if empty square or wrong color
            if (this._board[i] === undefined || this._board[i].color !== color) {
                continue;
            }
            const piece = this._board[i];
            const difference = i - square;
            // skip - to/from square are the same
            if (difference === 0) {
                continue;
            }
            const index = difference + 119;
            if (ATTACKS[index] & PIECE_MASKS[piece.type]) {
                if (piece.type === PAWN) {
                    if ((difference > 0 && piece.color === WHITE) ||
                        (difference <= 0 && piece.color === BLACK)) {
                        if (!verbose) {
                            return true;
                        }
                        else {
                            attackers.push(algebraic(i));
                        }
                    }
                    continue;
                }
                // if the piece is a knight or a king
                if (piece.type === 'n' || piece.type === 'k') {
                    if (!verbose) {
                        return true;
                    }
                    else {
                        attackers.push(algebraic(i));
                        continue;
                    }
                }
                const offset = RAYS[index];
                let j = i + offset;
                let blocked = false;
                while (j !== square) {
                    if (this._board[j] != null) {
                        blocked = true;
                        break;
                    }
                    j += offset;
                }
                if (!blocked) {
                    if (!verbose) {
                        return true;
                    }
                    else {
                        attackers.push(algebraic(i));
                        continue;
                    }
                }
            }
        }
        if (verbose) {
            return attackers;
        }
        else {
            return false;
        }
    }
    attackers(square, attackedBy) {
        if (!attackedBy) {
            return this._attacked(this._turn, Ox88[square], true);
        }
        else {
            return this._attacked(attackedBy, Ox88[square], true);
        }
    }
    _isKingAttacked(color) {
        const square = this._kings[color];
        return square === -1 ? false : this._attacked(swapColor(color), square);
    }
    hash() {
        return this._hash.toString(16);
    }
    isAttacked(square, attackedBy) {
        return this._attacked(attackedBy, Ox88[square]);
    }
    isCheck() {
        return this._isKingAttacked(this._turn);
    }
    inCheck() {
        return this.isCheck();
    }
    isCheckmate() {
        return this.isCheck() && this._moves().length === 0;
    }
    isStalemate() {
        return !this.isCheck() && this._moves().length === 0;
    }
    isInsufficientMaterial() {
        /*
         * k.b. vs k.b. (of opposite colors) with mate in 1:
         * 8/8/8/8/1b6/8/B1k5/K7 b - - 0 1
         *
         * k.b. vs k.n. with mate in 1:
         * 8/8/8/8/1n6/8/B7/K1k5 b - - 2 1
         */
        const pieces = {
            b: 0,
            n: 0,
            r: 0,
            q: 0,
            k: 0,
            p: 0,
        };
        const bishops = [];
        let numPieces = 0;
        let squareColor = 0;
        for (let i = Ox88.a8; i <= Ox88.h1; i++) {
            squareColor = (squareColor + 1) % 2;
            if (i & 0x88) {
                i += 7;
                continue;
            }
            const piece = this._board[i];
            if (piece) {
                pieces[piece.type] = piece.type in pieces ? pieces[piece.type] + 1 : 1;
                if (piece.type === BISHOP) {
                    bishops.push(squareColor);
                }
                numPieces++;
            }
        }
        // k vs. k
        if (numPieces === 2) {
            return true;
        }
        else if (
        // k vs. kn .... or .... k vs. kb
        numPieces === 3 &&
            (pieces[BISHOP] === 1 || pieces[KNIGHT] === 1)) {
            return true;
        }
        else if (numPieces === pieces[BISHOP] + 2) {
            // kb vs. kb where any number of bishops are all on the same color
            let sum = 0;
            const len = bishops.length;
            for (let i = 0; i < len; i++) {
                sum += bishops[i];
            }
            if (sum === 0 || sum === len) {
                return true;
            }
        }
        return false;
    }
    isThreefoldRepetition() {
        return this._getPositionCount(this._hash) >= 3;
    }
    isDrawByFiftyMoves() {
        return this._halfMoves >= 100; // 50 moves per side = 100 half moves
    }
    isDraw() {
        return (this.isDrawByFiftyMoves() ||
            this.isStalemate() ||
            this.isInsufficientMaterial() ||
            this.isThreefoldRepetition());
    }
    isGameOver() {
        return this.isCheckmate() || this.isDraw();
    }
    moves({ verbose = false, square = undefined, piece = undefined, } = {}) {
        const moves = this._moves({ square, piece });
        if (verbose) {
            return moves.map((move) => new Move(this, move));
        }
        else {
            return moves.map((move) => this._moveToSan(move, moves));
        }
    }
    _moves({ legal = true, piece = undefined, square = undefined, } = {}) {
        const forSquare = square ? square.toLowerCase() : undefined;
        const forPiece = piece?.toLowerCase();
        const moves = [];
        const us = this._turn;
        const them = swapColor(us);
        let firstSquare = Ox88.a8;
        let lastSquare = Ox88.h1;
        let singleSquare = false;
        // are we generating moves for a single square?
        if (forSquare) {
            // illegal square, return empty moves
            if (!(forSquare in Ox88)) {
                return [];
            }
            else {
                firstSquare = lastSquare = Ox88[forSquare];
                singleSquare = true;
            }
        }
        for (let from = firstSquare; from <= lastSquare; from++) {
            // did we run off the end of the board
            if (from & 0x88) {
                from += 7;
                continue;
            }
            // empty square or opponent, skip
            if (!this._board[from] || this._board[from].color === them) {
                continue;
            }
            const { type } = this._board[from];
            let to;
            if (type === PAWN) {
                if (forPiece && forPiece !== type)
                    continue;
                // single square, non-capturing
                to = from + PAWN_OFFSETS[us][0];
                if (!this._board[to]) {
                    addMove(moves, us, from, to, PAWN);
                    // double square
                    to = from + PAWN_OFFSETS[us][1];
                    if (SECOND_RANK[us] === rank(from) && !this._board[to]) {
                        addMove(moves, us, from, to, PAWN, undefined, BITS.BIG_PAWN);
                    }
                }
                // pawn captures
                for (let j = 2; j < 4; j++) {
                    to = from + PAWN_OFFSETS[us][j];
                    if (to & 0x88)
                        continue;
                    if (this._board[to]?.color === them) {
                        addMove(moves, us, from, to, PAWN, this._board[to].type, BITS.CAPTURE);
                    }
                    else if (to === this._epSquare) {
                        addMove(moves, us, from, to, PAWN, PAWN, BITS.EP_CAPTURE);
                    }
                }
            }
            else {
                if (forPiece && forPiece !== type)
                    continue;
                for (let j = 0, len = PIECE_OFFSETS[type].length; j < len; j++) {
                    const offset = PIECE_OFFSETS[type][j];
                    to = from;
                    while (true) {
                        to += offset;
                        if (to & 0x88)
                            break;
                        if (!this._board[to]) {
                            addMove(moves, us, from, to, type);
                        }
                        else {
                            // own color, stop loop
                            if (this._board[to].color === us)
                                break;
                            addMove(moves, us, from, to, type, this._board[to].type, BITS.CAPTURE);
                            break;
                        }
                        /* break, if knight or king */
                        if (type === KNIGHT || type === KING)
                            break;
                    }
                }
            }
        }
        /*
         * check for castling if we're:
         *   a) generating all moves, or
         *   b) doing single square move generation on the king's square
         */
        if (forPiece === undefined || forPiece === KING) {
            if (!singleSquare || lastSquare === this._kings[us]) {
                // king-side castling
                if (this._castling[us] & BITS.KSIDE_CASTLE) {
                    const castlingFrom = this._kings[us];
                    const castlingTo = castlingFrom + 2;
                    if (!this._board[castlingFrom + 1] &&
                        !this._board[castlingTo] &&
                        !this._attacked(them, this._kings[us]) &&
                        !this._attacked(them, castlingFrom + 1) &&
                        !this._attacked(them, castlingTo)) {
                        addMove(moves, us, this._kings[us], castlingTo, KING, undefined, BITS.KSIDE_CASTLE);
                    }
                }
                // queen-side castling
                if (this._castling[us] & BITS.QSIDE_CASTLE) {
                    const castlingFrom = this._kings[us];
                    const castlingTo = castlingFrom - 2;
                    if (!this._board[castlingFrom - 1] &&
                        !this._board[castlingFrom - 2] &&
                        !this._board[castlingFrom - 3] &&
                        !this._attacked(them, this._kings[us]) &&
                        !this._attacked(them, castlingFrom - 1) &&
                        !this._attacked(them, castlingTo)) {
                        addMove(moves, us, this._kings[us], castlingTo, KING, undefined, BITS.QSIDE_CASTLE);
                    }
                }
            }
        }
        /*
         * return all pseudo-legal moves (this includes moves that allow the king
         * to be captured)
         */
        if (!legal || this._kings[us] === -1) {
            return moves;
        }
        // filter out illegal moves
        const legalMoves = [];
        for (let i = 0, len = moves.length; i < len; i++) {
            this._makeMove(moves[i]);
            if (!this._isKingAttacked(us)) {
                legalMoves.push(moves[i]);
            }
            this._undoMove();
        }
        return legalMoves;
    }
    move(move, { strict = false } = {}) {
        /*
         * The move function can be called with in the following parameters:
         *
         * .move('Nxb7')       <- argument is a case-sensitive SAN string
         *
         * .move({ from: 'h7', <- argument is a move object
         *         to :'h8',
         *         promotion: 'q' })
         *
         *
         * An optional strict argument may be supplied to tell chess.js to
         * strictly follow the SAN specification.
         */
        let moveObj = null;
        if (typeof move === 'string') {
            moveObj = this._moveFromSan(move, strict);
        }
        else if (move === null) {
            moveObj = this._moveFromSan(SAN_NULLMOVE, strict);
        }
        else if (typeof move === 'object') {
            const moves = this._moves();
            // convert the pretty move object to an ugly move object
            for (let i = 0, len = moves.length; i < len; i++) {
                if (move.from === algebraic(moves[i].from) &&
                    move.to === algebraic(moves[i].to) &&
                    (!('promotion' in moves[i]) || move.promotion === moves[i].promotion)) {
                    moveObj = moves[i];
                    break;
                }
            }
        }
        // failed to find move
        if (!moveObj) {
            if (typeof move === 'string') {
                throw new Error(`Invalid move: ${move}`);
            }
            else {
                throw new Error(`Invalid move: ${JSON.stringify(move)}`);
            }
        }
        //disallow null moves when in check
        if (this.isCheck() && moveObj.flags & BITS.NULL_MOVE) {
            throw new Error('Null move not allowed when in check');
        }
        /*
         * need to make a copy of move because we can't generate SAN after the move
         * is made
         */
        const prettyMove = new Move(this, moveObj);
        this._makeMove(moveObj);
        this._incPositionCount();
        return prettyMove;
    }
    _push(move) {
        this._history.push({
            move,
            kings: { b: this._kings.b, w: this._kings.w },
            turn: this._turn,
            castling: { b: this._castling.b, w: this._castling.w },
            epSquare: this._epSquare,
            halfMoves: this._halfMoves,
            moveNumber: this._moveNumber,
        });
    }
    _movePiece(from, to) {
        this._hash ^= this._pieceKey(from);
        this._board[to] = this._board[from];
        delete this._board[from];
        this._hash ^= this._pieceKey(to);
    }
    _makeMove(move) {
        const us = this._turn;
        const them = swapColor(us);
        this._push(move);
        if (move.flags & BITS.NULL_MOVE) {
            if (us === BLACK) {
                this._moveNumber++;
            }
            this._halfMoves++;
            this._turn = them;
            this._epSquare = EMPTY;
            return;
        }
        this._hash ^= this._epKey();
        this._hash ^= this._castlingKey();
        if (move.captured) {
            this._hash ^= this._pieceKey(move.to);
        }
        this._movePiece(move.from, move.to);
        // if ep capture, remove the captured pawn
        if (move.flags & BITS.EP_CAPTURE) {
            if (this._turn === BLACK) {
                this._clear(move.to - 16);
            }
            else {
                this._clear(move.to + 16);
            }
        }
        // if pawn promotion, replace with new piece
        if (move.promotion) {
            this._clear(move.to);
            this._set(move.to, { type: move.promotion, color: us });
        }
        // if we moved the king
        if (this._board[move.to].type === KING) {
            this._kings[us] = move.to;
            // if we castled, move the rook next to the king
            if (move.flags & BITS.KSIDE_CASTLE) {
                const castlingTo = move.to - 1;
                const castlingFrom = move.to + 1;
                this._movePiece(castlingFrom, castlingTo);
            }
            else if (move.flags & BITS.QSIDE_CASTLE) {
                const castlingTo = move.to + 1;
                const castlingFrom = move.to - 2;
                this._movePiece(castlingFrom, castlingTo);
            }
            // turn off castling
            this._castling[us] = 0;
        }
        // turn off castling if we move a rook
        if (this._castling[us]) {
            for (let i = 0, len = ROOKS[us].length; i < len; i++) {
                if (move.from === ROOKS[us][i].square &&
                    this._castling[us] & ROOKS[us][i].flag) {
                    this._castling[us] ^= ROOKS[us][i].flag;
                    break;
                }
            }
        }
        // turn off castling if we capture a rook
        if (this._castling[them]) {
            for (let i = 0, len = ROOKS[them].length; i < len; i++) {
                if (move.to === ROOKS[them][i].square &&
                    this._castling[them] & ROOKS[them][i].flag) {
                    this._castling[them] ^= ROOKS[them][i].flag;
                    break;
                }
            }
        }
        this._hash ^= this._castlingKey();
        // if big pawn move, update the en passant square
        if (move.flags & BITS.BIG_PAWN) {
            let epSquare;
            if (us === BLACK) {
                epSquare = move.to - 16;
            }
            else {
                epSquare = move.to + 16;
            }
            if ((!((move.to - 1) & 0x88) &&
                this._board[move.to - 1]?.type === PAWN &&
                this._board[move.to - 1]?.color === them) ||
                (!((move.to + 1) & 0x88) &&
                    this._board[move.to + 1]?.type === PAWN &&
                    this._board[move.to + 1]?.color === them)) {
                this._epSquare = epSquare;
                this._hash ^= this._epKey();
            }
            else {
                this._epSquare = EMPTY;
            }
        }
        else {
            this._epSquare = EMPTY;
        }
        // reset the 50 move counter if a pawn is moved or a piece is captured
        if (move.piece === PAWN) {
            this._halfMoves = 0;
        }
        else if (move.flags & (BITS.CAPTURE | BITS.EP_CAPTURE)) {
            this._halfMoves = 0;
        }
        else {
            this._halfMoves++;
        }
        if (us === BLACK) {
            this._moveNumber++;
        }
        this._turn = them;
        this._hash ^= SIDE_KEY;
    }
    undo() {
        const hash = this._hash;
        const move = this._undoMove();
        if (move) {
            const prettyMove = new Move(this, move);
            this._decPositionCount(hash);
            return prettyMove;
        }
        return null;
    }
    _undoMove() {
        const old = this._history.pop();
        if (old === undefined) {
            return null;
        }
        this._hash ^= this._epKey();
        this._hash ^= this._castlingKey();
        const move = old.move;
        this._kings = old.kings;
        this._turn = old.turn;
        this._castling = old.castling;
        this._epSquare = old.epSquare;
        this._halfMoves = old.halfMoves;
        this._moveNumber = old.moveNumber;
        this._hash ^= this._epKey();
        this._hash ^= this._castlingKey();
        this._hash ^= SIDE_KEY;
        const us = this._turn;
        const them = swapColor(us);
        if (move.flags & BITS.NULL_MOVE) {
            return move;
        }
        this._movePiece(move.to, move.from);
        // to undo any promotions
        if (move.piece) {
            this._clear(move.from);
            this._set(move.from, { type: move.piece, color: us });
        }
        if (move.captured) {
            if (move.flags & BITS.EP_CAPTURE) {
                // en passant capture
                let index;
                if (us === BLACK) {
                    index = move.to - 16;
                }
                else {
                    index = move.to + 16;
                }
                this._set(index, { type: PAWN, color: them });
            }
            else {
                // regular capture
                this._set(move.to, { type: move.captured, color: them });
            }
        }
        if (move.flags & (BITS.KSIDE_CASTLE | BITS.QSIDE_CASTLE)) {
            let castlingTo, castlingFrom;
            if (move.flags & BITS.KSIDE_CASTLE) {
                castlingTo = move.to + 1;
                castlingFrom = move.to - 1;
            }
            else {
                castlingTo = move.to - 2;
                castlingFrom = move.to + 1;
            }
            this._movePiece(castlingFrom, castlingTo);
        }
        return move;
    }
    pgn({ newline = '\n', maxWidth = 0, } = {}) {
        /*
         * using the specification from http://www.chessclub.com/help/PGN-spec
         * example for html usage: .pgn({ max_width: 72, newline_char: "<br />" })
         */
        const result = [];
        let headerExists = false;
        /* add the PGN header information */
        for (const i in this._header) {
            /*
             * TODO: order of enumerated properties in header object is not
             * guaranteed, see ECMA-262 spec (section 12.6.4)
             *
             * By using HEADER_TEMPLATE, the order of tags should be preserved; we
             * do have to check for null placeholders, though, and omit them
             */
            const headerTag = this._header[i];
            if (headerTag)
                result.push(`[${i} "${this._header[i]}"]` + newline);
            headerExists = true;
        }
        if (headerExists && this._history.length) {
            result.push(newline);
        }
        const appendComment = (moveString) => {
            const comment = this._comments[this.fen()];
            if (typeof comment !== 'undefined') {
                const delimiter = moveString.length > 0 ? ' ' : '';
                moveString = `${moveString}${delimiter}{${comment}}`;
            }
            return moveString;
        };
        // pop all of history onto reversed_history
        const reversedHistory = [];
        while (this._history.length > 0) {
            reversedHistory.push(this._undoMove());
        }
        const moves = [];
        let moveString = '';
        // special case of a commented starting position with no moves
        if (reversedHistory.length === 0) {
            moves.push(appendComment(''));
        }
        // build the list of moves.  a move_string looks like: "3. e3 e6"
        while (reversedHistory.length > 0) {
            moveString = appendComment(moveString);
            const move = reversedHistory.pop();
            // make TypeScript stop complaining about move being undefined
            if (!move) {
                break;
            }
            // if the position started with black to move, start PGN with #. ...
            if (!this._history.length && move.color === 'b') {
                const prefix = `${this._moveNumber}. ...`;
                // is there a comment preceding the first move?
                moveString = moveString ? `${moveString} ${prefix}` : prefix;
            }
            else if (move.color === 'w') {
                // store the previous generated move_string if we have one
                if (moveString.length) {
                    moves.push(moveString);
                }
                moveString = this._moveNumber + '.';
            }
            moveString =
                moveString + ' ' + this._moveToSan(move, this._moves({ legal: true }));
            this._makeMove(move);
        }
        // are there any other leftover moves?
        if (moveString.length) {
            moves.push(appendComment(moveString));
        }
        // is there a result? (there ALWAYS has to be a result according to spec; see Seven Tag Roster)
        moves.push(this._header.Result || '*');
        /*
         * history should be back to what it was before we started generating PGN,
         * so join together moves
         */
        if (maxWidth === 0) {
            return result.join('') + moves.join(' ');
        }
        // TODO (jah): huh?
        const strip = function () {
            if (result.length > 0 && result[result.length - 1] === ' ') {
                result.pop();
                return true;
            }
            return false;
        };
        // NB: this does not preserve comment whitespace.
        const wrapComment = function (width, move) {
            for (const token of move.split(' ')) {
                if (!token) {
                    continue;
                }
                if (width + token.length > maxWidth) {
                    while (strip()) {
                        width--;
                    }
                    result.push(newline);
                    width = 0;
                }
                result.push(token);
                width += token.length;
                result.push(' ');
                width++;
            }
            if (strip()) {
                width--;
            }
            return width;
        };
        // wrap the PGN output at max_width
        let currentWidth = 0;
        for (let i = 0; i < moves.length; i++) {
            if (currentWidth + moves[i].length > maxWidth) {
                if (moves[i].includes('{')) {
                    currentWidth = wrapComment(currentWidth, moves[i]);
                    continue;
                }
            }
            // if the current move will push past max_width
            if (currentWidth + moves[i].length > maxWidth && i !== 0) {
                // don't end the line with whitespace
                if (result[result.length - 1] === ' ') {
                    result.pop();
                }
                result.push(newline);
                currentWidth = 0;
            }
            else if (i !== 0) {
                result.push(' ');
                currentWidth++;
            }
            result.push(moves[i]);
            currentWidth += moves[i].length;
        }
        return result.join('');
    }
    /**
     * @deprecated Use `setHeader` and `getHeaders` instead. This method will return null header tags (which is not what you want)
     */
    header(...args) {
        for (let i = 0; i < args.length; i += 2) {
            if (typeof args[i] === 'string' && typeof args[i + 1] === 'string') {
                this._header[args[i]] = args[i + 1];
            }
        }
        return this._header;
    }
    // TODO: value validation per spec
    setHeader(key, value) {
        this._header[key] = value ?? SEVEN_TAG_ROSTER[key] ?? null;
        return this.getHeaders();
    }
    removeHeader(key) {
        if (key in this._header) {
            this._header[key] = SEVEN_TAG_ROSTER[key] || null;
            return true;
        }
        return false;
    }
    // return only non-null headers (omit placemarker nulls)
    getHeaders() {
        const nonNullHeaders = {};
        for (const [key, value] of Object.entries(this._header)) {
            if (value !== null) {
                nonNullHeaders[key] = value;
            }
        }
        return nonNullHeaders;
    }
    loadPgn(pgn, { strict = false, newlineChar = '\r?\n', } = {}) {
        // If newlineChar is not the default, replace all instances with \n
        if (newlineChar !== '\r?\n') {
            pgn = pgn.replace(new RegExp(newlineChar, 'g'), '\n');
        }
        const parsedPgn = peg$parse(pgn);
        // Put the board in the starting position
        this.reset();
        // parse PGN header
        const headers = parsedPgn.headers;
        let fen = '';
        for (const key in headers) {
            // check to see user is including fen (possibly with wrong tag case)
            if (key.toLowerCase() === 'fen') {
                fen = headers[key];
            }
            this.header(key, headers[key]);
        }
        /*
         * the permissive parser should attempt to load a fen tag, even if it's the
         * wrong case and doesn't include a corresponding [SetUp "1"] tag
         */
        if (!strict) {
            if (fen) {
                this.load(fen, { preserveHeaders: true });
            }
        }
        else {
            /*
             * strict parser - load the starting position indicated by [Setup '1']
             * and [FEN position]
             */
            if (headers['SetUp'] === '1') {
                if (!('FEN' in headers)) {
                    throw new Error('Invalid PGN: FEN tag must be supplied with SetUp tag');
                }
                // don't clear the headers when loading
                this.load(headers['FEN'], { preserveHeaders: true });
            }
        }
        let node = parsedPgn.root;
        while (node) {
            if (node.move) {
                const move = this._moveFromSan(node.move, strict);
                if (move == null) {
                    throw new Error(`Invalid move in PGN: ${node.move}`);
                }
                else {
                    this._makeMove(move);
                    this._incPositionCount();
                }
            }
            if (node.comment !== undefined) {
                this._comments[this.fen()] = node.comment;
            }
            node = node.variations[0];
        }
        /*
         * Per section 8.2.6 of the PGN spec, the Result tag pair must match match
         * the termination marker. Only do this when headers are present, but the
         * result tag is missing
         */
        const result = parsedPgn.result;
        if (result &&
            Object.keys(this._header).length &&
            this._header['Result'] !== result) {
            this.setHeader('Result', result);
        }
    }
    /*
     * Convert a move from 0x88 coordinates to Standard Algebraic Notation
     * (SAN)
     *
     * @param {boolean} strict Use the strict SAN parser. It will throw errors
     * on overly disambiguated moves (see below):
     *
     * r1bqkbnr/ppp2ppp/2n5/1B1pP3/4P3/8/PPPP2PP/RNBQK1NR b KQkq - 2 4
     * 4. ... Nge7 is overly disambiguated because the knight on c6 is pinned
     * 4. ... Ne7 is technically the valid SAN
     */
    _moveToSan(move, moves) {
        let output = '';
        if (move.flags & BITS.KSIDE_CASTLE) {
            output = 'O-O';
        }
        else if (move.flags & BITS.QSIDE_CASTLE) {
            output = 'O-O-O';
        }
        else if (move.flags & BITS.NULL_MOVE) {
            return SAN_NULLMOVE;
        }
        else {
            if (move.piece !== PAWN) {
                const disambiguator = getDisambiguator(move, moves);
                output += move.piece.toUpperCase() + disambiguator;
            }
            if (move.flags & (BITS.CAPTURE | BITS.EP_CAPTURE)) {
                if (move.piece === PAWN) {
                    output += algebraic(move.from)[0];
                }
                output += 'x';
            }
            output += algebraic(move.to);
            if (move.promotion) {
                output += '=' + move.promotion.toUpperCase();
            }
        }
        this._makeMove(move);
        if (this.isCheck()) {
            if (this.isCheckmate()) {
                output += '#';
            }
            else {
                output += '+';
            }
        }
        this._undoMove();
        return output;
    }
    // convert a move from Standard Algebraic Notation (SAN) to 0x88 coordinates
    _moveFromSan(move, strict = false) {
        // strip off any move decorations: e.g Nf3+?! becomes Nf3
        let cleanMove = strippedSan(move);
        if (!strict) {
            if (cleanMove === '0-0') {
                cleanMove = 'O-O';
            }
            else if (cleanMove === '0-0-0') {
                cleanMove = 'O-O-O';
            }
        }
        //first implementation of null with a dummy move (black king moves from a8 to a8), maybe this can be implemented better
        if (cleanMove == SAN_NULLMOVE) {
            const res = {
                color: this._turn,
                from: 0,
                to: 0,
                piece: 'k',
                flags: BITS.NULL_MOVE,
            };
            return res;
        }
        let pieceType = inferPieceType(cleanMove);
        let moves = this._moves({ legal: true, piece: pieceType });
        // strict parser
        for (let i = 0, len = moves.length; i < len; i++) {
            if (cleanMove === strippedSan(this._moveToSan(moves[i], moves))) {
                return moves[i];
            }
        }
        // the strict parser failed
        if (strict) {
            return null;
        }
        let piece = undefined;
        let matches = undefined;
        let from = undefined;
        let to = undefined;
        let promotion = undefined;
        /*
         * The default permissive (non-strict) parser allows the user to parse
         * non-standard chess notations. This parser is only run after the strict
         * Standard Algebraic Notation (SAN) parser has failed.
         *
         * When running the permissive parser, we'll run a regex to grab the piece, the
         * to/from square, and an optional promotion piece. This regex will
         * parse common non-standard notation like: Pe2-e4, Rc1c4, Qf3xf7,
         * f7f8q, b1c3
         *
         * NOTE: Some positions and moves may be ambiguous when using the permissive
         * parser. For example, in this position: 6k1/8/8/B7/8/8/8/BN4K1 w - - 0 1,
         * the move b1c3 may be interpreted as Nc3 or B1c3 (a disambiguated bishop
         * move). In these cases, the permissive parser will default to the most
         * basic interpretation (which is b1c3 parsing to Nc3).
         */
        let overlyDisambiguated = false;
        matches = cleanMove.match(/([pnbrqkPNBRQK])?([a-h][1-8])x?-?([a-h][1-8])([qrbnQRBN])?/);
        if (matches) {
            piece = matches[1];
            from = matches[2];
            to = matches[3];
            promotion = matches[4];
            if (from.length == 1) {
                overlyDisambiguated = true;
            }
        }
        else {
            /*
             * The [a-h]?[1-8]? portion of the regex below handles moves that may be
             * overly disambiguated (e.g. Nge7 is unnecessary and non-standard when
             * there is one legal knight move to e7). In this case, the value of
             * 'from' variable will be a rank or file, not a square.
             */
            matches = cleanMove.match(/([pnbrqkPNBRQK])?([a-h]?[1-8]?)x?-?([a-h][1-8])([qrbnQRBN])?/);
            if (matches) {
                piece = matches[1];
                from = matches[2];
                to = matches[3];
                promotion = matches[4];
                if (from.length == 1) {
                    overlyDisambiguated = true;
                }
            }
        }
        pieceType = inferPieceType(cleanMove);
        moves = this._moves({
            legal: true,
            piece: piece ? piece : pieceType,
        });
        if (!to) {
            return null;
        }
        for (let i = 0, len = moves.length; i < len; i++) {
            if (!from) {
                // if there is no from square, it could be just 'x' missing from a capture
                if (cleanMove ===
                    strippedSan(this._moveToSan(moves[i], moves)).replace('x', '')) {
                    return moves[i];
                }
                // hand-compare move properties with the results from our permissive regex
            }
            else if ((!piece || piece.toLowerCase() == moves[i].piece) &&
                Ox88[from] == moves[i].from &&
                Ox88[to] == moves[i].to &&
                (!promotion || promotion.toLowerCase() == moves[i].promotion)) {
                return moves[i];
            }
            else if (overlyDisambiguated) {
                /*
                 * SPECIAL CASE: we parsed a move string that may have an unneeded
                 * rank/file disambiguator (e.g. Nge7).  The 'from' variable will
                 */
                const square = algebraic(moves[i].from);
                if ((!piece || piece.toLowerCase() == moves[i].piece) &&
                    Ox88[to] == moves[i].to &&
                    (from == square[0] || from == square[1]) &&
                    (!promotion || promotion.toLowerCase() == moves[i].promotion)) {
                    return moves[i];
                }
            }
        }
        return null;
    }
    ascii() {
        let s = '   +------------------------+\n';
        for (let i = Ox88.a8; i <= Ox88.h1; i++) {
            // display the rank
            if (file(i) === 0) {
                s += ' ' + '87654321'[rank(i)] + ' |';
            }
            if (this._board[i]) {
                const piece = this._board[i].type;
                const color = this._board[i].color;
                const symbol = color === WHITE ? piece.toUpperCase() : piece.toLowerCase();
                s += ' ' + symbol + ' ';
            }
            else {
                s += ' . ';
            }
            if ((i + 1) & 0x88) {
                s += '|\n';
                i += 8;
            }
        }
        s += '   +------------------------+\n';
        s += '     a  b  c  d  e  f  g  h';
        return s;
    }
    perft(depth) {
        const moves = this._moves({ legal: false });
        let nodes = 0;
        const color = this._turn;
        for (let i = 0, len = moves.length; i < len; i++) {
            this._makeMove(moves[i]);
            if (!this._isKingAttacked(color)) {
                if (depth - 1 > 0) {
                    nodes += this.perft(depth - 1);
                }
                else {
                    nodes++;
                }
            }
            this._undoMove();
        }
        return nodes;
    }
    setTurn(color) {
        if (this._turn == color) {
            return false;
        }
        this.move('--');
        return true;
    }
    turn() {
        return this._turn;
    }
    board() {
        const output = [];
        let row = [];
        for (let i = Ox88.a8; i <= Ox88.h1; i++) {
            if (this._board[i] == null) {
                row.push(null);
            }
            else {
                row.push({
                    square: algebraic(i),
                    type: this._board[i].type,
                    color: this._board[i].color,
                });
            }
            if ((i + 1) & 0x88) {
                output.push(row);
                row = [];
                i += 8;
            }
        }
        return output;
    }
    squareColor(square) {
        if (square in Ox88) {
            const sq = Ox88[square];
            return (rank(sq) + file(sq)) % 2 === 0 ? 'light' : 'dark';
        }
        return null;
    }
    history({ verbose = false } = {}) {
        const reversedHistory = [];
        const moveHistory = [];
        while (this._history.length > 0) {
            reversedHistory.push(this._undoMove());
        }
        while (true) {
            const move = reversedHistory.pop();
            if (!move) {
                break;
            }
            if (verbose) {
                moveHistory.push(new Move(this, move));
            }
            else {
                moveHistory.push(this._moveToSan(move, this._moves()));
            }
            this._makeMove(move);
        }
        return moveHistory;
    }
    /*
     * Keeps track of position occurrence counts for the purpose of repetition
     * checking. Old positions are removed from the map if their counts are reduced to 0.
     */
    _getPositionCount(hash) {
        return this._positionCount.get(hash) ?? 0;
    }
    _incPositionCount() {
        this._positionCount.set(this._hash, (this._positionCount.get(this._hash) ?? 0) + 1);
    }
    _decPositionCount(hash) {
        const currentCount = this._positionCount.get(hash) ?? 0;
        if (currentCount === 1) {
            this._positionCount.delete(hash);
        }
        else {
            this._positionCount.set(hash, currentCount - 1);
        }
    }
    _pruneComments() {
        const reversedHistory = [];
        const currentComments = {};
        const copyComment = (fen) => {
            if (fen in this._comments) {
                currentComments[fen] = this._comments[fen];
            }
        };
        while (this._history.length > 0) {
            reversedHistory.push(this._undoMove());
        }
        copyComment(this.fen());
        while (true) {
            const move = reversedHistory.pop();
            if (!move) {
                break;
            }
            this._makeMove(move);
            copyComment(this.fen());
        }
        this._comments = currentComments;
    }
    getComment() {
        return this._comments[this.fen()];
    }
    setComment(comment) {
        this._comments[this.fen()] = comment.replace('{', '[').replace('}', ']');
    }
    /**
     * @deprecated Renamed to `removeComment` for consistency
     */
    deleteComment() {
        return this.removeComment();
    }
    removeComment() {
        const comment = this._comments[this.fen()];
        delete this._comments[this.fen()];
        return comment;
    }
    getComments() {
        this._pruneComments();
        return Object.keys(this._comments).map((fen) => {
            return { fen: fen, comment: this._comments[fen] };
        });
    }
    /**
     * @deprecated Renamed to `removeComments` for consistency
     */
    deleteComments() {
        return this.removeComments();
    }
    removeComments() {
        this._pruneComments();
        return Object.keys(this._comments).map((fen) => {
            const comment = this._comments[fen];
            delete this._comments[fen];
            return { fen: fen, comment: comment };
        });
    }
    setCastlingRights(color, rights) {
        for (const side of [KING, QUEEN]) {
            if (rights[side] !== undefined) {
                if (rights[side]) {
                    this._castling[color] |= SIDES[side];
                }
                else {
                    this._castling[color] &= ~SIDES[side];
                }
            }
        }
        this._updateCastlingRights();
        const result = this.getCastlingRights(color);
        return ((rights[KING] === undefined || rights[KING] === result[KING]) &&
            (rights[QUEEN] === undefined || rights[QUEEN] === result[QUEEN]));
    }
    getCastlingRights(color) {
        return {
            [KING]: (this._castling[color] & SIDES[KING]) !== 0,
            [QUEEN]: (this._castling[color] & SIDES[QUEEN]) !== 0,
        };
    }
    moveNumber() {
        return this._moveNumber;
    }
}




  const VAL = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
  function evaluate(g) {                       // from the side to move
    let score = 0;
    for (let i = 0; i < 120; i++) {
      if (i & 0x88) { i += 7; continue; }
      const p = g._board[i];
      if (!p) continue;
      const file = i & 15, rank = p.color === 'w' ? 7 - (i >> 4) : i >> 4;   // 0 = own back rank
      const centre = 6 - Math.abs(3.5 - file) - Math.abs(3.5 - rank);
      let v = VAL[p.type];
      if (p.type === 'p') v += rank * 8 + (file > 1 && file < 6 ? rank * 4 : 0);
      else if (p.type === 'n' || p.type === 'b') v += centre * 8 - (rank === 0 ? 15 : 0);
      else if (p.type === 'q') v += centre * 2;
      else if (p.type === 'k') v += rank === 0 && (file < 3 || file > 5) ? 30 : -rank * 5;
      score += p.color === g._turn ? v : -v;
    }
    return score;
  }
  const order = m => m.captured ? 10 * VAL[m.captured] - VAL[m.piece] + 1000 : m.promotion ? 900 : 0;

  function search(g, depth, alpha, beta, ply) {
    const quiet = depth <= 0;
    const inCheck = g._isKingAttacked(g._turn);
    if (quiet && !(inCheck && ply < 6)) {      // settle captures before judging
      const stand = evaluate(g);
      if (stand >= beta || ply > 8) return stand;
      if (stand > alpha) alpha = stand;
    }
    let moves = g._moves({ legal: true });
    if (!moves.length) return inCheck ? -10000 + ply : 0;
    if (quiet && !inCheck) moves = moves.filter(m => m.captured || m.promotion);
    moves.sort((a, b) => order(b) - order(a));
    for (const m of moves) {
      g._makeMove(m);
      const score = -search(g, depth - 1, -beta, -alpha, ply + 1);
      g._undoMove();
      if (score >= beta) return score;
      if (score > alpha) alpha = score;
    }
    return alpha;
  }

  // every legal move with its score, best first
  function analyze(fen) {
    const g = new Chess(fen);
    const moves = g.moves({ verbose: true }).map(v => {
      g.move(v.san);
      const score = g.isCheckmate() ? 10000 : g.isStalemate() || g.isInsufficientMaterial() ? 0
        : -search(g, 3, -20000, 20000, 1);
      g.undo();
      return { uci: v.from + v.to + (v.promotion || ''), san: v.san, score };
    });
    moves.sort((a, b) => b.score - a.score);
    return { moves };
  }

  return { Chess, analyze };
}

/* ---------- YOUR SOUNDS AND IMAGES ---------- */
function assets() {
  return {
 "sounds": {
  "move": "data:audio/mpeg;base64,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eBl0/Q3PVKDlxoXRoSodoNRKPQMBXkDTl0A5sZ0U1d90//uUZBuMwqwfvwN6MtBZw9fQb0loCohPAmxpg8E3ieFNrCVYnlV4Rdnes8mHClQkgcU7tmfxn10EWN5cpWYeGL7utlK+hGJgYhMnADCeI9xaNIAjClA1AeOJpTOow8UnM83jCWgwpMzDszRouCYqQbcoQnkJLN0ZoWx0wQ4eHQd10lL5qLy6ygIpVN0N9SvdxunJwdZ9ssa2xDyzwADHLHgIRggRDAz4I5pwQGDOCzUhDMoDQrSKmELDshwo4JChqDopANENV+Mgy0yaKz7IJJS+Th3qyUVFMqjp7qVHw8dXf/f1/Ff9VSNVy/nG9P0+oAiXXaClkFr0yRw6Z+6TNQAEEhYGCmU6m1ZGOIoURDQSlOyQBM90EqXpf8kBLsHjyFhyZz+NQfU62Q57a79vI3E6b9ELMRTd/c/+1Pp9SgIhJNtuKhU5VSuQYICaXk7QhwVzWOYrll8iR6UOTyiFVY0oUBd4dw0r4auYStrsLbM6nQrXf9f/V///iwwCbFp6//uURCCI4eEPRLkvGHRGAnewZ1kkRGwA8OCMYoEJj5rEMIqQYnVifnIGwNjGOCmMacNlXOoxHgi8zIbOR8MINmo75EgEci+pdFYJqapYF+s+zlS6NV5brKrGZaCgR3/53GwWXoUQGFuSxLBEeYerM2ut6bPex3t7LftZ+6SRo6v/I2p49X2p/rIrBRIDrG0FMGAh+FVQdRIUaqqeIR3w5rFNS5nwrCXRlj153/XAQ/eJXHmmjyTopRZUKhpa3DlgYrEVRqoiAl41TzsH6Ng4KNVR1DDrqGBnKJEUsSeSCr+LgIrLJ4UKlkHuWFxkCiIj8i4JEVPiYkRJHuwAmctnite7JHvPfFRgBQpRJI1Wm6ATAojKJIDXGkTBxuA0+JWVfstUgKPGAVmsBNyqf4x+es1lv7DsYSCvIgsCTapVJICkoFIqIS0oRXCIXBEFiMwJkKjkSZIJhSdec04WEDgCKLPDMBNS3//8z//xZprHs7DPwKLP4saCoq33f4SFccii//uUZFqAoeULMAjBGYA7waXxCMYIBxw4jSSkxMEDh5CUxJmQDUVEsiDscpEQlEEwNiaWRu1CIgfDANAiKF2qlgIWARI9hJH/+aFGmmVsd4t+pD/9AVEhqsU//xYSAUKPiypMQU1FMy4xMDCqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq",
  "capture": "data:audio/mpeg;base64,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VVVVVVVVVVVVVVUzdAAhqxcVfTft//uURPcOAuVitYsmEvBPxkctPCMCS9Baxgywwsk0hZlJhhgJdgwfFR0wCQyYFR1yFJ4SBLIlLOLUSLUSfJZZEpcylUUxVDKSSylUUxVDKSSylUUxzOySXdkUxxPZJvKzGrE93bylY1YmrdvKVjViat28pWNWJq3bRSsaM2wAIasXFX037XYMHxUdMAkMmBUdchSeEgSyJSzi1Ei1EnyWWRKXMpVFMVQykkspVFMVQykkstKKY5nZJLuyKY5nZJvKzGrE93bylY1YmrdvKVjUpNW7eUrGpSat20UrGpVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//uURLMP8wgVrQMJMcJhwrVwYSY4QAABpAAAACAAADSAAAAEVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV",
  "brilliant": "data:audio/mpeg;base64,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"
 },
 "brilliant": "data:image/png;base64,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",
 "magnus": "data:image/png;base64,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",
 "sprite": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"0\" height=\"0\" style=\"position:absolute\" aria-hidden=\"true\">\n    <title>cm-chessboard pieces and markers sprite</title>\n    <desc>Chess pieces and markers for the cm-chessboard (https://shaack.com/projekte/cm-chessboard/).</desc>\n\n    <g id=\"wk\" stroke-linecap=\"round\" stroke-linejoin=\"round\" transform=\"translate(5.000000, 5.000000)\" stroke=\"#000000\"\n       stroke-width=\"1.5\">\n        <line x1=\"15\" y1=\"4.96764706\" x2=\"15\" y2=\"0\" id=\"Shape\"/>\n        <line x1=\"12.8571429\" y1=\"1.76470588\" x2=\"17.1428571\" y2=\"1.76470588\" id=\"Shape\"/>\n        <path d=\"M17.5714286,7.5 C17.5714286,7.5 16.7142857,5.29411765 15,5.29411765 C13.2857143,5.29411765 12.4285714,7.5 12.4285714,7.5 C11.1428571,10.1470588 15,16.7647059 15,16.7647059 C15,16.7647059 18.8571429,10.1470588 17.5714286,7.5 Z\"\n              id=\"Shape\" fill=\"#FFFFFF\"/>\n        <path d=\"M5.57142857,27.3529412 C10.2857143,30.4411765 18.8571429,30.4411765 23.5714286,27.3529412 L23.5714286,21.1764706 C23.5714286,21.1764706 31.2857143,17.2058824 28.7142857,11.9117647 C25.2857143,6.17647059 17.1428571,8.82352941 15,15.4411765 L15,18.5294118 L15,15.4411765 C12,8.82352941 3.85714286,6.17647059 1.28571429,11.9117647 C-1.28571429,17.2058824 5.57142857,20.7352941 5.57142857,20.7352941 L5.57142857,27.3529412 Z\"\n              id=\"Shape\" fill=\"#FFFFFF\"/>\n        <path d=\"M5.57142857,21.1764706 C10.2857143,18.5294118 18.8571429,18.5294118 23.5714286,21.1764706\" id=\"Shape\"\n              fill-opacity=\"0\" fill=\"#000000\"/>\n        <path d=\"M5.57142857,24.2647059 C10.2857143,21.6176471 18.8571429,21.6176471 23.5714286,24.2647059\" id=\"Shape\"\n              fill-opacity=\"0\" fill=\"#000000\" stroke-linecap=\"square\"/>\n        <path d=\"M5.57142857,27.3529412 C10.2857143,24.7058824 18.8571429,24.7058824 23.5714286,27.3529412\" id=\"Shape\"\n              fill-opacity=\"0\" fill=\"#000000\"/>\n    </g>\n    <g id=\"wq\" stroke-linecap=\"round\" stroke-linejoin=\"round\" transform=\"translate(4.000000, 5.000000)\" stroke=\"#000000\"\n       stroke-width=\"1.5\">\n        <path d=\"M3.45945946,6.2 C3.45945946,7.17833299 2.68503308,7.97142857 1.72972973,7.97142857 C0.774426379,7.97142857 0,7.17833299 0,6.2 C0,5.22166701 0.774426379,4.42857143 1.72972973,4.42857143 C2.68503308,4.42857143 3.45945946,5.22166701 3.45945946,6.2 Z\"\n              id=\"Shape\" fill=\"#FFFFFF\"/>\n        <path d=\"M17.7297297,2.21428571 C17.7297297,3.1926187 16.9553034,3.98571429 16,3.98571429 C15.0446966,3.98571429 14.2702703,3.1926187 14.2702703,2.21428571 C14.2702703,1.23595273 15.0446966,0.442857143 16,0.442857143 C16.9553034,0.442857143 17.7297297,1.23595273 17.7297297,2.21428571 Z\"\n              id=\"Shape\" fill=\"#FFFFFF\"/>\n        <path d=\"M32,6.2 C32,7.17833299 31.2255736,7.97142857 30.2702703,7.97142857 C29.3149669,7.97142857 28.5405405,7.17833299 28.5405405,6.2 C28.5405405,5.22166701 29.3149669,4.42857143 30.2702703,4.42857143 C31.2255736,4.42857143 32,5.22166701 32,6.2 Z\"\n              id=\"Shape\" fill=\"#FFFFFF\"/>\n        <path d=\"M10.3783784,3.1 C10.3783784,4.07833299 9.603952,4.87142857 8.64864865,4.87142857 C7.6933453,4.87142857 6.91891892,4.07833299 6.91891892,3.1 C6.91891892,2.12166701 7.6933453,1.32857143 8.64864865,1.32857143 C9.603952,1.32857143 10.3783784,2.12166701 10.3783784,3.1 Z\"\n              id=\"Shape\" fill=\"#FFFFFF\"/>\n        <path d=\"M25.0810811,3.54285714 C25.0810811,4.52119013 24.3066547,5.31428571 23.3513514,5.31428571 C22.396048,5.31428571 21.6216216,4.52119013 21.6216216,3.54285714 C21.6216216,2.56452416 22.396048,1.77142857 23.3513514,1.77142857 C24.3066547,1.77142857 25.0810811,2.56452416 25.0810811,3.54285714 Z\"\n              id=\"Shape\" fill=\"#FFFFFF\"/>\n        <path d=\"M4.32432432,18.6 C11.6756757,17.2714286 22.4864865,17.2714286 27.6756757,18.6 L29.4054054,7.97142857 L23.3513514,17.7142857 L23.3513514,5.31428571 L18.5945946,17.2714286 L16,3.98571429 L13.4054054,17.2714286 L8.64864865,4.87142857 L8.64864865,17.7142857 L2.59459459,7.97142857 L4.32432432,18.6 Z\"\n              id=\"Shape\" fill=\"#FFFFFF\"/>\n        <path d=\"M4.32432432,18.6 C4.32432432,20.3714286 5.62162162,20.3714286 6.48648649,22.1428571 C7.35135135,23.4714286 7.35135135,23.0285714 6.91891892,25.2428571 C5.62162162,26.1285714 5.62162162,27.4571429 5.62162162,27.4571429 C4.32432432,28.7857143 6.05405405,29.6714286 6.05405405,29.6714286 C11.6756757,30.5571429 20.3243243,30.5571429 25.9459459,29.6714286 C25.9459459,29.6714286 27.2432432,28.7857143 25.9459459,27.4571429 C25.9459459,27.4571429 26.3783784,26.1285714 25.0810811,25.2428571 C24.6486486,23.0285714 24.6486486,23.4714286 25.5135135,22.1428571 C26.3783784,20.3714286 27.6756757,20.3714286 27.6756757,18.6 C20.3243243,17.2714286 11.6756757,17.2714286 4.32432432,18.6 Z\"\n              id=\"Shape\" fill=\"#FFFFFF\"/>\n        <path d=\"M6.48648649,22.1428571 C9.51351351,21.2571429 22.4864865,21.2571429 25.5135135,22.1428571\" id=\"Shape\"/>\n        <path d=\"M6.91891892,25.2428571 C12.1081081,24.3571429 19.8918919,24.3571429 25.0810811,25.2428571\" id=\"Shape\"/>\n    </g>\n    <g id=\"wb\" stroke-linecap=\"round\" stroke-linejoin=\"round\" transform=\"translate(6.000000, 5.000000)\" stroke=\"#000000\"\n       stroke-width=\"1.5\">\n        <g id=\"Group\" fill=\"#FFFFFF\">\n            <path d=\"M2.54545455,27.3529412 C5.42181818,26.4970588 11.1236364,27.7323529 14,25.5882353 C16.8763636,27.7323529 22.5781818,26.4970588 25.4545455,27.3529412 C25.4545455,27.3529412 26.8545455,27.8294118 28,29.1176471 C27.4230303,29.9735294 26.6,29.9911765 25.4545455,29.5588235 C22.5781818,28.7029412 16.8763636,29.9647059 14,28.6764706 C11.1236364,29.9647059 5.42181818,28.7029412 2.54545455,29.5588235 C1.39660606,29.9911765 0.574424242,29.9735294 0,29.1176471 C1.14884848,27.4058824 2.54545455,27.3529412 2.54545455,27.3529412 Z\"\n                  id=\"Shape\"/>\n            <path d=\"M7.63636364,23.8235294 C9.75757576,26.0294118 18.2424242,26.0294118 20.3636364,23.8235294 C20.7878788,22.5 20.3636364,22.0588235 20.3636364,22.0588235 C20.3636364,19.8529412 18.2424242,18.5294118 18.2424242,18.5294118 C22.9090909,17.2058824 23.3333333,8.38235294 14,4.85294118 C4.66666667,8.38235294 5.09090909,17.2058824 9.75757576,18.5294118 C9.75757576,18.5294118 7.63636364,19.8529412 7.63636364,22.0588235 C7.63636364,22.0588235 7.21212121,22.5 7.63636364,23.8235294 Z\"\n                  id=\"Shape\"/>\n            <path d=\"M16.1212121,2.64705882 C16.1212121,3.86533401 15.1715131,4.85294118 14,4.85294118 C12.8284869,4.85294118 11.8787879,3.86533401 11.8787879,2.64705882 C11.8787879,1.42878364 12.8284869,0.441176471 14,0.441176471 C15.1715131,0.441176471 16.1212121,1.42878364 16.1212121,2.64705882 Z\"\n                  id=\"Shape\"/>\n        </g>\n        <path d=\"M9.75757576,18.5294118 L18.2424242,18.5294118 M7.63636364,22.0588235 L20.3636364,22.0588235 M14,9.26470588 L14,13.6764706 M11.8787879,11.4705882 L16.1212121,11.4705882\"\n              id=\"Shape\"/>\n    </g>\n    <g id=\"wn\" stroke-linecap=\"round\" stroke-linejoin=\"round\" transform=\"translate(6.000000, 6.000000)\"\n       stroke=\"#000000\">\n        <path d=\"M13.5757576,2.625 C22.4848485,3.5 27.5757576,9.625 27.1515152,28 L7.63636364,28 C7.63636364,20.125 16.1212121,22.3125 14.4242424,9.625\"\n              id=\"Shape\" stroke-width=\"1.5\" fill=\"#FFFFFF\"/>\n        <path d=\"M15.2727273,9.625 C15.5951515,12.17125 10.5636364,16.07375 8.48484848,17.5 C5.93939394,19.25 6.09212121,21.2975 4.24242424,21 C3.35830303,20.1775 5.43878788,18.34 4.24242424,18.375 C3.39393939,18.375 4.40363636,19.45125 3.39393939,20.125 C2.54545455,20.125 -0.00254545455,21 -1.90580876e-06,16.625 C-1.90580876e-06,14.875 5.09090909,6.125 5.09090909,6.125 C5.09090909,6.125 6.69454545,4.4625 6.78787879,3.0625 C6.16848485,2.19275 6.36363636,1.3125 6.36363636,0.4375 C7.21212121,-0.4375 8.90909091,2.625 8.90909091,2.625 L10.6060606,2.625 C10.6060606,2.625 11.2678788,0.882 12.7272727,0 C13.5757576,0 13.5757576,2.625 13.5757576,2.625\"\n              id=\"Shape\" stroke-width=\"1.5\" fill=\"#FFFFFF\"/>\n        <path d=\"M2.96969697,16.1875 C2.96969697,16.4291246 2.77975717,16.625 2.54545455,16.625 C2.31115192,16.625 2.12121212,16.4291246 2.12121212,16.1875 C2.12121212,15.9458754 2.31115192,15.75 2.54545455,15.75 C2.77975717,15.75 2.96969697,15.9458754 2.96969697,16.1875 Z\"\n              id=\"Shape\" stroke-width=\"1.5\" fill=\"#000000\"/>\n        <path d=\"M7.6363543,7.4375 C7.6363543,8.16235779 7.44641868,8.74997112 7.21212121,8.74997112 C6.97782375,8.74997112 6.78788812,8.16235779 6.78788812,7.4375 C6.78788812,6.71264221 6.97782375,6.12502888 7.21212121,6.12502888 C7.44641868,6.12502888 7.6363543,6.71264221 7.6363543,7.4375 L7.6363543,7.4375 Z\"\n              id=\"Shape\" stroke-width=\"1.499967\" fill=\"#000000\"\n              transform=\"translate(7.212121, 7.437500) rotate(30.000728) translate(-7.212121, -7.437500) \"/>\n    </g>\n    <g id=\"wr\" stroke-linecap=\"round\" stroke-linejoin=\"round\" transform=\"translate(9.000000, 8.000000)\" stroke=\"#000000\"\n       stroke-width=\"1.5\">\n        <polygon id=\"Shape\" fill=\"#FFFFFF\" points=\"0 26 22 26 22 23.4 0 23.4\"/>\n        <polygon id=\"Shape\" fill=\"#FFFFFF\"\n                 points=\"2.44444444 23.4 2.44444444 19.9333333 19.5555556 19.9333333 19.5555556 23.4\"/>\n        <polyline id=\"Shape\" fill=\"#FFFFFF\"\n                  points=\"1.62962963 4.33333333 1.62962963 0 4.88888889 0 4.88888889 1.73333333 8.96296296 1.73333333 8.96296296 0 13.037037 0 13.037037 1.73333333 17.1111111 1.73333333 17.1111111 0 20.3703704 0 20.3703704 4.33333333\"/>\n        <polyline id=\"Shape\" fill=\"#FFFFFF\"\n                  points=\"20.3703704 4.33333333 17.9259259 6.93333333 4.07407407 6.93333333 1.62962963 4.33333333\"/>\n        <polyline id=\"Shape\" fill=\"#FFFFFF\"\n                  points=\"17.9259259 6.93333333 17.9259259 17.7666667 4.07407407 17.7666667 4.07407407 6.93333333\"/>\n        <polyline id=\"Shape\" fill=\"#FFFFFF\"\n                  points=\"17.9259259 17.7666667 19.1481481 19.9333333 2.85185185 19.9333333 4.07407407 17.7666667\"/>\n        <line x1=\"1.62962963\" y1=\"4.33333333\" x2=\"20.3703704\" y2=\"4.33333333\" id=\"Shape\"/>\n    </g>\n    <g id=\"wp\" transform=\"translate(10.000000, 9.000000)\" fill=\"#FFFFFF\" stroke=\"#000000\" stroke-linecap=\"round\"\n       stroke-width=\"1.5\">\n        <path d=\"M10,0 C8.15833333,0 6.66666667,1.50129032 6.66666667,3.35483871 C6.66666667,4.10129032 6.90833333,4.78903226 7.31666667,5.35096774 C5.69166667,6.29032258 4.58333333,8.04322581 4.58333333,10.0645161 C4.58333333,11.7670968 5.36666667,13.2851613 6.59166667,14.2832258 C4.09166667,15.1722581 0.416666667,18.9380645 0.416666667,25.5806452 L19.5833333,25.5806452 C19.5833333,18.9380645 15.9083333,15.1722581 13.4083333,14.2832258 C14.6333333,13.2851613 15.4166667,11.7670968 15.4166667,10.0645161 C15.4166667,8.04322581 14.3083333,6.29032258 12.6833333,5.35096774 C13.0916667,4.78903226 13.3333333,4.10129032 13.3333333,3.35483871 C13.3333333,1.50129032 11.8416667,0 10,0 Z\"\n              id=\"Shape\"/>\n    </g>\n    <g id=\"bk\" stroke-linecap=\"round\" stroke-linejoin=\"round\" transform=\"translate(5.000000, 5.000000)\"\n       stroke-width=\"1.5\">\n        <line x1=\"15\" y1=\"4.96764706\" x2=\"15\" y2=\"0\" id=\"Shape\" stroke=\"#000000\"/>\n        <path d=\"M15,16.7647059 C15,16.7647059 18.8571429,10.1470588 17.5714286,7.5 C17.5714286,7.5 16.7142857,5.29411765 15,5.29411765 C13.2857143,5.29411765 12.4285714,7.5 12.4285714,7.5 C11.1428571,10.1470588 15,16.7647059 15,16.7647059\"\n              id=\"Shape\" stroke=\"#000000\" fill=\"#000000\"/>\n        <path d=\"M5.57142857,27.3529412 C10.2857143,30.4411765 18.8571429,30.4411765 23.5714286,27.3529412 L23.5714286,21.1764706 C23.5714286,21.1764706 31.2857143,17.2058824 28.7142857,11.9117647 C25.2857143,6.17647059 17.1428571,8.82352941 15,15.4411765 L15,18.5294118 L15,15.4411765 C12,8.82352941 3.85714286,6.17647059 1.28571429,11.9117647 C-1.28571429,17.2058824 5.57142857,20.7352941 5.57142857,20.7352941 L5.57142857,27.3529412 Z\"\n              id=\"Shape\" stroke=\"#000000\" fill=\"#000000\"/>\n        <line x1=\"12.8571429\" y1=\"1.76470588\" x2=\"17.1428571\" y2=\"1.76470588\" id=\"Shape\" stroke=\"#000000\"/>\n        <path d=\"M23.1428571,20.7352941 C23.1428571,20.7352941 30.4285714,17.2058824 28.3114286,12.2205882 C24.9857143,7.05882353 17.1428571,10.5882353 15,16.3235294 L15.0085714,18.1764706 L15,16.3235294 C12.8571429,10.5882353 4.20514286,7.05882353 1.71171429,12.2205882 C-0.428571429,17.2058824 5.87142857,20.1617647 5.87142857,20.1617647\"\n              id=\"Shape\" stroke=\"#FFFFFF\"/>\n        <path d=\"M5.57142857,21.1764706 C10.2857143,18.5294118 18.8571429,18.5294118 23.5714286,21.1764706 M5.57142857,24.2647059 C10.2857143,21.6176471 18.8571429,21.6176471 23.5714286,24.2647059 M5.57142857,27.3529412 C10.2857143,24.7058824 18.8571429,24.7058824 23.5714286,27.3529412\"\n              id=\"Shape\" stroke=\"#FFFFFF\"/>\n    </g>\n    <g id=\"bq\" stroke-linecap=\"round\" stroke-linejoin=\"round\" transform=\"translate(3.000000, 4.000000)\">\n        <g id=\"Group\" fill=\"#000000\">\n            <ellipse id=\"Oval\" cx=\"2.61538462\" cy=\"6.22222222\" rx=\"2.3974359\" ry=\"2.44444444\"/>\n            <ellipse id=\"Oval\" cx=\"9.58974359\" cy=\"3.55555556\" rx=\"2.3974359\" ry=\"2.44444444\"/>\n            <ellipse id=\"Oval\" cx=\"17\" cy=\"2.66666667\" rx=\"2.3974359\" ry=\"2.44444444\"/>\n            <ellipse id=\"Oval\" cx=\"24.4102564\" cy=\"3.55555556\" rx=\"2.3974359\" ry=\"2.44444444\"/>\n            <ellipse id=\"Oval\" cx=\"31.3846154\" cy=\"6.22222222\" rx=\"2.3974359\" ry=\"2.44444444\"/>\n        </g>\n        <path d=\"M5.23076923,18.6666667 C12.6410256,17.3333333 23.5384615,17.3333333 28.7692308,18.6666667 L30.9487179,7.55555556 L24.4102564,17.7777778 L24.1487179,5.24444444 L19.6153846,17.3333333 L17,4.44444444 L14.3846154,17.3333333 L9.85128205,5.24444444 L9.58974359,17.7777778 L3.05128205,7.55555556 L5.23076923,18.6666667 Z\"\n              id=\"crown\" stroke=\"#000000\" stroke-width=\"1.5\" fill=\"#000000\"/>\n        <path d=\"M5.23076923,18.6666667 C5.23076923,20.4444444 6.53846154,20.4444444 7.41025641,22.2222222 C8.28205128,23.5555556 8.28205128,23.1111111 7.84615385,25.3333333 C6.53846154,26.2222222 6.53846154,27.5555556 6.53846154,27.5555556 C5.23076923,28.8888889 6.97435897,29.7777778 6.97435897,29.7777778 C12.6410256,30.6666667 21.3589744,30.6666667 27.025641,29.7777778 C27.025641,29.7777778 28.3333333,28.8888889 27.025641,27.5555556 C27.025641,27.5555556 27.4615385,26.2222222 26.1538462,25.3333333 C25.7179487,23.1111111 25.7179487,23.5555556 26.5897436,22.2222222 C27.4615385,20.4444444 28.7692308,20.4444444 28.7692308,18.6666667 C21.3589744,17.3333333 12.6410256,17.3333333 5.23076923,18.6666667 Z\"\n              id=\"Shape\" stroke=\"#000000\" stroke-width=\"1.5\" fill=\"#000000\"/>\n        <path d=\"M6.97435897,29.7777778 C13.4672777,32.080866 20.5327223,32.080866 27.025641,29.7777778\" id=\"Shape\"\n              stroke=\"#000000\" stroke-width=\"1.5\"/>\n        <path d=\"M6.97435897,21.3333333 C13.4672777,19.0302452 20.5327223,19.0302452 27.025641,21.3333333\" id=\"Shape\"\n              stroke=\"#FFFFFF\" stroke-width=\"1.5\"/>\n        <line x1=\"8.28205128\" y1=\"23.5555556\" x2=\"25.7179487\" y2=\"23.5555556\" id=\"Shape\" stroke=\"#FFFFFF\"\n              stroke-width=\"1.5\"/>\n        <path d=\"M7.41025641,26.2222222 C13.6372326,28.3241535 20.3627674,28.3241535 26.5897436,26.2222222\" id=\"Shape\"\n              stroke=\"#FFFFFF\" stroke-width=\"1.5\"/>\n        <path d=\"M6.53846154,28.8888889 C13.2948481,31.4031829 20.7051519,31.4031829 27.4615385,28.8888889\" id=\"Shape\"\n              stroke=\"#FFFFFF\" stroke-width=\"1.5\"/>\n    </g>\n    <g id=\"bb\" stroke-linecap=\"round\" stroke-linejoin=\"round\" transform=\"translate(6.000000, 5.000000)\"\n       stroke-width=\"1.5\">\n        <g id=\"Group\" fill=\"#000000\" stroke=\"#000000\">\n            <path d=\"M2.54545455,27.3529412 C5.42181818,26.4970588 11.1236364,27.7323529 14,25.5882353 C16.8763636,27.7323529 22.5781818,26.4970588 25.4545455,27.3529412 C25.4545455,27.3529412 26.8545455,27.8294118 28,29.1176471 C27.4230303,29.9735294 26.6,29.9911765 25.4545455,29.5588235 C22.5781818,28.7029412 16.8763636,29.9647059 14,28.6764706 C11.1236364,29.9647059 5.42181818,28.7029412 2.54545455,29.5588235 C1.39660606,29.9911765 0.574424242,29.9735294 0,29.1176471 C1.14884848,27.4058824 2.54545455,27.3529412 2.54545455,27.3529412 Z\"\n                  id=\"Shape\"/>\n            <path d=\"M7.63636364,23.8235294 C9.75757576,26.0294118 18.2424242,26.0294118 20.3636364,23.8235294 C20.7878788,22.5 20.3636364,22.0588235 20.3636364,22.0588235 C20.3636364,19.8529412 18.2424242,18.5294118 18.2424242,18.5294118 C22.9090909,17.2058824 23.3333333,8.38235294 14,4.85294118 C4.66666667,8.38235294 5.09090909,17.2058824 9.75757576,18.5294118 C9.75757576,18.5294118 7.63636364,19.8529412 7.63636364,22.0588235 C7.63636364,22.0588235 7.21212121,22.5 7.63636364,23.8235294 Z\"\n                  id=\"Shape\"/>\n            <path d=\"M16.1212121,2.64705882 C16.1212121,3.86533401 15.1715131,4.85294118 14,4.85294118 C12.8284869,4.85294118 11.8787879,3.86533401 11.8787879,2.64705882 C11.8787879,1.42878364 12.8284869,0.441176471 14,0.441176471 C15.1715131,0.441176471 16.1212121,1.42878364 16.1212121,2.64705882 Z\"\n                  id=\"Shape\"/>\n        </g>\n        <path d=\"M9.75757576,18.5294118 L18.2424242,18.5294118 M7.63636364,22.0588235 L20.3636364,22.0588235 M14,9.26470588 L14,13.6764706 M11.8787879,11.4705882 L16.1212121,11.4705882\"\n              id=\"Shape\" stroke=\"#FFFFFF\"/>\n    </g>\n    <g id=\"bn\" stroke-linecap=\"round\" stroke-linejoin=\"round\" transform=\"translate(6.000000, 6.000000)\">\n        <path d=\"M13.5757576,2.63636364 C22.4848485,3.51515152 27.5757576,9.66666667 27.1515152,28.1212121 L7.63636364,28.1212121 C7.63636364,20.2121212 16.1212121,22.4090909 14.4242424,9.66666667\"\n              id=\"Shape\" stroke=\"#000000\" stroke-width=\"1.5\" fill=\"#000000\"/>\n        <path d=\"M15.2727273,9.66666667 C15.5951515,12.2239394 10.5636364,16.1433333 8.48484848,17.5757576 C5.93939394,19.3333333 6.09212121,21.389697 4.24242424,21.0909091 C3.35830303,20.2648485 5.43878788,18.4193939 4.24242424,18.4545455 C3.39393939,18.4545455 4.40363636,19.5354545 3.39393939,20.2121212 C2.54545455,20.2121212 -0.00254545455,21.0909091 -1.90580876e-06,16.6969697 C-1.90580876e-06,14.9393939 5.09090909,6.15151515 5.09090909,6.15151515 C5.09090909,6.15151515 6.69454545,4.48181818 6.78787879,3.07575758 C6.16848485,2.20224242 6.36363636,1.31818182 6.36363636,0.439393939 C7.21212121,-0.439393939 8.90909091,2.63636364 8.90909091,2.63636364 L10.6060606,2.63636364 C10.6060606,2.63636364 11.2678788,0.885818182 12.7272727,0 C13.5757576,0 13.5757576,2.63636364 13.5757576,2.63636364\"\n              id=\"Shape\" stroke=\"#000000\" stroke-width=\"1.5\" fill=\"#000000\"/>\n        <path d=\"M2.96969697,16.2575758 C2.96969697,16.5002463 2.77975717,16.6969697 2.54545455,16.6969697 C2.31115192,16.6969697 2.12121212,16.5002463 2.12121212,16.2575758 C2.12121212,16.0149052 2.31115192,15.8181818 2.54545455,15.8181818 C2.77975717,15.8181818 2.96969697,16.0149052 2.96969697,16.2575758 Z\"\n              id=\"Shape\" stroke=\"#FFFFFF\" stroke-width=\"1.5\" fill=\"#FFFFFF\"/>\n        <path d=\"M7.6363543,7.46969697 C7.6363543,8.19769267 7.44641868,8.78784979 7.21212121,8.78784979 C6.97782375,8.78784979 6.78788812,8.19769267 6.78788812,7.46969697 C6.78788812,6.74170127 6.97782375,6.15154415 7.21212121,6.15154415 C7.44641868,6.15154415 7.6363543,6.74170127 7.6363543,7.46969697 L7.6363543,7.46969697 Z\"\n              id=\"Shape\" stroke=\"#FFFFFF\" stroke-width=\"1.499967\" fill=\"#FFFFFF\"\n              transform=\"translate(7.212121, 7.469697) rotate(30.000728) translate(-7.212121, -7.469697) \"/>\n        <path d=\"M15.7393939,2.98787879 L15.3575758,4.26212121 L15.7818182,4.39393939 C18.4545455,5.27272727 20.5757576,6.58212121 22.4848485,10.3257576 C24.3939394,14.0693939 25.2424242,19.3860606 24.8181818,28.1212121 L24.7757576,28.5606061 L26.6848485,28.5606061 L26.7272727,28.1212121 C27.1515152,19.2806061 25.9806061,13.3136364 23.969697,9.36787879 C21.9587879,5.42212121 19.0569697,3.53272727 16.1721212,3.07575758 L15.7393939,2.98787879 Z\"\n              id=\"Shape\" fill=\"#FFFFFF\"/>\n    </g>\n    <g id=\"br\" stroke-linecap=\"round\" stroke-linejoin=\"round\" transform=\"translate(9.000000, 8.000000)\">\n        <polygon id=\"Shape\" stroke=\"#000000\" stroke-width=\"1.5\" fill=\"#000000\" points=\"0 26 22 26 22 23.4 0 23.4\"/>\n        <polygon id=\"Shape\" stroke=\"#000000\" stroke-width=\"1.5\" fill=\"#000000\"\n                 points=\"2.85185185 19.9333333 4.07407407 17.7666667 17.9259259 17.7666667 19.1481481 19.9333333\"/>\n        <polygon id=\"Shape\" stroke=\"#000000\" stroke-width=\"1.5\" fill=\"#000000\"\n                 points=\"2.44444444 23.4 2.44444444 19.9333333 19.5555556 19.9333333 19.5555556 23.4\"/>\n        <polygon id=\"Shape\" stroke=\"#000000\" stroke-width=\"1.5\" fill=\"#000000\"\n                 points=\"4.07407407 17.7666667 4.07407407 6.5 17.9259259 6.5 17.9259259 17.7666667\"/>\n        <polygon id=\"Shape\" stroke=\"#000000\" stroke-width=\"1.5\" fill=\"#000000\"\n                 points=\"4.07407407 6.5 1.62962963 4.33333333 20.3703704 4.33333333 17.9259259 6.5\"/>\n        <polygon id=\"Shape\" stroke=\"#000000\" stroke-width=\"1.5\" fill=\"#000000\"\n                 points=\"1.62962963 4.33333333 1.62962963 0 4.88888889 0 4.88888889 1.73333333 8.96296296 1.73333333 8.96296296 0 13.037037 0 13.037037 1.73333333 17.1111111 1.73333333 17.1111111 0 20.3703704 0 20.3703704 4.33333333\"/>\n        <polyline id=\"Shape\" stroke=\"#FFFFFF\"\n                  points=\"2.44444444 22.9666667 19.5555556 22.9666667 19.5555556 22.9666667\"/>\n        <line x1=\"3.25925926\" y1=\"19.5\" x2=\"18.7407407\" y2=\"19.5\" id=\"Shape\" stroke=\"#FFFFFF\"/>\n        <line x1=\"4.07407407\" y1=\"17.7666667\" x2=\"17.9259259\" y2=\"17.7666667\" id=\"Shape\" stroke=\"#FFFFFF\"/>\n        <line x1=\"4.07407407\" y1=\"6.5\" x2=\"17.9259259\" y2=\"6.5\" id=\"Shape\" stroke=\"#FFFFFF\"/>\n        <line x1=\"1.62962963\" y1=\"4.33333333\" x2=\"20.3703704\" y2=\"4.33333333\" id=\"Shape\" stroke=\"#FFFFFF\"/>\n    </g>\n    <g id=\"bp\" transform=\"translate(10.000000, 8.000000)\" fill=\"#000000\" stroke=\"#000000\" stroke-linecap=\"round\"\n       stroke-width=\"1.5\">\n        <path d=\"M10,0 C8.15833333,0 6.66666667,1.50129032 6.66666667,3.35483871 C6.66666667,4.10129032 6.90833333,4.78903226 7.31666667,5.35096774 C5.69166667,6.29032258 4.58333333,8.04322581 4.58333333,10.0645161 C4.58333333,11.7670968 5.36666667,13.2851613 6.59166667,14.2832258 C4.09166667,15.1722581 0.416666667,18.9380645 0.416666667,25.5806452 L19.5833333,25.5806452 C19.5833333,18.9380645 15.9083333,15.1722581 13.4083333,14.2832258 C14.6333333,13.2851613 15.4166667,11.7670968 15.4166667,10.0645161 C15.4166667,8.04322581 14.3083333,6.29032258 12.6833333,5.35096774 C13.0916667,4.78903226 13.3333333,4.10129032 13.3333333,3.35483871 C13.3333333,1.50129032 11.8416667,0 10,0 Z\"\n              id=\"Shape\"/>\n    </g>\n</svg>\n"
};
}
