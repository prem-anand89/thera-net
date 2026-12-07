// One way to compare exercise names: the Visit Summary, Import, Create home program and the home-exercise list all match by it.

/** Lower case, punctuation turned into spaces, spaces collapsed. "Bridge (double leg)" and "bridge double leg" are the same name; "clam-shell" and "clamshell" are not. */
export function normalizeExerciseName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
