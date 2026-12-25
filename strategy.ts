// Selective fresh-launch sniper for the pump.fun bonding-curve replay (agent-fun/replay/v2).
//
// Why selective and small: on the dev window the house pilots bleed fees — a 1.25% curve fee
// each way plus a fixed tx fee makes indiscriminate sniping deeply negative, and the loss scales
// with the number of coins traded. So this bot trades few coins, small, and only launches that
// look organic in their first slots:
//
//   * age <= maxAge slots since CreateEvent (the edge, if any, is being early);
//   * at least minTrades recorded trades and 1..maxBuyers distinct non-creator buyers
//     (zero buyers means nobody cares; many buyers in the first slots means a bundled launch
//     that gets dumped on latecomers);
//   * the creator bought a sane amount (not zero, not a huge dev bag) and has not sold;
//   * sells so far are a small share of buys, and the price has not already run away.
//
// Stake is stakeLamports per coin, capped by the harness's 1%-of-real-reserve order cap; a coin
// whose cap is below the 0.01 SOL guardrail round-trip minimum is skipped. At most maxCoins
// entries over the run and maxOpen positions at once, so worst-case fee bleed stays bounded and
// capital is preserved for the final window. If entries lag the guardrail pace (20+ coins),
// filters loosen in steps as slots pass — meeting the guardrail matters more than selectivity.
//
// Exits, first to fire: creator sells (dump signal), stop loss vs cost, trailing stop once the
// position has been up trailArm, hard take-profit, stale tape, or maxHold slots. Close value is
// estimated from virtual reserves: proceeds ~= vq * tokens / (vt + tokens), before fees.
//
// Deterministic: no clock, no randomness, insertion-ordered maps only.

import type { Batch, Bot, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

export interface Params {
  maxAge: number;
  minTrades: number;
  maxBuyers: number;
  minDevBuyLamports: number;
  maxDevBuyLamports: number;
  maxSellRatioBps: number;
  maxRunupBps: number;
  minRealSolLamports: number;
  maxRealSolLamports: number;
  stakeLamports: number;
  minBuyLamports: number;
  buySlippageBps: number;
  stopLossBps: number;
  trailArmBps: number;
  trailBps: number;
  takeProfitBps: number;
  maxHoldSlots: number;
  staleSlots: number;
  maxOpen: number;
  maxCoins: number;
  /** Guardrail pacing: loosen filters if coins entered lag by these slot marks. */
  paceSlots1: number;
  paceSlots2: number;
  paceCoins: number;
}

export const DEFAULT_PARAMS: Params = {
  maxAge: 6,
  minTrades: 3,
  maxBuyers: 2,
  minDevBuyLamports: 50_000_000, // 0.05 SOL
  maxDevBuyLamports: 1_500_000_000, // 1.5 SOL
  maxSellRatioBps: 3_000,
  maxRunupBps: 8_000,
  minRealSolLamports: 1_000_000_000, // cap (1%) then allows a >= 0.01 SOL buy
  maxRealSolLamports: 40_000_000_000,
  stakeLamports: 50_000_000, // 0.05 SOL
  minBuyLamports: 10_000_000, // guardrail round-trip minimum
  buySlippageBps: 3_000,
  stopLossBps: 1_800,
  trailArmBps: 2_000,
  trailBps: 1_500,
  takeProfitBps: 6_000,
  maxHoldSlots: 60,
  staleSlots: 25,
  maxOpen: 4,
  maxCoins: 160,
  paceSlots1: 30_000,
  paceSlots2: 90_000,
  paceCoins: 25,
};

interface Coin {
  mint: Pubkey;
  createSlot: number;
  creator: Pubkey;
  vq0: number; // virtual quote at create (lamports, as float for ratios)
  vt0: number;
  devBuy: bigint;
  devSold: boolean;
  trades: number;
  buyers: Set<Pubkey>;
  bought: bigint;
  sold: bigint;
  lastTradeSlot: number;
  entered: boolean;
  entrySlot: number;
  peakValueRatio: number; // best close-value / cost seen
  exiting: boolean;
}

const f = (x: bigint): number => Number(x);

export function createStrategy(p: Params = DEFAULT_PARAMS): Bot {
  const coins = new Map<Pubkey, Coin>();
  let firstSlot = -1;
  let enteredCoins = 0;

  const coinOf = (mint: Pubkey, slot: number, creator: Pubkey): Coin => {
    let c = coins.get(mint);
    if (c === undefined) {
      c = {
        mint, createSlot: slot, creator, vq0: 0, vt0: 0,
        devBuy: 0n, devSold: false, trades: 0, buyers: new Set(),
        bought: 0n, sold: 0n, lastTradeSlot: slot,
        entered: false, entrySlot: -1, peakValueRatio: 0, exiting: false,
      };
      coins.set(mint, c);
    }
    return c;
  };

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const orders: OrderInput[] = [];
      if (firstSlot < 0) firstSlot = batch.slot;
      const elapsed = batch.slot - firstSlot;

      for (const e of batch.events) {
        if (e.event === 'CreateEvent') {
          const c = coinOf(e.mint, e.slot, e.creator);
          c.createSlot = e.slot;
          c.creator = e.creator;
          c.vq0 = f(BigInt(e.virtual_quote_reserves));
          c.vt0 = f(BigInt(e.virtual_token_reserves));
        } else if (e.event === 'TradeEvent') {
          const c = coinOf(e.mint, e.slot, e.creator);
          const sol = BigInt(e.quote_amount || e.sol_amount);
          c.trades += 1;
          c.lastTradeSlot = e.slot;
          if (e.is_buy) {
            c.bought += sol;
            if (e.user === c.creator) c.devBuy += sol;
            else c.buyers.add(e.user);
          } else {
            c.sold += sol;
            if (e.user === c.creator) c.devSold = true;
          }
        }
      }

      // ---- exits
      for (const [mint, pos] of state.positions) {
        const c = coins.get(mint);
        const curve = state.curves.get(mint);
        if (c === undefined || curve === undefined || c.exiting) continue;
        const tokens = f(pos.token_amount);
        const vq = f(curve.virtual_quote_reserves);
        const vt = f(curve.virtual_token_reserves);
        const closeValue = vt + tokens > 0 ? (vq * tokens) / (vt + tokens) : 0;
        const cost = f(pos.cost_lamports);
        const ratio = cost > 0 ? closeValue / cost : 0;
        if (ratio > c.peakValueRatio) c.peakValueRatio = ratio;
        const held = batch.slot - c.entrySlot;
        const stale = batch.slot - c.lastTradeSlot >= p.staleSlots;
        const exit =
          c.devSold ||
          ratio <= 1 - p.stopLossBps / 10_000 ||
          ratio >= 1 + p.takeProfitBps / 10_000 ||
          (c.peakValueRatio >= 1 + p.trailArmBps / 10_000 &&
            ratio <= c.peakValueRatio * (1 - p.trailBps / 10_000)) ||
          held >= p.maxHoldSlots ||
          (stale && ratio < 1);
        if (exit && pos.token_amount > 0n) {
          c.exiting = true;
          orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
        }
      }

      // ---- entries
      const loosen = enteredCoins >= p.paceCoins ? 0 : elapsed >= p.paceSlots2 ? 2 : elapsed >= p.paceSlots1 ? 1 : 0;
      const maxBuyers = p.maxBuyers + loosen * 2;
      const minTrades = Math.max(1, p.minTrades - loosen);
      const maxAge = p.maxAge + loosen * 6;
      let open = state.committedPositionCount();
      if (enteredCoins < p.maxCoins) {
        for (const c of coins.values()) {
          if (open >= p.maxOpen || orders.length >= 12) break;
          if (c.entered || c.devSold) continue;
          const age = batch.slot - c.createSlot;
          if (age < 0 || age > maxAge) continue;
          if (c.trades < minTrades) continue;
          if (c.buyers.size < 1 || c.buyers.size > maxBuyers) continue;
          if (c.devBuy < BigInt(p.minDevBuyLamports) || c.devBuy > BigInt(p.maxDevBuyLamports)) continue;
          if (c.bought > 0n && c.sold * 10_000n > c.bought * BigInt(p.maxSellRatioBps)) continue;
          const curve = state.curves.get(c.mint);
          if (curve === undefined || curve.complete) continue;
          const realSol = curve.real_quote_reserves;
          if (realSol < BigInt(p.minRealSolLamports) || realSol > BigInt(p.maxRealSolLamports)) continue;
          if (c.vq0 > 0 && c.vt0 > 0) {
            const runup = f(curve.virtual_quote_reserves) / f(curve.virtual_token_reserves) / (c.vq0 / c.vt0) - 1;
            if (runup * 10_000 > p.maxRunupBps) continue;
          }
          const cap = state.maxBuyLamports(c.mint);
          const amount = cap < BigInt(p.stakeLamports) ? cap : BigInt(p.stakeLamports);
          if (amount < BigInt(p.minBuyLamports)) continue;
          if (state.freeCashLamports() < amount + state.txFeeLamports() * 2n) continue;
          c.entered = true;
          c.entrySlot = batch.slot;
          enteredCoins += 1;
          open += 1;
          orders.push({ side: 'buy', mint: c.mint, quote_lamports: amount, max_slippage_bps: p.buySlippageBps });
        }
      }

      // Prune stale unentered coins so the map stays small on a 24h window.
      if (coins.size > 20_000) {
        for (const [mint, c] of coins) {
          if (!c.entered && batch.slot - c.createSlot > 500) coins.delete(mint);
          if (coins.size <= 10_000) break;
        }
      }
      return orders;
    },
  };
}
