import type { Page } from "@playwright/test";

/**
 * Record every AudioContext the page creates. Call before `page.goto`. Returns a reader for
 * their states ("running", "suspended"), in creation order.
 */
export async function watchAudioContexts(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const Original = window.AudioContext;
    const contexts: AudioContext[] = [];
    (window as unknown as { __audioContexts: AudioContext[] }).__audioContexts = contexts;
    window.AudioContext = class extends Original {
      constructor(options?: AudioContextOptions) {
        super(options);
        contexts.push(this);
      }
    };
  });
  return () =>
    page.evaluate(() =>
      (window as unknown as { __audioContexts: AudioContext[] }).__audioContexts.map(
        (context) => context.state,
      ),
    );
}
