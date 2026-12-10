# Executive Memo to VP Engineering (`MEMO.md`) — DRAFT

> **DRAFT**: Pending Phase 4 held-out SWE-rebench results (`HELDOUT.md`).

**Recommendation:** **Hold adoption pending held-out SWE-rebench evaluation** (do not deploy to all 220 engineers until Friday's `HELDOUT.md` runs complete and confirm net savings at acceptable pass rate).

## What Was Built
We built a TypeScript routing plugin for Pi (`@earendil-works/pi-coding-agent@1.8.0`) governed by a single human-readable policy (`policy/policy.yaml`, `POLICY.md`). It routes across a 2-provider pool (`google/gemini-4-hydrogen` / `gemini-4-carbon` Strong vs. `openrouter/openai/gpt-5-nano` Cheap, 30x–80x cheaper input) and adjusts reasoning effort.

## Key Technical Findings So Far
1. **Warm-cache switching is dangerous**: Switching models on a warm 60k-token prefix costs ~5x more on the switch call than staying; `pricing.ts` gates switches on payback over remaining calls.
2. **Effort tuning is cache-safe on `openai/gpt-5-nano`**: Phase 0 E2 showed `low -> high` effort preserved **98.9%** of cached tokens (`11,648 / 11,780`), so we prefer effort changes over model switches when possible.
3. **Cross-provider escalation constraint**: Switching mid-session from OpenRouter to Gemini after a tool call fails with HTTP 400 (`missing thought_signature`); our policy blocks that switch and isolates escalations via the `delegate` tool.

## What an Engineer Sees & How to Stop It
- **`/route`**: Plain-English explanation of the last 5 routing decisions.
- **`/route receipt`**: Actual routed cost vs. `ESTIMATE` if pinned to Strong.
- **`/route off`**: Immediately pins one model and disables routing.
- **Safety**: `payments/**` and `auth/**` are locked to Strong *after* the routing engine runs (`policy.ts`), so untrusted ticket text cannot downgrade sensitive code.
