import {
  SanitizedObsSchema,
  type Finding,
  type FindingField,
  type FindingsSummary,
  type PiiClass,
  type PolicyDecision,
  type PolicyPreviewInput,
  type SanitizedElement,
  type SanitizedObs,
  type ValueState,
} from '../contracts/privacy';
import type { Element, PageSnapshot } from '../contracts/snapshot';
import { evaluatePolicyGate } from '../policy/gate';
import { estimateTextTokens } from '../snapshot/tokens';
import { isFormValueControl } from './detectors/utils';
import { runDetectorsFailClosed, sanitizeUrl, summarizeFindings } from './pipeline';
import { PRIVACY_DETECTORS } from './registry';
import {
  DIRECT_SECRET_CLASSES,
  PII_CLASS_PRIORITY,
  type PrivacyDetector,
  type RunDetectorsOptions,
} from './types';

export interface RedactSnapshotInput {
  snapshot: PageSnapshot;
  policy: PolicyDecision;
  findings: Finding[];
  titleFindings?: Finding[] | undefined;
  downgradedToStructureOnly?: boolean | undefined;
  existingVaultMap?: Record<string, string> | undefined;
}

export interface RedactSnapshotResult {
  sanitizedObs: SanitizedObs;
  vaultEntries: Record<string, string>;
  uniqueMaskedValues: number;
}

export interface SanitizeWithGateResult {
  blocked: boolean;
  blockReason?: string;
  policyDecision: PolicyDecision;
  findings: Finding[];
  findingsSummary: FindingsSummary;
  sanitizedObs?: SanitizedObs;
  vaultEntries: Record<string, string>;
}

function getPlaceholderPrefix(piiClass: PiiClass): string {
  return piiClass === 'FIELD_VALUE' ? 'VALUE' : piiClass;
}

function getValueState(el: Element): ValueState | undefined {
  if (!isFormValueControl(el) && el.value === undefined) {
    return undefined;
  }
  return el.value !== undefined && el.value.length > 0 ? 'filled' : 'empty';
}

class PlaceholderBook {
  private readonly valueToPlaceholder = new Map<string, string>();
  private readonly counters = new Map<string, number>();
  private readonly entries: Record<string, string> = {};

  constructor(existingVaultMap?: Record<string, string>) {
    if (!existingVaultMap) {
      return;
    }
    for (const [placeholder, realValue] of Object.entries(existingVaultMap)) {
      this.valueToPlaceholder.set(realValue, placeholder);
      this.entries[placeholder] = realValue;
      const match = /^\[([A-Z_]+)_(\d+)\]$/.exec(placeholder);
      if (match && match[1] && match[2]) {
        const prefix = match[1];
        const idx = Number(match[2]);
        const currentMax = this.counters.get(prefix) ?? 0;
        if (idx > currentMax) {
          this.counters.set(prefix, idx);
        }
      }
    }
  }

  getOrCreate(piiClass: PiiClass, realValue: string): { placeholder: string; created: boolean } {
    const existing = this.valueToPlaceholder.get(realValue);
    if (existing) {
      return { placeholder: existing, created: false };
    }
    const prefix = getPlaceholderPrefix(piiClass);
    const nextIdx = (this.counters.get(prefix) ?? 0) + 1;
    this.counters.set(prefix, nextIdx);
    const placeholder = `[${prefix}_${nextIdx}]`;
    this.valueToPlaceholder.set(realValue, placeholder);
    this.entries[placeholder] = realValue;
    return { placeholder, created: true };
  }

  exportEntries(): Record<string, string> {
    return { ...this.entries };
  }
}

function pickHighestPriorityClass(findings: Finding[], fallback: PiiClass): PiiClass {
  let best = fallback;
  let bestScore = -1;
  for (const f of findings) {
    const score = PII_CLASS_PRIORITY[f.class];
    if (score > bestScore) {
      bestScore = score;
      best = f.class;
    }
  }
  return best;
}

function redactFieldText(
  rawText: string,
  fieldFindings: Finding[],
  book: PlaceholderBook,
): { text: string; replacements: number } {
  const spanFindings = fieldFindings
    .filter(
      (f): f is Finding & { start: number; end: number } =>
        f.start !== undefined && f.end !== undefined && f.end > f.start && f.end <= rawText.length,
    )
    .sort((a, b) => {
      if (a.start !== b.start) return a.start - b.start;
      const lenDiff = b.end - b.start - (a.end - a.start);
      if (lenDiff !== 0) return lenDiff;
      return PII_CLASS_PRIORITY[b.class] - PII_CLASS_PRIORITY[a.class];
    });

  if (spanFindings.length === 0) {
    const wholeFieldFinding = fieldFindings.find((f) => f.start === undefined);
    if (wholeFieldFinding && rawText.length > 0) {
      const cls = pickHighestPriorityClass(fieldFindings, wholeFieldFinding.class);
      const { placeholder } = book.getOrCreate(cls, rawText);
      return { text: placeholder, replacements: 1 };
    }
    return { text: rawText, replacements: 0 };
  }

  let cursor = 0;
  let out = '';
  let replacements = 0;

  for (const span of spanFindings) {
    if (span.start < cursor) {
      continue;
    }
    out += rawText.slice(cursor, span.start);
    const secretSlice = rawText.slice(span.start, span.end);
    const { placeholder } = book.getOrCreate(span.class, secretSlice);
    out += placeholder;
    cursor = span.end;
    replacements += 1;
  }

  out += rawText.slice(cursor);
  return { text: out, replacements };
}

function sanitizeFingerprint(
  fingerprint: string,
  tag: string,
  role: string,
  sanitizedName: string,
): string {
  const safeName = sanitizedName.slice(0, 48).replace(/\|/g, '/');
  const parts = fingerprint.split('|');
  if (parts.length >= 5) {
    return [parts[0], parts[1], safeName, ...parts.slice(-2)].join('|');
  }
  return safeName ? `${tag}|${role}|${safeName}` : `${tag}|${role}`;
}

function formatSanitizedElementLine(el: SanitizedElement): string {
  const flags: string[] = [];
  if (el.frameId > 0) flags.push(`f${el.frameId}`);
  if (el.state.disabled) flags.push('disabled');
  if (el.state.checked === true) flags.push('checked');
  if (el.state.checked === false) flags.push('unchecked');
  if (el.state.selected) flags.push('selected');
  if (el.state.expanded === true) flags.push('expanded');
  if (el.state.expanded === false) flags.push('collapsed');
  if (el.state.required) flags.push('required');
  if (el.state.readonly) flags.push('readonly');
  const flagStr = flags.length > 0 ? ` ${flags.join(' ')}` : '';
  const label = el.name || el.placeholder || el.tag;
  const valPart = el.value !== undefined ? ` val=${JSON.stringify(el.value)}` : '';
  const valueStatePart = el.valueState ? ` value_state=${el.valueState}` : '';
  const textPart = el.text && el.text !== el.name ? ` text=${JSON.stringify(el.text)}` : '';
  return `${el.id} [${el.role}${flagStr}] ${JSON.stringify(label)}${valPart}${valueStatePart}${textPart}`;
}

/** Formats a SanitizedObs into the exact text payload sent to an LLM provider. */
export function formatSanitizedObsForPrompt(
  obs: Omit<SanitizedObs, 'promptText' | 'estimatedTokens'>,
): string {
  const { width, height, scrollX, scrollY } = obs.viewport;
  const header = [
    `URL: ${obs.url}`,
    `Title: ${obs.title}`,
    `Policy: ${obs.trustZone} -> ${obs.privacyLevel}${obs.downgradedToStructureOnly ? ' (FAIL-CLOSED STRUCTURE-ONLY)' : ''}`,
    `Viewport: ${width}x${height} scroll(${scrollX},${scrollY})`,
    'Elements:',
  ].join('\n');

  const lines =
    obs.elements.length === 0
      ? ['(none)']
      : obs.elements.map((el) => formatSanitizedElementLine(el));
  return `${header}\n${lines.join('\n')}`;
}

/**
 * Redacts a PageSnapshot according to PolicyDecision and detector Findings.
 * Never logs raw sensitive values; counts unique masked values without double-counting.
 */
export function redactSnapshot(input: RedactSnapshotInput): RedactSnapshotResult {
  const { snapshot, policy, findings } = input;
  const downgraded = Boolean(input.downgradedToStructureOnly || policy.forceStructureOnly);
  const book = new PlaceholderBook(input.existingVaultMap);
  const notes: string[] = [policy.reason];
  let redactionCount = 0;

  const safeUrl = sanitizeUrl(snapshot.url);

  if (downgraded) {
    const safeFrames = snapshot.frames.map((frame) => ({
      frameId: frame.frameId,
      ...(frame.parentFrameId !== undefined ? { parentFrameId: frame.parentFrameId } : {}),
      url: sanitizeUrl(frame.url),
      origin: frame.origin,
      isTop: frame.isTop,
    }));
    notes.push(
      'Fail-closed degraded mode: structure-only observation (role, interactive, state, valueState).',
    );
    const safeElements: SanitizedElement[] = snapshot.elements.map((el) => {
      const valueState = getValueState(el);
      return {
        id: el.id,
        frameId: el.frameId,
        role: el.role,
        tag: el.tag,
        name: '',
        ...(valueState !== undefined ? { valueState } : {}),
        ...(el.inputType !== undefined ? { inputType: el.inputType } : {}),
        ...(el.autocomplete !== undefined ? { autocomplete: el.autocomplete } : {}),
        state: el.state,
        bbox: el.bbox,
        visible: el.visible,
        interactive: el.interactive,
        fingerprint: sanitizeFingerprint(el.fingerprint, el.tag, el.role, ''),
        source: el.source,
      };
    });

    const maskedCount = snapshot.elements.filter((el) => (el.value?.length ?? 0) > 0).length;
    const baseObs = {
      url: safeUrl,
      title: '',
      timestamp: snapshot.timestamp,
      viewport: snapshot.viewport,
      frames: safeFrames,
      elements: safeElements,
      hash: snapshot.hash,
      privacyLevel: policy.privacyLevel,
      trustZone: policy.trustZone,
      downgradedToStructureOnly: true,
      redactionCount: maskedCount,
      notes,
    };
    const promptText = formatSanitizedObsForPrompt(baseObs);
    return {
      sanitizedObs: SanitizedObsSchema.parse({
        ...baseObs,
        promptText,
        estimatedTokens: estimateTextTokens(promptText),
      }),
      vaultEntries: {},
      uniqueMaskedValues: maskedCount,
    };
  }

  const findingsByElField = new Map<string, Finding[]>();
  for (const f of findings) {
    if (policy.privacyLevel === 'direct') {
      if (!policy.keepSecretRefs || !DIRECT_SECRET_CLASSES.has(f.class)) {
        continue;
      }
    }
    const key = `${f.elementId}:${f.field}`;
    const list = findingsByElField.get(key) ?? [];
    list.push(f);
    findingsByElField.set(key, list);
  }

  // Redact page title using findings from the synthetic title pass.
  const titleFindings = (input.titleFindings ?? []).filter((f) => {
    if (policy.privacyLevel === 'direct') {
      return policy.keepSecretRefs && DIRECT_SECRET_CLASSES.has(f.class);
    }
    return true;
  });
  const titleRes = redactFieldText(snapshot.title, titleFindings, book);
  const safeTitle = titleRes.text;
  redactionCount += titleRes.replacements;

  const safeFrames = snapshot.frames.map((frame) => ({
    frameId: frame.frameId,
    ...(frame.parentFrameId !== undefined ? { parentFrameId: frame.parentFrameId } : {}),
    url: sanitizeUrl(frame.url),
    origin: frame.origin,
    isTop: frame.isTop,
    ...(frame.title !== undefined && frame.title === snapshot.title ? { title: safeTitle } : {}),
  }));

  const sanitizedElements: SanitizedElement[] = snapshot.elements.map((el) => {
    const valueState = getValueState(el);
    const getFindings = (field: FindingField): Finding[] =>
      findingsByElField.get(`${el.id}:${field}`) ?? [];

    let nextName = el.name;
    let nextText = el.text;
    let nextPlaceholder = el.placeholder;
    let nextValue = el.value;

    if (isFormValueControl(el)) {
      if (el.value !== undefined) {
        if (el.value.length === 0) {
          nextValue = undefined;
        } else {
          const valFindings = getFindings('value');
          if (policy.maskAllInputs) {
            // Strict mode default-deny uses FIELD_VALUE ([VALUE_n]) unless a more specific class matched.
            const cls = pickHighestPriorityClass(valFindings, 'FIELD_VALUE');
            const { placeholder } = book.getOrCreate(cls, el.value);
            nextValue = placeholder;
            redactionCount += 1;
          } else {
            const valRes = redactFieldText(el.value, valFindings, book);
            nextValue = valRes.text;
            redactionCount += valRes.replacements;
          }
        }
      }
      if (el.placeholder !== undefined) {
        const phRes = redactFieldText(el.placeholder, getFindings('placeholder'), book);
        nextPlaceholder = phRes.text;
        redactionCount += phRes.replacements;
      }
    } else if (el.text !== undefined && el.text.length > 0) {
      const textRes = redactFieldText(el.text, getFindings('text'), book);
      nextText = textRes.text;
      redactionCount += textRes.replacements;
      // Propagate sanitized canonical text to matching `name` without counting twice.
      if (el.name === el.text) {
        nextName = nextText;
      }
    } else if (el.name.length > 0) {
      const nameRes = redactFieldText(el.name, getFindings('name'), book);
      nextName = nameRes.text;
      redactionCount += nameRes.replacements;
    }

    if (!isFormValueControl(el) && el.placeholder !== undefined) {
      const phRes = redactFieldText(el.placeholder, getFindings('placeholder'), book);
      nextPlaceholder = phRes.text;
      redactionCount += phRes.replacements;
    }

    return {
      id: el.id,
      frameId: el.frameId,
      role: el.role,
      tag: el.tag,
      name: nextName,
      ...(el.label !== undefined ? { label: el.label } : {}),
      ...(nextText !== undefined ? { text: nextText } : {}),
      ...(nextValue !== undefined ? { value: nextValue } : {}),
      ...(valueState !== undefined ? { valueState } : {}),
      ...(nextPlaceholder !== undefined ? { placeholder: nextPlaceholder } : {}),
      ...(el.inputType !== undefined ? { inputType: el.inputType } : {}),
      ...(el.autocomplete !== undefined ? { autocomplete: el.autocomplete } : {}),
      ...(el.fieldName !== undefined ? { fieldName: el.fieldName } : {}),
      state: el.state,
      bbox: el.bbox,
      visible: el.visible,
      interactive: el.interactive,
      fingerprint: sanitizeFingerprint(el.fingerprint, el.tag, el.role, nextName),
      source: el.source,
    };
  });

  const baseObs = {
    url: safeUrl,
    title: safeTitle,
    timestamp: snapshot.timestamp,
    viewport: snapshot.viewport,
    frames: safeFrames,
    elements: sanitizedElements,
    hash: snapshot.hash,
    privacyLevel: policy.privacyLevel,
    trustZone: policy.trustZone,
    downgradedToStructureOnly: false,
    redactionCount,
    notes,
  };
  const promptText = formatSanitizedObsForPrompt(baseObs);

  return {
    sanitizedObs: SanitizedObsSchema.parse({
      ...baseObs,
      promptText,
      estimatedTokens: estimateTextTokens(promptText),
    }),
    vaultEntries: book.exportEntries(),
    uniqueMaskedValues: redactionCount,
  };
}

/**
 * Convenience end-to-end pure pipeline: policy gate -> fail-closed detectors (incl. title) -> redactor.
 * Blocks outbound cloud sends on detector failure unless `allowDegradedMode` is true.
 */
export async function sanitizeSnapshotWithGate(options: {
  snapshot: PageSnapshot;
  policyInput: PolicyPreviewInput;
  detectors?: readonly PrivacyDetector[];
  timeoutMs?: number;
  existingVaultMap?: Record<string, string>;
}): Promise<SanitizeWithGateResult> {
  const initialDecision = evaluatePolicyGate(options.policyInput);
  const detectorOpts: RunDetectorsOptions = {
    detectors: options.detectors,
    timeoutMs: options.timeoutMs,
    simulateFailure: options.policyInput.simulateDetectorFailure,
    customPatterns: options.policyInput.customPatterns,
  };

  const detection =
    initialDecision.runDetectors || initialDecision.forceStructureOnly
      ? await runDetectorsFailClosed(options.snapshot, detectorOpts)
      : { findings: [], failedDetectors: [], downgradedToStructureOnly: false };

  let titleFindings: Finding[] = [];
  let titleFailed = false;
  let titleFailedIds: string[] = [];

  if (
    !detection.downgradedToStructureOnly &&
    initialDecision.runDetectors &&
    options.snapshot.title
  ) {
    const titleSnapshot: PageSnapshot = {
      ...options.snapshot,
      elements: [
        {
          id: '__title__',
          frameId: 0,
          role: 'heading',
          tag: 'title',
          name: options.snapshot.title,
          text: options.snapshot.title,
          state: {},
          bbox: { x: 0, y: 0, width: 0, height: 0 },
          visible: true,
          interactive: false,
          fingerprint: 'title|heading|title|0|head',
          source: 'dom',
        },
      ],
    };
    const regexDetectors = (options.detectors ?? PRIVACY_DETECTORS).filter(
      (d) => d.layer === 'regex',
    );
    const titleRes = await runDetectorsFailClosed(titleSnapshot, {
      ...detectorOpts,
      detectors: regexDetectors,
    });
    titleFindings = titleRes.findings;
    titleFailed = titleRes.downgradedToStructureOnly;
    titleFailedIds = titleRes.failedDetectors;
  }

  const anyFailed = detection.downgradedToStructureOnly || titleFailed;
  const mergedDetection = anyFailed
    ? {
        findings: [],
        failedDetectors: [...detection.failedDetectors, ...titleFailedIds],
        downgradedToStructureOnly: true,
      }
    : detection;

  const policyDecision = anyFailed
    ? evaluatePolicyGate({ ...options.policyInput, detectorFailed: true })
    : initialDecision;

  if (policyDecision.blockOnDetectorFailure) {
    const blockReason = `Outbound send blocked: privacy detector failure (${mergedDetection.failedDetectors.join(', ')}) on untrusted destination ${policyDecision.trustZone}.`;
    return {
      blocked: true,
      blockReason,
      policyDecision,
      findings: [],
      findingsSummary: summarizeFindings(mergedDetection, { uniqueMaskedValues: 0, blocked: true }),
      vaultEntries: {},
    };
  }

  const { sanitizedObs, vaultEntries, uniqueMaskedValues } = redactSnapshot({
    snapshot: options.snapshot,
    policy: policyDecision,
    findings: mergedDetection.findings,
    titleFindings,
    downgradedToStructureOnly: policyDecision.forceStructureOnly,
    existingVaultMap: options.existingVaultMap,
  });

  return {
    blocked: false,
    policyDecision,
    findings: mergedDetection.findings,
    findingsSummary: summarizeFindings(mergedDetection, { uniqueMaskedValues, blocked: false }),
    sanitizedObs,
    vaultEntries,
  };
}
