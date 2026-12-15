/**
 * FERRAMENTA DE DESENVOLVIMENTO: mede a força relativa dos níveis de robô.
 * Uso: npx tsx scripts/bot-arena.ts [partidas] [nivelA] [nivelB]
 */
import { BOT_LEVEL_IDS, type BotLevelId } from '@truco/shared';
import { BotPlayer } from '../src/bots/BotPlayer';
import { BOT_PROFILES } from '../src/bots/profiles';
import { TrucoMatch } from '../src/engine/TrucoMatch';
import { seededRng } from '../src/engine/rng';
import { projectView, type SeatPlayer } from '../src/rooms/projection';

function play(levels: BotLevelId[], seed: number): number {
  const m = TrucoMatch.create(seededRng(seed), { playerCount: levels.length });
  const bots = levels.map((l, i) => new BotPlayer(i, l));
  const players: SeatPlayer[] = levels.map((l, i) => ({ playerId: `b${i}`, nickname: `B${i}`, avatar: '🤠', connected: true, bot: l }));
  const view = (seat: number) => projectView(m, seat, { roomId: 'r', mode: 'paulista-2v2', players, deadline: null, now: 0 });
  for (let g = 0; g < 5000 && m.state.phase !== 'finished'; g++) {
    bots.forEach((b, i) => b.observe(view(i)));
    if (m.state.phase === 'trickEnd' || m.state.phase === 'handEnd') {
      m.advance();
      continue;
    }
    const [seat] = m.awaitingSeats();
    const a = bots[seat].decide(view(seat));
    if (!a || !m.apply(seat, a).ok) m.autoAct(seat);
  }
  return m.state.winner ?? -1;
}

const games = Number(process.argv[2] ?? 60);
// Ajustes experimentais: ARENA_A='{"blunder":1}' altera o nível A; ARENA_B o nível B.
if (process.env.ARENA_A && process.argv[3]) Object.assign(BOT_PROFILES[process.argv[3] as BotLevelId], JSON.parse(process.env.ARENA_A));
if (process.env.ARENA_B && process.argv[4]) Object.assign(BOT_PROFILES[process.argv[4] as BotLevelId], JSON.parse(process.env.ARENA_B));
const pairs: [BotLevelId, BotLevelId][] = process.argv[3]
  ? [[process.argv[3] as BotLevelId, process.argv[4] as BotLevelId]]
  : BOT_LEVEL_IDS.slice(1).map((l, i) => [l, BOT_LEVEL_IDS[i]] as [BotLevelId, BotLevelId]);
for (const [a, b] of pairs) {
  let wins = 0;
  const t = Date.now();
  for (let s = 1; s <= games; s++) {
    const strong = s % 2;
    const levels = [0, 1, 2, 3].map((x) => (x % 2 === strong ? a : b));
    if (play(levels, 5000 + s) === strong) wins++;
  }
  console.log(`${a} x ${b}: ${wins}/${games} (${Math.round((100 * wins) / games)}%) em ${Date.now() - t}ms`);
}
