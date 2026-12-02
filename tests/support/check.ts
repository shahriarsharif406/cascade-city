/** Cheap assertion for hot loops (vitest `expect` costs microseconds per call; properties make millions). */
export function check(cond: boolean, message: () => string): void {
  if (!cond) throw new Error(message());
}
