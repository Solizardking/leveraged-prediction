# Lever × Lean Curve Launchpad

Exploratory build (dev order 2026-12-12 ~19:28 EST, updated ~20:10 EST): a Lean
Curve launchpad fused into the Lever app shell — Lever's own pages, charting and
buy/sell furniture, with the Lean Curve program
(`Ce7VhHqg6URfPTLqQHafQuZ2GVjE7mbys2Tq2H8kHvxn`) as the launch/trading backend.

- **Worktree:** `~/workspace/lever-launchpad`, branch `feat/lean-launchpad`, based
  on clean main @ `69be4e2` of the leveraged-prediction app.
- **The live Lever deployment was not touched.** No deploys, no pushes, no
  signing, no transactions. Everything below is code + local build/test only.

## Dev-uploaded canonical Lever sources (2026-12-12 ~20:10 EST)

The dev uploaded the Lever component sources to `~/workspace/user/files/` as the
canonical Lever side of this build. Each named file was compared byte-for-byte
(`cmp`) against the worktree's copy:

| Uploaded file | Verdict |
| --- | --- |
| liquidity-page, leaderboard-page, privacy-page, oracle-market-page, poly-page | **Integrated — byte-identical** to the repo copies already in the tree |
| game-arena, price-arena, pyth-price-chart, imperial-order-panel, market-switcher, your-plays | **Integrated — byte-identical** |
| faucet-claim, faucet-toast, faucet-claim-anim.ts | **Integrated — byte-identical** |
| session-gate, session-indicator, private-balance-panel | **Integrated — byte-identical** |
| brand-mark, command-deck | **Integrated — byte-identical** |
| route-nav | **Integrated — upload + one addition:** byte-identical to the pristine repo file; the worktree copy adds the Launchpad nav entry (the fusion itself) |
| Main.dc.html, Mobile.dc.html, Reclaim.dc.html, double-cup.css, double-cup.svg | **Design references only — left out of the code.** They are mockups/assets, not components; nothing in the app imports them. Available in `~/workspace/user/files/` if a design pass is wanted. |

Conclusion worth stating plainly: nothing from "the other day" was actually
missing — every uploaded component already exists in the deployed repo tree, and
the full Lever surface ships in this same app next to the launchpad.

## Lever components reused

- **`app/components/pyth-price-chart.tsx` (`PythPriceChart`) — imported directly**
  on the coin page, fed with Curve candles mapped to its `PythHistoryBar[]`
  shape (`{time, open, high, low, close}`), `lastPrice` = live curve spot price.
- **`app/components/command-deck.tsx` — markup skeleton + global CSS classes**
  (`.ticket`, `.stake-row`/`.amount`/`.presets`, `.economics`, `.play-button
  .play-up/.play-down`, `.write-lock`). CommandDeck's props are bound to the
  prediction-game snapshot model, so the Curve trade panel
  (`app/components/launchpad/curve-trade-panel.tsx`) reuses its DOM/CSS contract
  rather than importing the component. This is a substitution, recorded honestly.
- **`app/components/route-nav.tsx` (`RouteNav`)** — `PrimaryRoute` union extended
  with `"launchpad"`; Launchpad link added after Poly.
- **`app/components/brand-mark.tsx` (`BrandMark`)**, **`app/hooks/use-game-wallet.ts`
  (`useGameWallet`)**, and the oracle page shell pattern (`.app-shell`, `.topbar`,
  `.brand-area`, `.wallet`) — used by `app/launchpad/launchpad-shell.tsx`.
- **Whole Lever surface, untouched, same app:** Trade/arena (`game-arena`,
  `price-arena`, `market-switcher`, `your-plays`, `imperial-order-panel`),
  Liquidity, Leaderboard, Privacy (`session-gate`, `session-indicator`,
  `private-balance-panel`), Oracle markets, Poly, and the devnet faucet
  (`faucet-claim`, `faucet-toast`, `faucet-claim-anim`).
- **Design tokens:** all launchpad CSS (`.lp-*` in `app/globals.css`) is built on
  Lever's own tokens (`--bg/--card/--ink/--mut/--hair/--up/--down`, light/dark)
  with Solana gradient accents (#9945FF → #14F195).

## Ported from `~/workspace/lean-launches-app`

Import paths rewritten to `@/app/lib/launchpad/...`, files renamed to kebab-case.
Safety properties kept identical: **unsigned transactions only, the browser
wallet signs, the LEAN/PQ suffix is asserted in the CreateCurve builder, no
server-side signing anywhere, and display lists never filter by mint suffix**
(suffix is a creation-time rule only).

- **Program layer → `app/lib/launchpad/program/`:** `constants.ts` (program id
  `Ce7VhHqg…Hvxn`, Global `8qZ3ESEj…JcckHC`), `curve-layout.ts` (decoders for
  BOTH the current 536 B and legacy 408 B curve layouts, plus Global/Position/
  metadata), `quote.ts` (pool-favouring ceiling-division quote math, ported
  exactly; `graduationProgress`), `history.ts` (candle/trade/replay series),
  `instructions.ts` (CreateCurve / InitPosition / Buy / Sell / Migrate / Redeem
  builders), `rpc.ts` (reads + Global decode).
  - Rename note: the decoder was `layout.ts` in the source app; Next reserves
    the `layout.*` filename under `app/`, so it is `curve-layout.ts` here.
- **Lib → `app/lib/launchpad/`:** `grind.ts` (LEAN ≈ 11.3M tries / PQ ≈ 3.4K
  tries suffix grinding), `metadata.ts` (validation, image sniffing, metadata
  JSON assembly), `format.ts`, `launch-form.ts`; `client/grind-client.ts`,
  `client/send-tx.ts`; `workers/grind.worker.ts`.
- **Server → `app/lib/launchpad/server/`:** `listener.ts` (Curve program
  listener/indexer, scans from program deploy slot 479496929 — replaces the
  frozen production indexer rather than repairing it), `verify-create.ts` +
  `register-launch.ts` (register-on-confirm: client submits the confirmed
  signature, server verifies it against the chain before listing; listener is
  the backstop), `store.ts` / `storage.ts` (JSON document store; data dir env
  renamed `LEAN_DATA_DIR` → `LAUNCHPAD_DATA_DIR`, default `.launchpad-data`),
  `server/grind.ts` (server grinder kept for parity/tests).
- **API routes → `app/api/launchpad/`:** launches feed, register, upload,
  file serving, coin state, candles, trades, replay (see route map).
- **Components → `app/components/launchpad/`:** `launch-form.tsx` (one-screen
  pump-style create: name/ticker/inline image upload, folded socials, automatic
  background suffix grind, inline review + costs, one launch button),
  `launch-card.tsx`, `bonding-progress.tsx` (progress toward the 85 SOL
  graduation read live from Global), `replay.tsx`, `ui.tsx` (toast context),
  and `curve-trade-panel.tsx` (written fresh on the CommandDeck skeleton:
  quick amounts, slippage min-out, position auto-create via InitPosition in
  the same flow, legacy-curve warning, graduated state).
- **Tests → `tests/launchpad-*.test.ts`:** grind, launchForm, layout,
  legacyLayout (carries the REAL 408 B byte fixture of the dev's Dec 10 curve
  `DkWzqwDR3a8Q9W9t1jhBPTBLa84tcG4XxvTZXnmVWeXS` — the regression proving that
  launch decodes and surfaces), metadata, quote, register.

## Route map

Pages (Lever surface unchanged): `/` (Trade/arena), `/liquidity`,
`/leaderboard`, `/privacy`, `/oracle`, `/poly`.

Launchpad pages (new, under the Lever shell with a "Mainnet · Lean Curve" badge):

| Route | What |
| --- | --- |
| `/launchpad` | Launches feed — New / Raised / Graduated tabs, listener status line |
| `/launchpad/launch` | One-screen launch form |
| `/launchpad/coin/[mint]` | Coin page — PythPriceChart on curve candles, bonding progress, Curve buy/sell panel, chart/replay/trades tabs, timeframe selector |

Launchpad API:

| Route | What |
| --- | --- |
| `GET /api/launchpad/launches` | Feed (all curves, both layouts, no suffix filter) |
| `POST /api/launchpad/launches/register` | Register-on-confirm (server verifies the create tx on-chain) |
| `POST /api/launchpad/upload` | Image file upload (or imageUrl) + metadata JSON assembly/hosting |
| `GET /api/launchpad/files/[id]` | Serves uploaded images / metadata JSON |
| `GET /api/launchpad/coins/[mint]` | Live coin state (chain first, store for socials) |
| `GET /api/launchpad/coins/[mint]/candles` | Candle series for the chart |
| `GET /api/launchpad/coins/[mint]/trades` | Trade tape |
| `GET /api/launchpad/coins/[mint]/replay` | Replay series |

## Config / RPC

- Curve program + Global are compile-time constants in
  `app/lib/launchpad/program/constants.ts`; graduation terms (85 SOL graduation,
  6 SOL migration fee, 0.1 SOL min liquidity, 0.25 SOL crank top-up) are read
  live from the on-chain Global, not hard-coded in the UI.
- RPC: server-side `LAUNCHPAD_RPC_URLS` (comma-separated) wins, then
  `NEXT_PUBLIC_RPC_URL`, then keyless public defaults
  (`solana-rpc.publicnode.com`, `solana.publicnode.com`). The launchpad shell
  nests its own **mainnet** `ConnectionProvider` (root `SolanaProvider` defaults
  to MagicBlock devnet for the game) using `NEXT_PUBLIC_LAUNCHPAD_RPC_URL` or
  the same keyless default. **No keyed RPC URL is embedded in any client code.**

## Verification (gate)

- `pnpm build` — **green.** Full route table compiles incl. all launchpad pages
  and all 8 launchpad API routes; TypeScript check passes.
- `pnpm test` — **192 passed, 3 skipped, 0 failed** (43 files passed, 3 files
  skipped: the pre-existing live-devnet and Helius smoke tests). Includes the
  41 ported launchpad tests (register 10, launchForm 8, quote 7, layout 5,
  grind 4, legacyLayout 4, metadata 3). The two file-serving/upload routes were
  added after that test run; they are covered by the build's type check and are
  additive routes no existing test touches.
- Known wart: on this VM, pnpm's final lockfile write hit a chown EPERM
  (the EDQUOT-era home volume). `package.json` records the two added direct
  deps (`bs58` 6.0.0, `@noble/ed25519` 2.3.0 — both already in the tree as
  transitive resolutions at those exact versions), but the lockfile's importer
  section was not updated. First `pnpm install` on a normal filesystem syncs
  it; a `--frozen-lockfile` install before that sync would complain.

## What works end-to-end in code

- Feed → coin page → chart/trades/replay data flow against the ported listener
  + store + live RPC reads; the one real mainnet curve in existence (the dev's
  legacy 408 B Dec 10 launch, mint `6pkKDRS4qCpjoiJS2FcZuaRATCZmrEWibSDKjNPbL5yB`)
  decodes and surfaces (fixture-tested with its real bytes).
- Launch flow: form → upload/metadata hosting → suffix grind (worker) →
  CreateCurve tx assembly with suffix asserted in the builder → wallet sign →
  register-on-confirm → appears in feed. All steps exist and type-check; the
  signing step itself is untested (below).
- Buy/sell: quote math unit-tested against the source app's vectors; panel
  builds InitPosition (when needed) + Buy/Sell with slippage min-out as one
  wallet-signed flow.

## Untested / not built / blocked

- **Live wallet signing and the first real launch through this UI — untested.**
  No transaction was ever built against a connected wallet, signed, or sent
  (per the task constraints). Phantom in the dev's browser auto-approves — the
  first live test should be a deliberate, watched click, not a diagnostic one.
- **Legacy-curve trading end-to-end — untested on-chain.** The 408 B layout
  decodes and quotes; whether every instruction behaves identically against a
  legacy curve account has only fixture-level coverage.
- **Settlement/graduation crank — not wired in the UI.** Migrate/Redeem
  builders are ported, but there is no crank/keeper loop and no settle UI;
  a curve that reaches 85 SOL will show as graduated but nothing here migrates
  it to Raydium CPMM yet.
- **Tape (pump.fun) venue — not built** in this track (it was out of scope for
  the Lever fusion; only the native Curve venue is wired).
- **Chat/replies on the coin page — not included** (the source app's chat was
  unmoderated; not carried over).
- **Store durability:** the JSON document store + local file storage are fine
  for this exploratory build; a real deployment wants a database + object
  storage, and `LAUNCHPAD_DATA_DIR` on a persistent volume.
- **Deployment — intentionally not done.** No deploy, no push; the branch
  exists only in this worktree.

## GeckoTerminal market data (added 2026-12-12, dev order "use CG_API_KEY and add GeckoTerminal API V2")

- **Client:** `app/lib/launchpad/server/geckoterminal.ts` — GeckoTerminal Public
  API v2 (`https://api.geckoterminal.com/api/v2`, overridable via `GT_BASE_URL`),
  pinned version header `Accept: application/json;version=20230203` on every
  request. Key from env `CG_API_KEY`, sent as `x-cg-pro-api-key` only when set;
  keyless against the public API otherwise. **Key hunt 2026-12-12: no
  CG_API_KEY / COINGECKO_API_KEY exists on any of the 65 services in our Render
  workspace — the integration ships keyless-capable; setting CG_API_KEY on the
  lever-launchpad service is the dev's step.**
- **Rate discipline:** 60 s in-memory cache + serialized throttle (8 upstream
  calls/min keyless, 30/min keyed) — inside the public ~10/min limit. Upstream
  errors surface as `GtError` → routes return 502 with the upstream status; no
  fabricated data anywhere.
- **Routes:** `GET /api/launchpad/market/trending`, `/new`, `/token-pools`,
  `/ohlcv`, `/price` (normalized JSON: pools with USD price/FDV/reserve/24h
  volume+txns, OHLCV as ascending `{time,open,high,low,close,volume}` bars,
  simple prices with missing addresses as `null`).
- **Wiring:** the coin route (`/api/launchpad/coins/[mint]`) now carries a
  `market` field — the token's top GeckoTerminal pool (real data once a curve
  graduates to a tracked DEX); `null` pre-graduation or on upstream error.
  Pyth remains Lever's primary price source; this is complement/fallback only.
- **Tests:** `tests/launchpad-geckoterminal.test.ts` — 11 tests (headers,
  version pin, keyless vs keyed, base-URL override, pool normalization, cache
  hit, throttle spacing, error surfacing, OHLCV ordering, price map). Full
  suite after the change: 203 passed / 3 skipped; build green with all five
  market routes in the route table.
