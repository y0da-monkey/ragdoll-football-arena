/** Longer than this and a picture was skipped, even on a slow 50 Hz screen. */
const LATE = 0.025;
const PICTURES = 150;
const TOO_MANY = 0.1;

/** Notices when a device cannot keep up. It counts skipped pictures, because an average hides them. */
export class StutterWatch {
  private seen = 0;
  private late = 0;

  /** Call with the time every picture took, in seconds. True means: make the picture simpler. */
  notice(dt: number) {
    this.seen++;
    if (dt > LATE) this.late++;
    if (this.seen < PICTURES) return false;
    const stutters = this.late > this.seen * TOO_MANY;
    this.seen = this.late = 0;
    return stutters;
  }
}
