import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';
import { utcDay, type Count, type Statistics } from '../shared/net/statistics.ts';

const SAVE_AFTER_MS = 5000;

/** Adds things up per day, and keeps the sums in a file so that they survive a restart. */
export class Stats {
  private days: Statistics['days'] = {};
  private timer: NodeJS.Timeout | null = null;
  private saving: Promise<void> | null = null;

  constructor(private file?: string) {
    if (!file) return;
    try {
      this.days = load(file);
      writeFileSync(file, JSON.stringify(this.days)); // better to find out now than after a day of counting
    } catch (error) {
      console.error('Statistics cannot be saved:', error);
      this.file = undefined;
    }
  }

  readonly count: Count = (what) => {
    const day = (this.days[utcDay()] ??= {});
    day[what] = (day[what] ?? 0) + 1;
    if (this.file) this.timer ??= setTimeout(() => void this.save(), SAVE_AFTER_MS).unref();
  };

  get report(): Statistics {
    return { saved: this.file !== undefined, days: this.days };
  }

  async save() {
    clearTimeout(this.timer ?? undefined);
    this.timer = null;
    await this.saving; // never two at once
    this.saving = this.write().catch((error) => console.error('Could not save the statistics:', error));
    await this.saving;
  }

  /** Written next to the old file first, so that a crash in the middle cannot damage it. */
  private async write() {
    if (!this.file) return;
    await writeFile(`${this.file}.new`, JSON.stringify(this.days));
    await rename(`${this.file}.new`, this.file);
  }
}

function load(file: string): Statistics['days'] {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}; // the first time
    throw error;
  }
  try {
    return JSON.parse(text);
  } catch {
    renameSync(file, `${file}.damaged-${Date.now()}`);
    return {};
  }
}
