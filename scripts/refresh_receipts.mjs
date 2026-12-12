/**
 * Refresh routed-receipt.txt next to every routed-traces.jsonl under given directories
 * using the exact formatTaskReceipt() implementation in plugin/src/ui.ts.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { loadPolicy, loadPriceTable } from "../plugin/src/policy.ts";
import { formatTaskReceipt } from "../plugin/src/ui.ts";

function walkTraces(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkTraces(full, out);
    } else if (entry.isFile() && entry.name === "routed-traces.jsonl") {
      out.push(full);
    }
  }
  return out;
}

const policy = loadPolicy(path.resolve("policy/policy.yaml"));
const prices = loadPriceTable(path.resolve("policy/prices.json"));
const roots = process.argv.slice(2).length > 0 ? process.argv.slice(2) : ["runs/A", "runs/B", "runs/Best"];

let count = 0;
for (const root of roots) {
  for (const tf of walkTraces(path.resolve(root))) {
    const lines = fs.readFileSync(tf, "utf-8").split(/\r?\n/).filter((l) => l.trim().length > 0);
    const records = lines.map((l) => JSON.parse(l));
    const receipt = formatTaskReceipt(records, prices, policy.models.strong.id);
    const receiptPath = path.join(path.dirname(tf), "routed-receipt.txt");
    fs.writeFileSync(receiptPath, receipt + "\n", "utf-8");
    count += 1;
  }
}
console.log(`Refreshed ${count} routed-receipt.txt file(s) via plugin/src/ui.ts.`);
