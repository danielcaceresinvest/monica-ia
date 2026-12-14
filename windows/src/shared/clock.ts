/**
 * The app clock in seconds. Every process (main, engine, renderers) computes it the same way, from the
 * shared wall-clock origin plus a monotonic offset, so times can be compared across processes.
 */
export function now(): number {
  return (performance.timeOrigin + performance.now()) / 1000;
}
