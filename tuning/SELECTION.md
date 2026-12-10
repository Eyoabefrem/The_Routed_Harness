# Engine Selection (`tuning/SELECTION.md`)

## Pre-Registered Selection Rule (D8)
> **Best** = whichever engine (`rules` or `llm`) achieves the **lower cost per passed task** on the tuning set ([`tuning/IDS.md`](IDS.md)) at **no worse pass rate**. If tied, the simpler engine (`rules`) wins.

## Status
- **Tuning runs**: **PENDING** (paused to preserve Free-Tier Gemini quota for held-out evaluation).
- **Provisional default**: `rules` (`plugin/src/engines/rules.ts`), as it is zero-LLM, deterministic, and adds no extra decision-call latency or token cost.
- Once tuning runs on `tuning/IDS.md` complete, record the exact tuning table here and tag `v-final-policy` before running `HELDOUT.md`.
