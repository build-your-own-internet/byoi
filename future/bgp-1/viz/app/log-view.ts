// A scrolling list that draws only the rows in view, so a run of 100,000+
// lines stays quick.
import type { LogLine, Ms } from "../src/bundle.ts";

const ROW = 20; // px; matches .row in style.css

function kind(text: string): string {
  if (/<(RMT|ERR|WARN|FATAL)>|NOTIFICATION/.test(text)) return "error";
  if (/: (Sending|Got) /.test(text)) return "message";
  if (text.includes("export-best")) return "best";
  return "";
}

export class LogView {
  lines: LogLine[] = [];
  current = -1;
  onChoose: (line: LogLine) => void = () => {};

  constructor(
    private box: HTMLElement,
    private space: HTMLElement,
    private rows: HTMLElement,
  ) {
    box.addEventListener("scroll", () => this.draw());
    new ResizeObserver(() => this.draw()).observe(box);
  }

  show(lines: LogLine[]) {
    this.lines = lines;
    this.current = -1;
    this.space.style.height = `${lines.length * ROW}px`;
    this.draw();
  }

  /** Highlights the first line at or after a moment and brings it into view. */
  goTo(t: Ms) {
    const line = this.lines[this.current];
    if (line?.t !== t) {
      let low = 0;
      let high = this.lines.length;
      while (low < high) {
        const mid = (low + high) >> 1;
        if (this.lines[mid]!.t < t) low = mid + 1;
        else high = mid;
      }
      this.current = Math.min(low, this.lines.length - 1);
      const top = this.current * ROW;
      const { scrollTop, clientHeight } = this.box;
      if (top < scrollTop || top > scrollTop + clientHeight - ROW) this.box.scrollTop = top - clientHeight / 2;
    }
    this.draw();
  }

  private draw() {
    const start = Math.max(0, Math.floor(this.box.scrollTop / ROW) - 5);
    const end = Math.min(this.lines.length, start + Math.ceil(this.box.clientHeight / ROW) + 10);
    this.rows.style.top = `${start * ROW}px`;
    this.rows.replaceChildren(...this.lines.slice(start, end).map((line, i) => this.row(line, start + i)));
  }

  private row(line: LogLine, index: number): HTMLElement {
    const row = document.createElement("div");
    row.className = `row ${kind(line.text)}${index === this.current ? " current" : ""}`;
    row.addEventListener("click", () => {
      this.current = index;
      this.onChoose(line);
    });
    const [, date = "", time = "", message = line.text] =
      /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d\.\d{3}) (.*)$/.exec(line.text) ?? [];
    for (const [cls, text] of [["when", time], ["who", line.router], ["what", message]] as const) {
      const span = document.createElement("span");
      span.className = cls;
      span.textContent = text;
      row.append(span);
    }
    row.title = date;
    return row;
  }
}
