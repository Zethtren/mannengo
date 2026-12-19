const RESYNC_SECONDS = 0.25;

/**
 * Timestamps audio chunks by sample count (a running media-time cursor), because video.currentTime
 * updates far less often than the audio callback. Resyncs to currentTime on seek or drift.
 */
export class ChunkClock {
  private cursor = NaN;

  /** Media time of the last sample of a chunk of `samples` samples. */
  next(samples: number, sampleRate: number, currentTime: number): number {
    const candidate = this.cursor + samples / sampleRate;
    this.cursor = Number.isNaN(candidate) || Math.abs(candidate - currentTime) > RESYNC_SECONDS ? currentTime : candidate;
    return this.cursor;
  }
}
