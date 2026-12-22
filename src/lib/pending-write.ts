/**
 * One write waiting out a debounce. Scheduling again replaces it; `flush` runs
 * it now, which is what a field leaving the screen needs: dropping the timer
 * there would lose whatever was typed in the last few hundred milliseconds.
 */
export class PendingWrite {
  private run: (() => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  schedule(run: () => void, delay: number): void {
    this.cancel();
    this.run = run;
    this.timer = setTimeout(() => this.flush(), delay);
  }

  cancel(): void {
    clearTimeout(this.timer);
    this.run = null;
  }

  flush(): void {
    const run = this.run;
    this.cancel();
    run?.();
  }
}
