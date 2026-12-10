import * as fs from "node:fs";
import * as path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/**
 * E4 probe: 3 Gemini turns with tool calls -> switch to Cheap -> switch back to Gemini.
 * Logs served_model, HTTP status, cached/uncached tokens, and any 400 errors.
 */
export default function e4Probe(pi: ExtensionAPI): void {
  const logPath = process.env.E4_LOG_PATH || "/workspace/docs/raw/e4_probe.jsonl";
  const cheapModel = process.env.E4_CHEAP_MODEL || "openrouter-capped/openai/gpt-5-nano";
  const geminiModel = process.env.E4_GEMINI_MODEL || "google/gemini-3.8-flash";
  let turn = 0;

  const log = (rec: Record<string, unknown>) => {
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.appendFileSync(logPath, JSON.stringify({ ts: new Date().toISOString(), ...rec }) + "\n");
  };

  pi.on("turn_start", async (_ev, ctx) => {
    turn += 1;
    log({
      event: "turn_start",
      turn,
      targetModel: ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : null,
    });
  });

  pi.on("after_provider_response", async (ev) => {
    log({ event: "after_provider_response", turn, status: ev.status });
  });

  pi.on("message_end", async (ev) => {
    const msg = ev.message as Record<string, unknown>;
    if (msg?.role !== "assistant") return;
    log({
      event: "assistant_message_end",
      turn,
      served_model: `${String(msg.provider)}/${String(msg.model)}`,
      stopReason: msg.stopReason,
      errorMessage: msg.errorMessage ?? null,
      usage: msg.usage,
    });
  });

  pi.on("turn_end", async (_ev, ctx) => {
    if (turn === 3) {
      const [prov, ...rest] = cheapModel.split("/");
      const target = ctx.modelRegistry.find(prov, rest.join("/"));
      const ok = target ? await pi.setModel(target) : false;
      log({ event: "switch_to_cheap", after_turn: turn, target: cheapModel, ok });
    } else if (turn === 4) {
      const [prov, ...rest] = geminiModel.split("/");
      const target = ctx.modelRegistry.find(prov, rest.join("/"));
      const ok = target ? await pi.setModel(target) : false;
      log({ event: "switch_back_to_gemini", after_turn: turn, target: geminiModel, ok });
    }
  });
}
