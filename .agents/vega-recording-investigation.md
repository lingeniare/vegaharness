# VEGA snapshot-recording investigation — state (2026-12-02)

## Goal
Enable non-interactive harness runs (snapshot recording, e2e) against api.vega.chat with the user's key.
DEEPSEEK_API_KEY was never fundamentally required — it's the legacy env name of the credential seam.

## Established facts
- User key sk-apivega-ad0dd...ac3e works; baseURL https://api.vega.chat/api/v1; 419 models OR-format
  (z-ai/glm-5.4, deepseek/deepseek-v4.1-flash, ...); usage.cost present in responses.
- connect-app.md: vegaharness is a registered client_id; sk-apivega keys are per-app managed keys.
- Key written: repo `.env` has DEEPSEEK_API_KEY=<key>; `~/.dsh/.env` has DEEPSEEK_BASE_URL (repo .env rejects it by design).
- Grant written to `~/.dsh/.credentials.yaml` under `records:` → `vega-account/default` kind:grant
  payload {version:1, token, issuer: https://api.vega.chat} — VERIFIED parses with repo's parseCredentialsDocument (.artifacts/probe-creds.ts).
- deepseek transport (deepseek-official route) INCOMPATIBLE with vega: "Invalid Anthropic Messages API request" regardless of model.
- Correct path: production api-vega route = llm-vega-account VegaAdapter over pi-ai transport, account-managed key.
- Overlay `.artifacts/vega-model.overlay.yml` sets agent-default-model provider api-vega model deepseek/deepseek-v4.1-flash.

## THE BUG being debugged
`pnpm dsh --profile headless --patch .artifacts/vega-model.overlay.yml "Reply with exactly: ok"` fails:
`INVALID_CONFIG: llm-pi-ai: provider "api-vega" resolves no models` (resolveProfiles entries.length===0).
- Listing load only starts when credential resolves (listing-cache.ts view() line 91: headers!==undefined).
- Debug patch in VegaAccount.resolveManagedToken printed NOTHING → credential chain never invoked →
  VegaAdapter methods never called → error likely from dormant llm-pi-ai twin or earlier resolution.
- Service registration: VegaAccount extends DeepSeekAccount, super(ctx) registers 'deepseekAccount' — should be fine.
- llm-vega-account IS in base cordis.patch.yml; headless inherits base fully.
- Composition: credentials-local mounted; llm-pi-ai dormant (zero routes); llm-deepseek-api-key; llm-vega-account.

## IN PROGRESS — next exact step
Backups made: .artifacts/vega-account-index.backup.ts, .artifacts/llm-vega-index.backup.ts.
Debug patch IN PLACE in packages/credentials/vega-account/src/index.ts resolveManagedToken (console.error [vega-debug]) — MUST REVERT from backup when done.
NEXT: instrument packages/llm/llm-vega-account/src/index.ts at apply()/VegaAdapter constructor/profiles()
(line 96 profiles, 108 constructor, 128 registration) with console.error tags, rerun same dsh command,
observe whether plugin loads/adapter constructs/profiles called. That pinpoints the broken link.

## After fix
- Decide product-correct default model (deepseek-flash default is broken vs vega for real users too — 404).
- Re-record affected snapshots (test:snapshot:record) for F4/F9/F10 changes; verify keyless replay.
- Revert debug patches; delete .agents/vega-recording-investigation.md and .artifacts probes when done.
- Tier-1 work is COMMITTED (91d5519323); open: build:check test-plane repair (463 pre-existing+feature errors).

## DECISIVE FINDINGS (round 2)
- Instrumented VegaAccount constructor + Service.init: NEITHER runs in headless — plugin never instantiates.
- llm-vega-account DOES load (VegaAdapter constructs), but ctx.get('deepseekAccount') === undefined.
- Hypothesis chain: VegaAccount inject = ['credentials','authorization']. `authorization` service
  (browser/device-flow OAuth) likely fails to load in headless (no webserver/loopback) → dependency
  failure drops deepseek-account too. VERIFY: check what authorization needs; grep loader logs.
- deepseek-auth DOES work in headless (deepseek transport reached vega, got real 404 for bad model id)
  → the env-key seam functions; only the deepseek TRANSPORT dialect is incompatible with vega
  ("Invalid Anthropic Messages API request" for any model).
- Solution options: (A) fix deepseek transport compat with vega — unknown depth;
  (B) llm-vega-account fallback: resolve key via credentials store / deepseek-auth when account service
  absent — arguably correct product behavior for headless fork usage (user decision);
  (C) test-only overlay composition.
- Debug patches STILL IN PLACE in: packages/credentials/vega-account/src/index.ts (4 console.error sites),
  packages/llm/llm-vega-account/src/index.ts (3 sites). Backups: .artifacts/vega-account-index.backup.ts,
  .artifacts/llm-vega-index.backup.ts. MUST REVERT before finishing.

## SOLVED — live inference works (2026-12-02)
Root cause chain: VegaAccount service NEVER instantiates in headless composition (constructor/init
never run — instrumented proof). Therefore ctx.get('deepseekAccount') === undefined, credential
chain dead, listing cache never loads (view() requires headers!==undefined), profiles resolve empty,
INVALID_CONFIG. Why the service doesn't instantiate remains UNRESOLVED (inject deps credentials+
authorization both present; possibly loader lazily instantiates only injected services — unverified).

FIX APPLIED in packages/llm/llm-vega-account/src/index.ts (product changes, tsc clean):
1. Account binding falls back to resolveCredentialRef(ctx, 'VEGA_API_KEY'|'DEEPSEEK_API_KEY') when
   the account service is absent or signed out — mirrors deepseek-auth ordering semantics.
   Synthesizes {token, reject: noop, revoked: neverRevoked}.
2. Listing cache credential falls back to {} (anonymous) when no credential — endpoint is public.
VERIFIED: `pnpm dsh --profile headless --patch .artifacts/vega-model.overlay.yml "Reply with exactly: ok"`
→ prints `ok`. Listing 419 models loads. tsc --noEmit clean. Package has NO tests dir (pre-existing).
Debug patches all reverted/removed; backups remain in .artifacts/ (delete at cleanup).

## REMAINING for snapshot recording
- How do snapshot scenarios pick up model/provider? Recording uses shipped profiles over ACP.
  Default is deepseek-official/deepseek-flash — incompatible with vega. Need: overlay mechanism in
  recording harness OR product default change (user decision pending).
- Re-record affected snapshots (F4/F9/F10), verify keyless replay, ensure no key/bearer captured.
- OPEN: investigate why VegaAccount never instantiates in headless (affects production too?).
- OPEN USER DECISION: shipped default provider/model — deepseek-official/deepseek-flash is broken
  against vega for real users; fork likely should default to api-vega + a valid OR-style model id.

## UPDATE (session 2) — committed + platform boundary established
- COMMIT e30b58c056: env credential fallback + anonymous listing + full pricing pipeline.
  Live-verified: session logs carry real usage.cost (input/output/cacheRead, total $0.000255783
  on a trivial run) — F8 complete on the fork's primary provider.
- Tests: llm-pi-ai catalog+config 101/101 (incl. new cost-resolution test), llm-deepseek listing 107/107.
  Pre-existing unrelated: adapter.spec.ts imports missing dsh-tool-executor-native (merge damage).
- SNAPSHOT RECORDING IS BLOCKED ON WINDOWS — not feature debt:
  * ACP replay diffs show pwsh-vs-bash composition differences (tool:pwsh order 1010 vs tool:bash 1000),
    Windows paths fail {{cwd}} normalization, web tools absent — recordings made here would be
    Windows-flavored and WRONG for the corpus (lane is macOS/Linux per snapshots/AGENTS.md).
  * 3 symlink sidecars checkout as text files on Windows (core.symlinks=false, no developer mode);
    local copy-over workaround verified the pinning test then passes — reverted with git checkout.
  * WSL is NOT installed. Options: user installs WSL2 (wsl.exe --install, admin+reboot), use a
    Linux/macOS machine, or accept the debt.
- llm-replay registration in cordis.snapshot.yml files hardcodes deepseek-official provider;
  recording with api-vega requires per-composition replay registration updates (migration design ready:
  model.cordis.yml already reads DSH_SNAPSHOT_PROVIDER/MODEL from session headers — provider-agnostic).

## TRANSPORT BISECT COMPLETE — user chose path A (patch deepseek transport)
Earlier "fundamentally incompatible" conclusion was WRONG. Vega natively serves Anthropic Messages
API at /api/v1/messages (user-confirmed, curl-proven HTTP 200). Exact bisect:
- thinking:{type:enabled} WITHOUT budget_tokens (what transport sends) → HTTP 400 zod:
  "thinking.budget_tokens: expected number, received undefined" — THE ONLY incompatibility
- + budget_tokens → 200; + output_config:{effort:max} → 200 (passes validation fine);
  thinking:disabled → 200. Upstream provider behind vega: "Relace".
- Model ids must be OR-style: deepseek-v4-flash → 404; deepseek/deepseek-v4.1-flash works.
FIX DESIGN (chosen): budget_tokens = max(1024, maxTokens-1) — non-constraining legal cap since
output_config.effort already controls real thinking intensity upstream; behavior unchanged everywhere.
Anthropic constraint: 1024 ≤ budget_tokens < max_tokens.
IN PROGRESS: patching packages/llm/llm-deepseek/src/serialize.ts line ~155 thinking object;
extract maxTokens into const first. Then: overlay test with deepseek-official + OR-model-id
(needs models list override in overlay since deepseek route validates ids against configured listing),
verify harness end-to-end, run llm-deepseek serialize tests, commit.

## PROGRESS: budget patch works — request accepted. New error is response-side
serialize.ts patched (budget_tokens = max(1024, maxTokens-1)), wire-types.ts type updated,
tsc clean, serialize.spec 89/89. Committed nothing yet (uncommitted in tree).
Overlay .artifacts/vega-deepseek-route.overlay.yml: llm-deepseek models OR-ids + agent-default-model
deepseek-official/deepseek-v4.1-flash. Result: NEW error `MALFORMED_RESPONSE: DeepSeek Messages
stream: invalid cache_read_input_tokens` — response validation, not request. NEXT: inspect what vega
streams in usage fields (probably null/string/missing vs strict number) and reconcile the validator.

## DONE (committed 6859568db7): deepseek transport vega-compatible end-to-end
Commits: e30b58c056 (pi-ai credentials+pricing) + 6859568db7 (deepseek transport).
6859568db7 files: llm-deepseek README, serialize.ts (budget_tokens=max(1024,maxTokens-1)),
translate.ts (null usage = absent), wire-types.ts, serialize.spec, stream.spec.
Verified: 700/700 llm-deepseek specs, tsc clean, end-to-end `ok` through deepseek-official
route against api.vega.chat with OR-style model ids (overlay .artifacts/vega-deepseek-route.overlay.yml).
NOTE: network to vega flaky from this host (curl 000 timeouts ~50%); harness retries land eventually.
OPEN: (1) snapshot recording migration now = cordis.yml model-id updates to OR-style
(deepseek/deepseek-v4.1-flash) + re-record on linux/macOS lane (Windows lane still invalid);
(2) replay-exit:1 unanalyzed; (3) real DeepSeek platform acceptance of budget_tokens unverified
(e2e needs DEEPSEEK_BASE_URL unset) — spec-compliant so low risk; user plans deepseek removal anyway;
(4) unused oxlint-disable at llm-pi-ai/src/catalog.ts:368 still pending cleanup.
