export const PERCEPTION_DOM_PACKAGE = '@privacy-agent/perception-dom' as const;

export { buildSnapshot, type BuildSnapshotOptions } from './build-snapshot';
export { waitForDomStability, type StabilityOptions, type StabilityResult } from './stability';
