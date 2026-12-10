import * as fs from "node:fs";
import * as path from "node:path";

export interface TraceRecord {
  ts: string;
  task_id: string;
  run_id: string;
  config: string;
  policy_version: string;
  level: "call" | "subtask";
  turn: number;
  engine: {
    name: string;
    inputs: Record<string, unknown>;
    output: {
      model: string;
      effort: string;
      confidence: number;
    };
  };
  floor_applied: boolean;
  rule_fired: string;
  estimate: {
    stay_cost: number;
    switch_cost: number;
    prefix_tokens: number;
    cache_warm: boolean;
    prices_source: string;
  };
  decision: {
    model: string;
    effort: string;
    switched: boolean;
  };
  served_model: string;
  usage: {
    cached_in: number;
    uncached_in: number;
    cache_write: number;
    out: number;
    latency_ms: number;
  };
  outcome: string | null;
  subtask_spec_chars?: number;
}

export class TraceWriter {
  private readonly filePath: string;
  readonly records: TraceRecord[] = [];

  constructor(filePath: string) {
    this.filePath = filePath;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }

  append(record: TraceRecord): void {
    this.records.push(record);
    fs.appendFileSync(this.filePath, JSON.stringify(record) + "\n", "utf-8");
  }

  finalizeOutcome(outcome: string): void {
    if (this.records.length === 0) return;
    const updated = this.records.map((r) => ({ ...r, outcome }));
    fs.writeFileSync(
      this.filePath,
      updated.map((r) => JSON.stringify(r)).join("\n") + "\n",
      "utf-8"
    );
  }
}
