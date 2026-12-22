# Temporal Rift game client

Browser gameplay client for Temporal Rift, using React, TypeScript, Vite and a retained 2D DOM/SVG presentation.

The first milestone is a complete human-playable game for three to five authenticated players and all five factions: invitations/lobbies, private seven-to-five hand selection, three action rounds, faction specials and knowledge, reactive paradox resolution, authoritative results and reload recovery.

## Development

Requires Node.js 22.12 or later.

```bash
cp public/config.js.example public/config.js # then fill in a reachable API/OIDC configuration
npm run dev
```

`npm run dev` first runs `npm ci` whenever `package-lock.json` differs from the one `node_modules` was installed
from (fresh clone, or a pull that changed dependencies), so the dev server never starts against stale packages. On
Windows, stop a running dev server before pulling such a change: it keeps `node_modules` files locked.

`public/config.js` is gitignored and read at startup as `window.__APP_CONFIG__` (see
`src/config/appConfig.ts`) — this is the same mechanism the built image uses in production,
generated there from environment variables instead of hand-edited.
Set `illustrationSkin` to `board` or `engraving` to choose the catalog artwork treatment.
It defaults to `board`. Container deployments can set `APP_ILLUSTRATION_SKIN` to the same values.

The example targets the local stack started from the sibling `infrastructure` checkout
(`docker compose up -d`): the API is the dev server's own origin, and sign-in goes through that stack's
interactive test issuer at `http://localhost:9000/default`, which accepts any username and issues it as the
`preferred_username` the client prefills as your player name. The dev server forwards
each API path to its owning service with the same routing as the deployed edge, so the browser never makes a
cross-origin API call:

| Path | Service | Default target (override) |
|---|---|---|
| `/api/v1/games/{id}/state`, `/api/v1/games/{id}/history`, `/ws/` | read-service | `http://localhost:8082` (`READ_SERVICE_URL`) |
| `/api/v1/games/{id}/chains` | timeline-service | `http://localhost:8081` (`TIMELINE_SERVICE_URL`) |
| `/actuator/health`, every other `/api/` path | game-service | `http://localhost:8080` (`GAME_SERVICE_URL`) |

### API contracts

The HTTP client is generated from the backend's published OpenAPI contracts, never written by hand. Each
contract module is pinned in [`contracts.json`](contracts.json):

| Module | Used for |
|---|---|
| `session-api` | Lobbies: create, join, leave, start |
| `action-api` | Hand selection, declaration, action-round and paradox-resolution submissions |
| `projection-api` | The participant's game state |
| `scoring-api` | Final scores and score history |

```bash
npm run generate:api # download the pinned contracts and regenerate src/api/generated
npm run check:api    # the same, then fail if the committed client differs (CI runs this)
```

`generate:api` downloads each module's jar at its pinned version from GitHub Packages
(`io.github.temporal-rift:{module}:{version}`), verifies it against the published checksum and extracts its
`openapi/` specs into the gitignored `.contracts/` folder; the specs are never copied into this repository.
[`@hey-api/openapi-ts`](https://heyapi.dev) then generates a typed fetch SDK and Zod schemas per module into
`src/api/generated/`, which is committed so a contract bump shows up as a reviewable diff. Bump a module by
changing its version in `contracts.json`, running `npm run generate:api` and committing both. The download needs
`GITHUB_TOKEN` set to a token with `read:packages` (GitHub Packages requires one even for public packages) and fails
naming the variable when it is missing; CI passes the workflow token. Never edit
`src/api/generated/` by hand: `check:api` fails on any difference.

Server state (lobby, game state, scores, paradox status) lives in a [TanStack Query](https://tanstack.com/query)
cache: polling, backoff on failure (paused while the tab is hidden or offline) and cancellation come from the
query cache, every key is scoped to the signed-in player, and the cache is cleared on sign-out, session failure or
identity change. Commands are mutations that never retry blindly: a lost join, start or submission response is
reconciled against authoritative state before anything is retried or reported.

Every request and every response is validated against its contract at the client boundary, so a response that
breaks the pinned contract surfaces as a recoverable error instead of reaching the board. Requests go through
the authenticated fetch (Bearer token, sign-out on `401`), and problem-detail codes (e.g. `409-02`) map to the
same player-facing messages as before (`src/api/session.ts`, `action.ts`, `projection.ts`, `scoring.ts`).

### Pages and sign-in redirects

Each page has its own URL, so reloads, bookmarks and shared links land on the same page:

| Path | Page |
|---|---|
| `/` | Redirects to your started game, your lobby, or `/lobby` |
| `/lobby` | Create or join a game |
| `/lobbies/{lobbyId}` | One lobby; this is also the invitation link (legacy `/?game={lobbyId}` links still work) |
| `/games/{gameId}` | One game's board, action rounds and results |
| `/auth/callback` | OIDC redirect URI |

The routes are declared with [TanStack Router](https://tanstack.com/router) in `src/routing/router.tsx`: lobby
and game references in the path are checked against the server-issued reference pattern (an invalid one redirects
to `/lobby` or `/`), search params are validated with Zod schemas, and page loaders warm the query cache so a page
renders from it.

The OIDC client always uses the fixed redirect URI `{origin}/auth/callback` and post-logout URI `{origin}/`;
the page to return to after sign-in travels in the sign-in `state`, validated as an app-relative path. Register
exactly those two URIs with a real issuer. The local and E2E test issuers accept any redirect URI. Any server in
front of the built client must answer unknown paths with `index.html` (SPA fallback), as the `infrastructure`
edge configurations do; the Vite dev server does this by default.

Other checks, also run in CI:

```bash
npm run check:api
npm run typecheck
npm run lint
npm test
npm run build
```

The game page's illustrated board shows the caller's live participant state (era, round, phase and server-deadline countdown; roster names, public scores and hidden factions; own faction, score against the victory threshold and special uses; active events with public bands and their age; round progress; and the private hand) once the configured API is reachable and the player has signed in through the configured OIDC issuer (authorization code with PKCE, discovered from the issuer's own `.well-known/openid-configuration` and owned by the maintained `oidc-client-ts` SDK — no hand-rolled protocol code, and no dependency on one identity provider's own API conventions). During hand selection, that board area shows the caller's seven illustrated, graded offered cards, the authoritative deadline, and a five-card confirmation control; after acceptance or server expiry, it returns to the final read-only five-card hand. Sessions persist per browser context through the SDK's `localStorage`-backed user store, survive reload, renew silently via a requested refresh token on any issuer that honors `offline_access`, and clear private state on logout, session failure or identity change. Missing/invalid configuration, denied sign-in or a failed connectivity check surface a recoverable error instead of inventing player identity or game state. Player-name fields start with the `preferred_username` or `name` claim, or empty when the issuer supplies neither; the client never uses the email address as a name. Authenticated players can create a lobby, share its invitation link, join from it (the link opens a join form for that lobby that asks only for a player name), and start as host with a three-to-five-player roster; membership and host/start state are recovered from the server after reload, and lost join/start responses reconcile before any retry. Participant gameplay state polls with revision reconciliation, controlled backoff and perspective cancellation, reusing the shipped Bearer request helper for authenticated calls. Once a game ends, the client shows the published winner set, ending cause and final scores with permitted reveals only, displays readiness until complete final awards arrive, and recovers the same authoritative result after reload without deriving winners from score order. During an open declaration window the board labels the phase, counts down from the server expiry, and offers only the caller's eligible Rally or Momentum modes with event/outcome targets, an explicit confirmation, and a server-acknowledged decline that preserves the ordinary Round 1 action; a lost or rejected response reconciles the accepted declaration before any retry, and accepted declarations appear with the public declarations. During an open action round the board itself is where players act: they select a graded card in their hand or an owned faction special (unavailable ones show why), choose its targets directly on the board (an outcome or a source/target outcome pair on an event card, whole events, or opponents in the player strip), review the decision in the action rail and confirm it, or pass instead; a lost or rejected response reconciles accepted state before any retry, a rejection is shown without discarding the selection, and an accepted decision is shown from the server's record of it. The latest public round summary briefly expands on the board after a round closes and remains available through Last round summary; Keep summary open holds it for inspection. Terminal results replace the active futures and private hand in the board center, preserving Final results, Final scores, and Refresh results. Declaration controls sit directly beneath the phase instructions; paradox-resolution controls remain in their styled board area.

In two-slot games, the action rail presents independent card and faction choices, each with its own targets. The player commits both slots in one request or leaves either slot empty. A public Rally or Momentum declaration fixes the faction slot while leaving the card slot available. Jam can disable the faction slot without preventing card play. A reconnect recovers the caller's locked choices from the private receipt, and opponents see only public readiness until closure. Legacy games retain the single-action interaction, and paradox resolution retains its separate card-or-pass interaction.

Deploy a two-slot-capable client before creating two-slot games. Keep that capability available throughout the lifetime of those games, including reconnects and client rollbacks. A previous client that supports only single-slot actions cannot submit or recover two-slot plans. Validate client deployment and rollback compatibility in the [integrated rollout gate](https://github.com/temporal-rift/infrastructure/issues/179) before enabling the mode.

Objective-mark games additionally require a client that supports the objective edition, including Foresight modes and private catalog reservation recovery. Keep an objective-capable rollback version available until those games end. A two-slot client without objective support cannot safely commit or recover an objective Foresight choice.

Earned Scan probabilities appear beside their event outcomes, marked private with observation round and era-end expiry. The faction panel lists current-era Scan, Trace and Intercept results under "Your earned knowledge", preserving Mimic attribution and revealed card grades. Public Rally/Momentum declarations appear on their players and outcomes; Expose facts appear on their target players and signature events. Absent knowledge categories add no empty-state paragraphs.

[Human-playable game milestone](https://github.com/temporal-rift/game-client/milestone/1) · [Gameplay umbrella issue](https://github.com/temporal-rift/game-client/issues/11) · [Project board](https://github.com/orgs/temporal-rift/projects/4)

Start with [the client foundation](https://github.com/temporal-rift/game-client/issues/1) and [the illustrated board](https://github.com/temporal-rift/game-client/issues/2). Contracts, privacy corrections and owning-service prerequisites are tracked alongside the client work.

SVG provides vector artwork and connections; HTML/CSS provides readable text and interactive controls. Later playtesting and simulation work extends this interface without a planned renderer rewrite. Authoritative rules and visibility enforcement belong to the backend.

See the [delivery plan](docs/delivery-plan.md) and [vector gameplay concept](design/gameplay-board-concept.svg). The concept illustrates visual direction using sample state; it is not a screenshot of implemented gameplay.


Cards & factions opens a searchable reference in the lobby and during play. It covers every shared card, faction
and special ability with timing, targets, grade distinctions, scoring conditions and examples, without displaying
another player’s private information. Opening, searching and closing it preserves the current action draft.
The board explains the current phase, the player’s decision or waiting state, and what happens next. The countdown
is a decision limit with a warning near expiry. Normal server configuration allows five minutes to choose a hand,
three minutes per action round and two minutes for declarations and paradox reactions.

Declaration confirmation reviews the mode, event and outcome and explains its Round 1 action cost. Declines use the
authenticated action-api operation; the server advances after every eligible player decides. A lost decline response
offers an idempotent Retry decline and blocks an opposing declaration until the decision is recovered.
