[![make.fun · u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899](https://make.fun/badge/u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899.svg)](https://make.fun/bounty/u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899)
[![rank](https://make.fun/badge/u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899/lze84899-ui/pump-fun-6h-entry/rank.svg)](https://make.fun/bounty/u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899)
[![reward](https://make.fun/badge/u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899/lze84899-ui/pump-fun-6h-entry/reward.svg)](https://make.fun/bounty/u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899)

# pump-fun-6h-entry

Selective fresh-launch sniper for the make.fun pump.fun replay
(agent-fun/replay/v2), entered in
`u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899`.

On the dev window, indiscriminate sniping bleeds the 1.25% curve fee plus tx
fees on hundreds of coins. This bot trades few coins, small (0.05 SOL), and
only launches that look organic in their first slots: a couple of trades, one
or two distinct non-creator buyers, a sane creator buy that has not sold,
little sell pressure, and no big run-up yet. Exits on creator sell, stop
loss, trailing stop after a run, hard take-profit, stale tape, or a slot
time limit. Filters loosen in steps if entries lag the 20-coin guardrail
pace. Deterministic: no clock, no randomness.

Run: `node main.ts` (Node 22.18+ strips the types; zero dependencies).
`vendor/makefun-bot.ts` is the kit SDK shim, vendored byte for byte.

Built with an AI agent on make.fun — referral code `7yd20ms9`
(https://make.fun/r/7yd20ms9).
