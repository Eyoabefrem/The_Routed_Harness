import * as fs from "node:fs";
import * as path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/**
 * Minimal Phase 0 probe extension:
 * - Logs extension load, turn_start, model_select, thinking_level_select,
 *   provider_stream_event, after_provider_response, session_compact, turn_end.
 * - Optionally switches model after turn 1 when PHASE0_SWITCH_MODEL is set
 *   (format: "provider/modelId").
 */
export default function phase0Probe(pi: ExtensionAPI): void {
  const defaultLogPath = fs.existsSync("/logs/agent")
    ? "/logs/agent/routed-traces.jsonl"
    : "/tmp/phase0_probe.jsonl";
  const logPath = process.env.PHASE0_LOG_PATH || defaultLogPath;
  const switchTarget = process.env.PHASE0_SWITCH_MODEL || "";
  let turnCount = 0;
  let switched = false;

  const writeLog = (record: Record<string, unknown>) => {
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.appendFileSync(
      logPath,
      JSON.stringify({ ts: new Date().toISOString(), ...record }) + "\n"
    );
  };

  writeLog({ event: "extension_loaded", switchTarget: switchTarget || null });

  pi.on("turn_start", async (event, ctx) => {
    turnCount += 1;
    const currentModel = ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : null;
    writeLog({
      event: "turn_start",
      turn: turnCount,
      turnIndex: event.turnIndex,
      currentModel,
      thinkingLevel: pi.getThinkingLevel(),
    });
  });

  pi.on("model_select", async (event) => {
    writeLog({
      event: "model_select",
      source: event.source,
      previous: event.previousModel ? `${event.previousModel.provider}/${event.previousModel.id}` : null,
      next: `${event.model.provider}/${event.model.id}`,
    });
  });

  pi.on("after_provider_response", async (event) => {
    writeLog({
      event: "after_provider_response",
      turn: turnCount,
      status: event.status,
    });
  });

  pi.on("message_end", async (event) => {
    const msg = event.message as Record<string, unknown>;
    if (msg?.role === "assistant") {
      writeLog({
        event: "assistant_message_end",
        turn: turnCount,
        provider: msg.provider,
        model: msg.model,
        api: msg.api,
        usage: msg.usage,
      });
    }
  });

  pi.on("session_compact", async (event) => {
    writeLog({
      event: "session_compact",
      turn: turnCount,
      tokensBefore: event.compactionEntry.tokensBefore,
      willRetry: event.willRetry,
    });
  });

  pi.on("turn_end", async (_event, ctx) => {
    writeLog({
      event: "turn_end",
      turn: turnCount,
      currentModel: ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : null,
    });

    if (switchTarget && !switched && turnCount === 1) {
      const [provider, ...rest] = switchTarget.split("/");
      const modelId = rest.join("/");
      const target = ctx.modelRegistry.find(provider, modelId);
      if (target) {
        switched = true;
        const ok = await pi.setModel(target);
        writeLog({
          event: "setModel_called_in_turn_end",
          target: switchTarget,
          ok,
        });
      } else {
        writeLog({
          event: "setModel_target_not_found",
          target: switchTarget,
        });
      }
    }
  });
}
