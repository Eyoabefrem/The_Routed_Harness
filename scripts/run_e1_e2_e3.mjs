/**
 * Phase 0 Experiments E1 & E3 runner (inside Docker container).
 * Saves raw provider responses to docs/raw/.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";

const RAW_DIR = path.resolve("docs/raw");
fs.mkdirSync(RAW_DIR, { recursive: true });

const CHEAP_MODEL = process.env.PHASE0_CHEAP_MODEL || "openai/gpt-5-nano";
const STRONG_GEMINI_MODEL = process.env.PHASE0_STRONG_GEMINI_MODEL || "gemini-3.8-flash";

function runE1AndE3Pi() {
  const reverse = process.env.PHASE0_DIRECTION === "reverse";
  const logPath = path.join(RAW_DIR, reverse ? "e1_reverse_probe.jsonl" : "e1_probe.jsonl");
  if (fs.existsSync(logPath)) fs.unlinkSync(logPath);

  const piDir = "/tmp/phase0-pi-dir";
  fs.mkdirSync(piDir, { recursive: true });
  fs.writeFileSync(
    path.join(piDir, "models.json"),
    JSON.stringify(
      {
        providers: {
          "openrouter-capped": {
            baseUrl: "https://openrouter.ai/api/v1",
            apiKey: "$OPENROUTER_API_KEY",
            api: "openai-completions",
            models: [
              {
                id: CHEAP_MODEL,
                name: CHEAP_MODEL,
                reasoning: true,
                input: ["text"],
                cost: { input: 0.05, output: 0.4, cacheRead: 0.005, cacheWrite: 0 },
                contextWindow: 400000,
                maxTokens: 4096,
              },
            ],
          },
        },
      },
      null,
      2
    )
  );

  const env = {
    ...process.env,
    PI_CODING_AGENT_DIR: piDir,
    PHASE0_LOG_PATH: logPath,
    PHASE0_SWITCH_MODEL: reverse ? `openrouter-capped/${CHEAP_MODEL}` : `google/${STRONG_GEMINI_MODEL}`,
  };

  const prompt =
    "First, use the bash tool to run `echo step1`. After you see the output, use the bash tool again to run `echo step2`, then reply DONE.";

  const res = spawnSync(
    "pi",
    [
      "--print",
      "--mode",
      "json",
      "--provider",
      reverse ? "google" : "openrouter-capped",
      "--model",
      reverse ? STRONG_GEMINI_MODEL : CHEAP_MODEL,
      "--extension",
      path.resolve("plugin/src/phase0_probe.ts"),
    ],
    { input: prompt, env, encoding: "utf-8", maxBuffer: 10 * 1024 * 1024 }
  );

  fs.writeFileSync(path.join(RAW_DIR, reverse ? "e1_reverse_stdout.jsonl" : "e1_pi_stdout.jsonl"), res.stdout || "");
  if (res.stderr) fs.writeFileSync(path.join(RAW_DIR, reverse ? "e1_reverse_stderr.log" : "e1_pi_stderr.log"), res.stderr);
  console.log("E1/E3 Pi exit code:", res.status);
}

runE1AndE3Pi();
