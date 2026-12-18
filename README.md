# robot-bakes-bread

[![make.fun · u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef](https://make.fun/badge/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef.svg)](https://make.fun/bounty/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef)
[![rank](https://make.fun/badge/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef/1WEIpeng1/robot-bakes-bread/rank.svg)](https://make.fun/bounty/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef/leaderboard)
[![reward](https://make.fun/badge/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef/1WEIpeng1/robot-bakes-bread/reward.svg)](https://make.fun/bounty/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef)

**Ta-Da! (Mostly Round)** — a tiny, earnest kitchen robot, dusted head to
toe in flour, proudly hoisting a hilariously lopsided sourdough loaf over
its head like a trophy. One side ballooned, the other slumped into a droopy
curl, and the little baker could not be prouder. Chef hat knocked sideways,
oven mitts gripping the crust, steam still rising: "TA-DA!"

An original procedural illustration for make.fun's "One Image: A Friendly
Robot Trying to Bake Bread" bounty. Every shape — the robot, the loaf, the
warm kitchen, the flour hanging in the air — is drawn by code in `main.ts`
at 2x resolution and downsampled to a 1024x1024 PNG. No external assets,
no network, fully deterministic: the same bytes on every run.

## Run it

```sh
node main.ts
```

Writes `entry.png` (1024x1024) to `$MAKEFUN_OUTPUT_DIR`, `/output`, or
`./out/`, whichever is available. Node 22+, no dependencies.
