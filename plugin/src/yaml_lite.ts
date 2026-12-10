/**
 * Minimal zero-dependency YAML subset parser for policy.yaml so the Pi extension
 * loads cleanly inside any isolated Harbor task container without external node_modules.
 * Supports comments (#), block mappings, block sequences (- item / - key: val),
 * inline arrays ([...]), inline objects ({...}), quoted strings, booleans, null, and numbers.
 */

interface YamlLine {
  indent: number;
  text: string;
}

function stripComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && line[i - 1] !== "\\") inDouble = !inDouble;
    else if (ch === "#" && !inSingle && !inDouble && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i).trimEnd();
    }
  }
  return line.trimEnd();
}

function splitTopLevel(inner: string, sep: string): string[] {
  const parts: string[] = [];
  let cur = "";
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && inner[i - 1] !== "\\") inDouble = !inDouble;
    else if (!inSingle && !inDouble) {
      if (ch === "[" || ch === "{") depth++;
      else if (ch === "]" || ch === "}") depth--;
      else if (ch === sep && depth === 0) {
        parts.push(cur.trim());
        cur = "";
        continue;
      }
    }
    cur += ch;
  }
  if (cur.trim() !== "") parts.push(cur.trim());
  return parts;
}

function splitKeyValue(text: string): [string, string] | null {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && text[i - 1] !== "\\") inDouble = !inDouble;
    else if (ch === ":" && !inSingle && !inDouble && (i + 1 === text.length || /\s/.test(text[i + 1]))) {
      return [text.slice(0, i).trim(), text.slice(i + 1).trim()];
    }
  }
  return null;
}

function parseScalarOrFlow(raw: string): unknown {
  const s = raw.trim();
  if (s.startsWith("[") && s.endsWith("]")) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return [];
    return splitTopLevel(inner, ",").map(parseScalarOrFlow);
  }
  if (s.startsWith("{") && s.endsWith("}")) {
    const inner = s.slice(1, -1).trim();
    const obj: Record<string, unknown> = {};
    if (!inner) return obj;
    for (const pair of splitTopLevel(inner, ",")) {
      const kv = splitKeyValue(pair);
      if (kv) obj[unquoteKey(kv[0])] = parseScalarOrFlow(kv[1]);
    }
    return obj;
  }
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  if (s === "true") return true;
  if (s === "false") return false;
  if (s === "null" || s === "~") return null;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  return s;
}

function unquoteKey(k: string): string {
  const s = k.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
}

function parseBlock(lines: YamlLine[], startIdx: number, baseIndent: number): [unknown, number] {
  if (startIdx >= lines.length) return [{}, startIdx];

  if (lines[startIdx].text.startsWith("- ") || lines[startIdx].text === "-") {
    const arr: unknown[] = [];
    let i = startIdx;
    while (i < lines.length && lines[i].indent === baseIndent && (lines[i].text.startsWith("- ") || lines[i].text === "-")) {
      const rest = lines[i].text.slice(1).trim();
      if (rest === "") {
        i++;
        if (i < lines.length && lines[i].indent > baseIndent) {
          const [val, nextI] = parseBlock(lines, i, lines[i].indent);
          arr.push(val);
          i = nextI;
        } else {
          arr.push(null);
        }
        continue;
      }
      const kv = splitKeyValue(rest);
      if (kv) {
        const itemIndent = lines[i].indent + 2;
        const synthetic: YamlLine[] = [{ indent: itemIndent, text: rest }];
        i++;
        while (i < lines.length && lines[i].indent >= itemIndent) {
          synthetic.push(lines[i]);
          i++;
        }
        const [obj] = parseBlock(synthetic, 0, itemIndent);
        arr.push(obj);
      } else {
        arr.push(parseScalarOrFlow(rest));
        i++;
      }
    }
    return [arr, i];
  }

  const obj: Record<string, unknown> = {};
  let i = startIdx;
  while (i < lines.length && lines[i].indent === baseIndent) {
    if (lines[i].text.startsWith("- ") || lines[i].text === "-") break;
    const kv = splitKeyValue(lines[i].text);
    if (!kv) {
      i++;
      continue;
    }
    const key = unquoteKey(kv[0]);
    const valText = kv[1];
    i++;
    if (valText === "") {
      if (i < lines.length && lines[i].indent > baseIndent) {
        const [nested, nextI] = parseBlock(lines, i, lines[i].indent);
        obj[key] = nested;
        i = nextI;
      } else {
        obj[key] = null;
      }
    } else {
      obj[key] = parseScalarOrFlow(valText);
    }
  }
  return [obj, i];
}

export function parseYaml(source: string): unknown {
  const lines: YamlLine[] = [];
  for (const rawLine of source.split(/\r?\n/)) {
    const cleaned = stripComment(rawLine);
    if (cleaned.trim() === "") continue;
    const indent = cleaned.length - cleaned.trimStart().length;
    lines.push({ indent, text: cleaned.trim() });
  }
  if (lines.length === 0) return {};
  const [result] = parseBlock(lines, 0, lines[0].indent);
  return result;
}
