/**
 * Tracks runtime signals from Pi tool executions and turns.
 */
export class SignalTracker {
  private touched = new Set<string>();
  private editCounts = new Map<string, number>();
  private editedSinceLastTest = false;

  failedCommandStreak = 0;
  failingTestsAfterEdit = false;
  sameRegionEdits = 0;
  turnsWithoutProgress = 0;
  cleanTurnsWithPassingTests = 0;
  hasPriorToolCalls = false;

  private turnHadProgress = false;

  get touchedPaths(): string[] {
    return Array.from(this.touched);
  }

  recordToolExecution(toolName: string, args: Record<string, unknown> | undefined, isError: boolean): void {
    this.hasPriorToolCalls = true;

    const filePath = typeof args?.path === "string" ? args.path : undefined;
    if (filePath) {
      this.touched.add(filePath);
    }

    if (toolName === "edit" || toolName === "write") {
      if (filePath) {
        const next = (this.editCounts.get(filePath) ?? 0) + 1;
        this.editCounts.set(filePath, next);
        if (next > this.sameRegionEdits) {
          this.sameRegionEdits = next;
        }
      }
      if (!isError) {
        this.editedSinceLastTest = true;
        this.turnHadProgress = true;
      }
    }

    if (toolName === "bash") {
      const cmd = typeof args?.command === "string" ? args.command : "";
      const isTestCmd = /\b(pytest|vitest|jest|npm test|node --test|cargo test|go test|unittest)\b/i.test(cmd);

      if (isError) {
        this.failedCommandStreak += 1;
        this.cleanTurnsWithPassingTests = 0;
        if (isTestCmd && this.editedSinceLastTest) {
          this.failingTestsAfterEdit = true;
        }
      } else {
        this.failedCommandStreak = 0;
        if (isTestCmd) {
          this.failingTestsAfterEdit = false;
          this.editedSinceLastTest = false;
          this.turnHadProgress = true;
          this.cleanTurnsWithPassingTests += 1;
        }
      }
    }
  }

  endTurn(): void {
    if (this.turnHadProgress) {
      this.turnsWithoutProgress = 0;
    } else {
      this.turnsWithoutProgress += 1;
      if (this.failedCommandStreak > 0 || this.failingTestsAfterEdit) {
        this.cleanTurnsWithPassingTests = 0;
      }
    }
    this.turnHadProgress = false;
  }
}
