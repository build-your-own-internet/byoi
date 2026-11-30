// The timeline: activity histogram, scrubber and playback.
import type { LogLine, Ms } from "../src/bundle.ts";

const BINS = 160;
const QUIET = 5_000; // gaps longer than this are skipped...
const SKIP_IN = 1_500; // ...by playing them in this long

const isActivity = (l: LogLine) => !l.bookkeeping && !l.text.endsWith(" KEEPALIVE");

export class Timeline {
  first: Ms = 0;
  last: Ms = 0;
  t: Ms = 0;
  private activity: Ms[] = [];
  private playing = false;

  constructor(
    private el: {
      bars: HTMLElement; scrub: HTMLInputElement; clock: HTMLElement; ticks: HTMLElement;
      play: HTMLButtonElement; speed: HTMLSelectElement; skip: HTMLInputElement;
    },
    private onChange: (t: Ms) => void,
  ) {
    el.scrub.addEventListener("input", () => this.set(this.first + Number(el.scrub.value)));
    el.play.addEventListener("click", () => (this.playing ? this.pause() : this.play()));
  }

  load(lines: LogLine[]) {
    this.pause();
    this.first = lines[0]?.t ?? 0;
    this.last = lines.reduce((max, l) => Math.max(max, l.t), this.first);
    this.activity = lines.filter(isActivity).map((l) => l.t).sort((a, b) => a - b);
    this.el.scrub.max = String(this.last - this.first);
    this.draw(lines);
    this.set(this.last);
  }

  set(t: Ms) {
    this.t = Math.min(this.last, Math.max(this.first, Math.round(t)));
    this.el.scrub.value = String(this.t - this.first);
    this.el.clock.textContent = new Date(this.t).toISOString().slice(11, 23);
    this.onChange(this.t);
  }

  private pause() {
    this.playing = false;
    this.el.play.textContent = "Play";
  }

  private play() {
    if (this.t >= this.last) this.set(this.first);
    this.playing = true;
    this.el.play.textContent = "Pause";
    let previous = performance.now();
    let position = this.t;
    const frame = (now: number) => {
      if (!this.playing) return;
      if (Math.round(position) !== this.t) position = this.t; // moved by hand
      const next = position + (now - previous) * this.rate(position);
      position = Math.min(this.last, next);
      previous = now;
      this.set(position);
      if (position >= this.last) this.pause();
      else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  /** Lab milliseconds per real millisecond. */
  private rate(t: Ms): number {
    const speed = Number(this.el.speed.value);
    if (!this.el.skip.checked) return speed;
    let low = 0;
    let high = this.activity.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (this.activity[mid]! <= t) low = mid + 1;
      else high = mid;
    }
    const gap = (this.activity[low] ?? this.last) - (this.activity[low - 1] ?? this.first);
    return gap > QUIET ? Math.max(speed, gap / SKIP_IN) : speed;
  }

  private draw(lines: LogLine[]) {
    const counts = new Array<number>(BINS).fill(0);
    const span = Math.max(1, this.last - this.first);
    for (const l of lines) {
      if (!l.bookkeeping) counts[Math.min(BINS - 1, Math.floor(((l.t - this.first) / span) * BINS))]!++;
    }
    const top = Math.log(Math.max(2, ...counts) + 1);
    this.el.bars.replaceChildren(
      ...counts.map((n) => {
        const bar = document.createElement("i");
        bar.style.height = n ? `${Math.max(6, (Math.log(n + 1) / top) * 100)}%` : "0";
        return bar;
      }),
    );
    this.el.ticks.replaceChildren(
      ...[0, 0.25, 0.5, 0.75, 1].map((at) =>
        Object.assign(document.createElement("span"), {
          textContent: new Date(this.first + span * at).toISOString().slice(11, 19),
        }),
      ),
    );
  }
}
