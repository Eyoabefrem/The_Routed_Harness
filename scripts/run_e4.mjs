import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";

const RAW_DIR = path.resolve("docs/raw");
fs.mkdirSync(RAW_DIR, { recursive: true });
const logPath = path.join(RAW_DIR, "e4_probe.jsonl");
if (fs.existsSync(logPath)) fs.unlinkSync(logPath);

const piDir = "/tmp/e4-pi-dir";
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
              id: "openai/gpt-5-nano",
              name: "openai/gpt-5-nano",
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

const prompt = [
  "Do these 5 steps strictly one tool call per turn:",
  "1) Use bash to run `echo turn1`.",
  "2) Use bash to run `echo turn2`.",
  "3) Use bash to run `echo turn3`.",
  "4) Use bash to run `echo turn4`.",
  "5) Reply DONE.",
].join("\n");

const res = spawnSync(
  "pi",
  [
    "--print",
    "--mode",
    "json",
    "--no-session",
    "--provider",
    "google",
    "--model",
    "gemini-3.8-flash",
    "--extension",
    path.resolve("plugin/src/e4_probe.ts"),
  ],
  {
    input: prompt,
    env: { ...process.env, PI_CODING_AGENT_DIR: piDir, E4_LOG_PATH: logPath },
    encoding: "utf-8",
    maxBuffer: 10 * 1024 * 1024,
  }
);

fs.writeFileSync(path.join(RAW_DIR, "e4_stdout.jsonl"), res.stdout || "");
console.log("E4 exit code:", res.status);
