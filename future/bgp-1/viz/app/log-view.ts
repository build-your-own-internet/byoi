// A scrolling list that draws only the rows in view, so a run of 100,000+
// lines stays quick.
import type { LogLine } from "../src/bundle.ts";

const ROW = 20; // px; matches .row in style.css

function kind(text: string): string {
  if (/<(RMT|ERR|WARN|FATAL)>|NOTIFICATION/.test(text)) return "error";
  if (/: (Sending|Got) /.test(text)) return "message";
  if (text.includes("export-best")) return "best";
  return "";
}

export class LogView {
  lines: LogLine[] = [];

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
    this.space.style.height = `${lines.length * ROW}px`;
    this.draw();
  }

  scrollToEnd() {
    this.box.scrollTop = this.lines.length * ROW;
    this.draw();
  }

  private draw() {
    const start = Math.max(0, Math.floor(this.box.scrollTop / ROW) - 5);
    const end = Math.min(this.lines.length, start + Math.ceil(this.box.clientHeight / ROW) + 10);
    this.rows.style.top = `${start * ROW}px`;
    this.rows.replaceChildren(...this.lines.slice(start, end).map((line) => this.row(line)));
  }

  private row(line: LogLine): HTMLElement {
    const row = document.createElement("div");
    row.className = `row ${kind(line.text)}`;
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
