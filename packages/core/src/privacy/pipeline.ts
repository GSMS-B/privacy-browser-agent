import {
  FindingSchema,
  FindingsSummarySchema,
  type Finding,
  type FindingsSummary,
  type PiiClass,
} from '../contracts/privacy';
import type { PageSnapshot } from '../contracts/snapshot';
import { PRIVACY_DETECTORS } from './registry';
import type { PrivacyDetector, RunDetectorsOptions, RunDetectorsResult } from './types';

declare function setTimeout(handler: () => void, timeout?: number): unknown;
declare function clearTimeout(id: unknown): void;

const DEFAULT_DETECTOR_TIMEOUT_MS = 500;

/**
 * Sanitizes URLs before leaving the device:
 * - `file://` URLs collapse to `file://<redacted>/<filename>` (never leaking OS usernames/paths)
 * - `http(s)://` strips fragment (`#...`), replaces query values (`?key=[REDACTED]`),
 *   and masks path segments containing emails, UUIDs, long numeric IDs, or token-like strings.
 */
export function sanitizeUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return '';
  }
  const withoutHash = trimmed.split('#')[0] ?? '';

  if (/^file:\/\//i.test(withoutHash)) {
    const withoutQuery = withoutHash.split('?')[0] ?? '';
    const lastSep = Math.max(withoutQuery.lastIndexOf('/'), withoutQuery.lastIndexOf('\\'));
    const filename = lastSep >= 0 ? withoutQuery.slice(lastSep + 1) : '';
    const safeFile = filename || 'document';
    return `file://<redacted>/${safeFile}`;
  }

  const httpMatch = /^(https?:\/\/[^/?]+)(\/[^?]*)?(\?.*)?$/i.exec(withoutHash);
  if (!httpMatch || !httpMatch[1]) {
    if (/^(about|data|blob):/i.test(withoutHash)) {
      return withoutHash.split(':')[0] + ':<redacted>';
    }
    return '<redacted-url>';
  }

  const origin = httpMatch[1];
  const rawPath = httpMatch[2] ?? '';
  const rawQuery = httpMatch[3] ?? '';

  const sanitizedPath = rawPath
    .split('/')
    .map((segment) => {
      if (!segment) return segment;
      if (segment.includes('@')) return '[EMAIL]';
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segment)) {
        return '[ID]';
      }
      if (/^\d{5,}$/.test(segment)) return '[ID]';
      if (/^(?:sk-|AIza|ghp_|AKIA|eyJ)[A-Za-z0-9._-]+$/i.test(segment)) return '[TOKEN]';
      if (/[A-Za-z]/.test(segment) && /\d/.test(segment) && segment.length >= 16) return '[ID]';
      return segment;
    })
    .join('/');

  let sanitizedQuery = '';
  if (rawQuery.length > 1) {
    const keys = rawQuery
      .slice(1)
      .split('&')
      .map((pair) => {
        const eqIdx = pair.indexOf('=');
        const key = (eqIdx >= 0 ? pair.slice(0, eqIdx) : pair).trim();
        return key ? `${key}=[REDACTED]` : '';
      })
      .filter(Boolean);
    if (keys.length > 0) {
      sanitizedQuery = `?${keys.join('&')}`;
    }
  }

  return `${origin}${sanitizedPath}${sanitizedQuery}`;
}

async function runSingleDetectorWithTimeout(
  detector: PrivacyDetector,
  snapshot: PageSnapshot,
  options: RunDetectorsOptions,
  timeoutMs: number,
): Promise<Finding[]> {
  let timer: unknown;
  try {
    const execPromise = Promise.resolve().then(() => detector.detect(snapshot, options));
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`Detector "${detector.id}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    });
    const rawFindings = await Promise.race([execPromise, timeoutPromise]);
    return rawFindings.map((item) => FindingSchema.parse(item));
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

/** Deduplicates findings by unique (elementId, field, class, start, end) tuple. */
export function deduplicateFindings(findings: readonly Finding[]): Finding[] {
  const seen = new Set<string>();
  const unique: Finding[] = [];
  for (const f of findings) {
    const key = `${f.elementId}|${f.field}|${f.class}|${f.start ?? ''}|${f.end ?? ''}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    unique.push(f);
  }
  return unique;
}

/**
 * Executes all registered privacy detectors with per-detector timeout and error isolation.
 * Fails closed: if any detector throws, rejects, returns invalid findings, or times out,
 * `downgradedToStructureOnly` is forced to `true`.
 */
export async function runDetectorsFailClosed(
  snapshot: PageSnapshot,
  options: RunDetectorsOptions = {},
): Promise<RunDetectorsResult> {
  const detectors = options.detectors ?? PRIVACY_DETECTORS;
  const timeoutMs = options.timeoutMs ?? DEFAULT_DETECTOR_TIMEOUT_MS;

  if (options.simulateFailure) {
    return {
      findings: [],
      failedDetectors: ['simulated-failure'],
      downgradedToStructureOnly: true,
    };
  }

  const findings: Finding[] = [];
  const failedDetectors: string[] = [];

  for (const detector of detectors) {
    try {
      const detected = await runSingleDetectorWithTimeout(detector, snapshot, options, timeoutMs);
      findings.push(...detected);
    } catch {
      failedDetectors.push(detector.id);
    }
  }

  const downgradedToStructureOnly = failedDetectors.length > 0;
  return {
    findings: downgradedToStructureOnly ? [] : deduplicateFindings(findings),
    failedDetectors,
    downgradedToStructureOnly,
  };
}

/** Summarizes findings counts by PII class without exposing any raw sensitive strings. */
export function summarizeFindings(
  result: RunDetectorsResult,
  meta: { uniqueMaskedValues?: number; blocked?: boolean } = {},
): FindingsSummary {
  const counts = new Map<PiiClass, number>();
  for (const finding of result.findings) {
    counts.set(finding.class, (counts.get(finding.class) ?? 0) + 1);
  }

  const countsByClass = Array.from(counts.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([piiClass, count]) => ({ class: piiClass, count }));

  return FindingsSummarySchema.parse({
    totalFindings: result.findings.length,
    uniqueMaskedValues: meta.uniqueMaskedValues ?? 0,
    countsByClass,
    failedDetectors: result.failedDetectors,
    downgradedToStructureOnly: result.downgradedToStructureOnly,
    blocked: Boolean(meta.blocked),
  });
}
