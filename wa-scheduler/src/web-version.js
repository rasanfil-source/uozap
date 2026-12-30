// Baileys 7.0.0-rc14 bundles a WA Web revision that can be rejected before QR.
// Fallback from WhiskeySockets/Baileys src/Defaults/index.ts, 2026-12-30.
const fallback = [2, 3000, 1060740457];
const recent = new WeakMap();

export async function webVersion(runtime) {
  const lookup = runtime.fetchLatestWaWebVersion;
  if (typeof lookup !== 'function') return [...fallback];
  const cached = recent.get(lookup);
  if (cached && cached.until > Date.now()) return [...cached.version];

  try {
    const { isLatest, version } = await lookup({ signal: AbortSignal.timeout(4000) });
    if (isLatest && Array.isArray(version) && version.length === 3 &&
        version[0] === 2 && version[1] === 3000 &&
        Number.isSafeInteger(version[2]) && version[2] >= fallback[2] && version[2] <= 0xffffffff) {
      recent.set(lookup, { version: [...version], until: Date.now() + 3600000 });
      return [...version];
    }
  } catch {
    // Network failures must not prevent pairing. Never cache a failed lookup.
  }
  return [...fallback];
}
