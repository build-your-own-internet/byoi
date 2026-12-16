// The small part of Cytoscape 3.30.2 this app uses.
export interface Element {
  id(): string;
  data(name: string): any;
  data(name: string, value: unknown): Element;
  addClass(name: string): Element;
  removeClass(name: string): Element;
  toggleClass(name: string, on: boolean): Element;
  hasClass(name: string): boolean;
}
export interface Collection extends Element {
  length: number;
  remove(): void;
  map<T>(fn: (e: Element) => T): T[];
  forEach(fn: (e: Element) => void): void;
}
export interface Core {
  elements(selector?: string): Collection;
  nodes(selector?: string): Collection;
  edges(selector?: string): Collection;
  getElementById(id: string): Collection;
  add(elements: unknown[]): Collection;
  batch(fn: () => void): void;
  fit(elements?: unknown, padding?: number): void;
  resize(): void;
  destroy(): void;
  style(): { fromJson(json: unknown[]): { update(): void } };
  on(events: string, selector: string, fn: (e: { target: Element; renderedPosition: { x: number; y: number } }) => void): void;
}
declare function cytoscape(options: Record<string, unknown>): Core;
export default cytoscape;
