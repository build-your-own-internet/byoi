// The Sessions tab: one row per session end, with its states, the messages it
// received and its timers. It shows what happened and predicts nothing.
import { latest, type Bundle, type Ms, type SessionEnd } from "../src/bundle.ts";

const clock = (t: Ms) => new Date(t).toISOString().slice(11, 23);

export class SessionRows {
  private rows: { end: SessionEnd; timers: HTMLElement; now: HTMLElement }[] = [];
  private first: Ms;
  private last: Ms;

  constructor(
    private box: HTMLElement,
    private bundle: Bundle,
    private onChoose: (t: Ms) => void,
  ) {
    this.first = bundle.lines[0]?.t ?? 0;
    this.last = bundle.lines.reduce((max, l) => Math.max(max, l.t), this.first + 1);
  }

  private at(t: Ms): number {
    return ((t - this.first) / (this.last - this.first)) * 100;
  }

  /** Rows for ends on the given routers; all of them when none is given. */
  show(filter: string[]) {
    this.rows = [];
    const ends = this.bundle.ends.filter((e) => filter.length === 0 || filter.includes(e.router));
    this.box.replaceChildren(
      ...ends.map((end) => {
        const row = document.createElement("div");
        row.className = "session";
        const name = document.createElement("div");
        name.className = "name";
        const timers = document.createElement("small");
        name.append(`${end.router} · ${end.protocol}`, timers);
        const lane = document.createElement("div");
        lane.className = "lane";
        end.states.forEach(({ t, state }, i) => {
          if (state === null) return;
          const bar = document.createElement("i");
          bar.className = `bar ${state === "up" ? "up" : "down"}`;
          bar.style.left = `${this.at(t)}%`;
          bar.style.width = `${this.at(end.states[i + 1]?.t ?? this.last) - this.at(t)}%`;
          lane.append(bar);
        });
        for (const { t } of end.received) {
          const mark = document.createElement("i");
          mark.className = "mark";
          mark.style.left = `${this.at(t)}%`;
          lane.append(mark);
        }
        const now = document.createElement("i");
        now.className = "now";
        lane.append(now);
        lane.addEventListener("click", (e) => {
          const { left, width } = lane.getBoundingClientRect();
          this.onChoose(this.first + ((e.clientX - left) / width) * (this.last - this.first));
        });
        row.append(name, lane);
        this.rows.push({ end, timers, now });
        return row;
      }),
    );
  }

  goTo(t: Ms) {
    for (const { end, timers, now } of this.rows) {
      const heard = latest(end.received, t);
      const held = end.hold === null ? "no OPEN seen" : `hold ${end.hold} s · keepalive ${end.keepalive} s`;
      timers.textContent = `${held} · last in ${heard ? clock(heard.t) : "never"}`;
      now.style.left = `${this.at(t)}%`;
    }
  }
}
