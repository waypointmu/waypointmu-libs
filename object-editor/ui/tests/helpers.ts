import { vi } from 'vitest';

/** jsdom has no layout: give the output pane a 600px viewport and 20px rows. */
export function stubLayout(viewport = 600, row = 20): () => void {
  const sizeOf = (el: HTMLElement): { w: number; h: number } =>
    el.classList?.contains('output') ? { w: 800, h: viewport } : { w: 800, h: row };
  const spies = [
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return sizeOf(this).h;
    }),
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return sizeOf(this).w;
    }),
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return sizeOf(this).h;
    }),
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const { w, h } = sizeOf(this as HTMLElement);
      return { width: w, height: h, top: 0, left: 0, right: w, bottom: h, x: 0, y: 0, toJSON: () => ({}) };
    }),
  ];
  return () => spies.forEach((s) => s.mockRestore());
}
