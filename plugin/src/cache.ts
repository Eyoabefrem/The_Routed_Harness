/**
 * Tracks warm/cold prompt-cache state across turns and compaction boundaries.
 */
export class CacheTracker {
  private lastCallMs: number | null = null;
  cacheMarkedCold = true;
  compactionCount = 0;

  secondsSinceLastCall(nowMs = Date.now()): number {
    if (this.lastCallMs === null) return Number.POSITIVE_INFINITY;
    return Math.max(0, (nowMs - this.lastCallMs) / 1000);
  }

  recordCallComplete(nowMs = Date.now()): void {
    this.lastCallMs = nowMs;
    this.cacheMarkedCold = false;
  }

  recordModelSwitch(): void {
    this.cacheMarkedCold = true;
  }

  recordCompaction(): void {
    this.compactionCount += 1;
    this.cacheMarkedCold = true;
  }
}
