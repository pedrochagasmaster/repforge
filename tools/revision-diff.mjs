import { maskCacheRevision } from "./release-inventory.mjs";

/** Recognize only a canonical service-worker CACHE revision token change. */
export function isCacheRevisionOnlyServiceWorkerChange(before, after) {
  if (typeof before !== "string" || typeof after !== "string" || before === after) return false;
  const previous = maskCacheRevision(before);
  const current = maskCacheRevision(after);
  return Boolean(previous && current && BigInt(current.revision) > BigInt(previous.revision) &&
    previous.masked === current.masked);
}
