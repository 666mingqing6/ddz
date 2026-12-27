// Node 22.18+. Examples:
//   node scripts/simulate.mjs
//   node scripts/simulate.mjs --mode ws --games 3
//   node scripts/simulate.mjs --mode ai --samples 5000
import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import { auditGame } from "../tests/sim/audit.mjs";
import { autoAction, canBeat, chooseBid, detectCombo, sortCards, takeCards } from "../tests/sim/shared.mjs";
import { runBenchmarks, summarize } from "../tests/sim/stats.mjs";
import { api, connect, startLocal, stopLocal } from "../tests/sim/local.mjs";

const isState = msg => msg.t === "state";
const has = type => msg => isState(msg) && msg.events.some(e => e.t === type);
const isStep = msg => isState(msg) && msg.events.some(e => ["deal", "bid", "play", "pass", "settle"].includes(e.t));

function checkCards(hand, previous, ids) {
  const taken = takeCards(hand, ids);
  const combo = taken && detectCombo(taken.picked);
  assert.ok(combo && canBeat(previous?.combo ?? null, combo), "Invalid or unowned cards");
  return taken.rest;
}

// The host sends actual bid/play/pass requests using only their own view.
// All other seats are filled by Worker bots, driven by real DO alarms.
function hostMove({ state, seat, hand }) {
  const ctx = {
    mySeat: seat, landlordSeat: state.landlordSeat, handCounts: state.players.map(p => p.handCount),
    lastPlaySeat: state.lastPlay?.seat ?? null, variant: state.variant, bottomCards: state.bottom,
    playedCards: state.history.flatMap(item => item.cards)
  };
  if (state.phase === "bidding") {
    const want = chooseBid(hand, ctx);
    const high = Math.max(...state.players.map(p => p.bid));
    return { t: "bid", score: want > high ? want : 0 };
  }
  const action = autoAction(hand, state.lastPlay, ctx);
  if (action.type === "pass") {
    assert.ok(state.lastPlay && state.lastPlay.seat !== seat, "AI passed on a free lead");
    return { t: "pass" };
  }
  const cards = action.cards.map(c => c.id);
  checkCards(hand, state.lastPlay, cards);
  return { t: "play", cards };
}

async function checkTimer(player, viewer, { state, hand }) {
  viewer.send({ t: "chat", text: "观战中" });
  const chat = await player.next(has("chat"));
  assert.equal(chat.events[0].seat, -1);
  assert.equal(chat.state.deadline, state.deadline);
  player.send({ t: "hint" });
  const hint = await player.next(m => m.t === "hint");
  if (hint.cards) checkCards(hand, state.lastPlay, hint.cards);
  else assert.ok(state.lastPlay, "No hint on a free lead");
  player.send({ t: "chat", text: "轮到我了" });
  const after = await player.next(has("chat"));
  assert.equal(after.state.turn, state.turn);
  assert.equal(after.state.deadline, state.deadline, "Chat or hint reset the clock");
}

async function checkHistory(host, state) {
  const { matches } = await api(host, "GET", "/api/history");
  const rows = matches.filter(m => m.round === state.round && JSON.parse(m.payload).room === state.roomCode);
  assert.equal(rows.length, 1, "Expected one persisted match");
  const [row] = rows;
  assert.equal(row.winner_role, state.result.winnerRole);
  assert.equal(row.multiplier, state.result.multiplier);
  assert.equal(row.base_score, state.result.baseScore);
  assert.deepEqual(JSON.parse(row.payload).seats.map(p => p.delta), state.result.deltas);
}

async function playRoom(players, games) {
  const results = [];
  let host, path, player, viewer, stage = "create room";
  try {
    host = await api(null, "POST", "/api/auth/guest", { nickname: "模拟房主" });
    const spectator = await api(null, "POST", "/api/auth/guest", { nickname: "模拟观众" });
    const { code } = await api(host, "POST", "/api/rooms", {
      players, baseScore: 10, turnSeconds: 25, botFill: true, allowSpectator: true
    });
    path = `/api/rooms/${code}`;
    stage = "join";
    player = connect(host, code, 0);
    const waiting = await player.next(isState);
    assert.equal(waiting.state.hostSeat, 0);
    assert.equal(waiting.state.phase, "waiting");
    assert.equal(waiting.state.players.length, players);
    // Fill before the viewer joins so the guest is a spectator from deal one.
    for (let i = 1; i < players; i++) {
      player.send({ t: "addBot" });
      await player.next(m => isState(m) && m.state.players.filter(p => p.isBot).length === i);
    }
    viewer = connect(spectator, code, -1);
    let { state } = await viewer.next(isState);
    viewer.send({ t: "auto", on: true });
    await viewer.next(m => m.t === "error" && m.message.includes("观战"));

    for (let game = 1; game <= games; game++) {
      const audit = auditGame(state);
      const until = Date.now() + 300_000;
      let reconnect = false, timer = false, expectedHand;
      stage = `game ${game} deal`;
      player.send({ t: "ready", ready: true });
      for (;;) {
        const frame = await viewer.next(isStep, Math.min(10_000, until - Date.now()));
        const mine = await player.next(isStep);
        assert.deepEqual(mine.events, frame.events, "Host and spectator events diverged");
        const previous = state;
        state = frame.state;
        stage = `game ${game} round ${state.round} ${state.phase} seat ${state.turn} plays ${state.history.length}`;
        const result = audit(frame);
        if (has("deal")(frame)) expectedHand = mine.hand;
        if (previous.phase === "bidding" && state.landlordSeat === 0) {
          expectedHand = sortCards([...expectedHand, ...state.bottom]);
        }
        const played = frame.events.find(e => e.t === "play" && e.seat === 0);
        if (played) expectedHand = checkCards(expectedHand, previous.lastPlay, played.cards.map(c => c.id));
        assert.deepEqual(mine.hand, expectedHand, "Private hand changed unexpectedly");
        if (result) {
          assert.ok(timer && reconnect, "Missing timer or reconnect probe");
          await checkHistory(host, state);
          results.push(result);
          console.log(`PASS WS ${players}p ${game}/${games} turns=${result.turns} redeals=${result.redeals} `
            + `winner=${state.result.winnerRole} deltas=[${result.deltas}] timer/reconnect/spectator/history`);
          break;
        }
        if (state.turn === 0) {
          if (!timer && state.phase === "playing") {
            await checkTimer(player, viewer, mine);
            timer = true;
          }
          player.send(hostMove(mine));
        } else if (!reconnect) {
          // Disconnect off turn. The AI clock must survive both presence changes.
          player.close();
          const offline = await viewer.next(m => isState(m) && !m.state.players[0].online);
          assert.ok(offline.state.players[0].auto);
          assert.equal(offline.state.deadline, state.deadline);
          player = connect(host, code, 0);
          const back = await player.next(isState);
          assert.ok(back.state.players[0].online && !back.state.players[0].auto);
          assert.equal(back.state.deadline, state.deadline);
          assert.deepEqual(back.hand, expectedHand);
          reconnect = true;
        }
      }
    }
    stage = "room cleanup";
    await api(host, "DELETE", path);
    await viewer.next(m => m.t === "closed");
    assert.equal((await api(host, "GET", path + "/state")).state.exists, false);
    return summarize(players, results, Array.from({ length: players - 1 }, (_, i) => i + 1));
  } catch (error) {
    // Only our assertion diagnostics are safe to print. Never dump a socket URL.
    const detail = error instanceof assert.AssertionError ? error.message : error.name;
    console.error(`FAIL WS ${players}p ${stage}: ${detail}`);
    if (path && stage !== "room cleanup") {
      await api(host, "DELETE", path).catch(() => console.error(`Failed to remove ${players}p test room`));
    }
    throw error;
  } finally {
    player?.close();
    viewer?.close();
  }
}

async function runRooms(games) {
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => { stopLocal(); process.exit(1); });
  }
  try {
    await startLocal();
    console.log(`Local Worker ready. Running ${games} game(s) each for 2/3/4 players.`);
    const rooms = await Promise.allSettled([2, 3, 4].map(n => playRoom(n, games)));
    for (const room of rooms) {
      if (room.status === "fulfilled") console.log("PASS WS / Worker bot seats and bids", room.value);
    }
    assert.ok(rooms.every(room => room.status === "fulfilled"), "Room simulation failed");
  } finally {
    stopLocal();
  }
}

try {
  const { values } = parseArgs({ options: {
    mode: { type: "string", default: "all" },
    games: { type: "string", default: "1" },
    samples: { type: "string", default: "1000" }
  } });
  const games = Number(values.games), samples = Number(values.samples);
  assert.ok(["all", "ws", "ai"].includes(values.mode), "--mode must be all, ws or ai");
  assert.ok(Number.isSafeInteger(games) && games > 0, "--games must be a positive integer per room");
  assert.ok(Number.isSafeInteger(samples) && samples > 0, "--samples must be a positive integer per benchmark");
  if (values.mode !== "ai") await runRooms(games);
  if (values.mode !== "ws") runBenchmarks(samples);
} catch (error) {
  console.error("FAIL", error instanceof assert.AssertionError ? error.message : error.code ?? error.name);
  process.exitCode = 1;
}
