// The replay bundle: what the exporter produces and the app reads.
export type Ms = number; // epoch milliseconds; log timestamps are read as UTC

export interface RouterRun {
  name: string;
  running: boolean;
  hasLog: boolean;
  lastLine: Ms | null;
}

export interface RunMeta {
  collectedAt: string;
  routers: RouterRun[];
  warnings: string[];
}

export interface LogLine {
  t: Ms;
  router: string;
  text: string; // the raw line, unchanged
  bookkeeping: boolean;
}

export interface Bundle {
  version: 1;
  meta: RunMeta;
  lines: LogLine[];
}
