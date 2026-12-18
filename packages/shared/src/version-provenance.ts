import type { DocumentVersion } from './schemas.js';

/**
 * Finds versions whose PDF content contains burned annotations.
 * Burn operations add the state, ordinary edits inherit it, and restores take the
 * state of the matching content hash. Missing restore provenance is treated as
 * burned so callers do not expose potentially embedded annotations.
 */
export function getVersionsWithBurnedAnnotations(
  versions: readonly DocumentVersion[],
): ReadonlySet<string> {
  const ordered = [...versions].sort((a, b) => a.versionNumber - b.versionNumber);
  const stateByHash = new Map<string, boolean>();
  const burnedVersionIds = new Set<string>();
  let currentHasBurnedAnnotations = false;

  for (const version of ordered) {
    let hasBurnedAnnotations: boolean;
    if (version.operation === 'burn-annotations') {
      hasBurnedAnnotations = true;
    } else if (version.operation === 'restore') {
      hasBurnedAnnotations = stateByHash.get(version.sha256) ?? true;
    } else {
      hasBurnedAnnotations = currentHasBurnedAnnotations;
    }

    if (hasBurnedAnnotations) {
      burnedVersionIds.add(version.id);
    }
    stateByHash.set(
      version.sha256,
      (stateByHash.get(version.sha256) ?? false) || hasBurnedAnnotations,
    );
    currentHasBurnedAnnotations = hasBurnedAnnotations;
  }

  return burnedVersionIds;
}
