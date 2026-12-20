import { checksum } from './checksum.js';

// The panel submits only one File at a time. Terminating this worker cancels
// a pending read as well as any synchronous work on the current block.
self.onmessage = async ({ data: file }) => {
  let last = -Infinity;
  try {
    const digest = await checksum(file, (bytes) => {
      const now = performance.now();
      if (now - last < 100 || bytes === file.size) return;
      last = now;
      self.postMessage({ bytes });
    });
    self.postMessage({ digest });
  } catch {
    self.postMessage({ failed: true });
  }
};
