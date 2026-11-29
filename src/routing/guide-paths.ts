/** Reviewed guide articles. Kept dependency-free so the initial router stays small. */
export const GUIDE_PATHS = ['/ratgeber/wohnungsabgabe-checkliste'] as const;
export const GUIDE_PATH_PATTERN = /^\/ratgeber\/([a-z0-9-]+)$/;
