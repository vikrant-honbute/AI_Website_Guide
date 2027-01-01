import type { ScreenContextExtractor } from '../context/ScreenContextExtractor';
import type { ScreenContext } from '../types/screenContext';
import type {
  FieldClassification,
  FieldFillPreviewResult,
  FieldFillReasonCode,
  FieldFillResult,
} from '../types/privacy';

const MAX_TARGET_ID_LENGTH = 128;
const MAX_PREVIEW_ID_LENGTH = 128;
const MAX_VALUE_LENGTH = 1000;
const PREVIEW_TTL_MS = 5 * 60 * 1000;
const MAX_PENDING_PREVIEWS = 50;
const PREVIEW_KEYS = new Set(['targetId', 'screenRev', 'value']);
const CONFIRM_KEYS = new Set(['previewId', 'userConfirmed', 'consentGranted']);
const NON_FILLABLE_INPUT_TYPES = new Set([
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'file',
  'hidden',
  'image',
  'range',
  'color',
  'password',
]);

interface PendingFill {
  readonly targetId: string;
  readonly screenRev: number;
  readonly classification: 'PUBLIC' | 'CONSENT_REQUIRED';
  readonly value: string;
  readonly beforeValue: string;
  readonly expiresAt: number;
}

type FillElementOutcome =
  'verified' | 'invalid-value' | 'failed' | 'unverified';

export class FormFillEngine {
  readonly #extractor: ScreenContextExtractor;
  readonly #getCurrentContext: () => ScreenContext;
  readonly #previews = new Map<string, PendingFill>();
  #nextPreviewId = 1;
  #disposed = false;

  constructor(
    extractor: ScreenContextExtractor,
    getCurrentContext: () => ScreenContext,
  ) {
    this.#extractor = extractor;
    this.#getCurrentContext = getCurrentContext;
  }

  preview(input: unknown): FieldFillPreviewResult {
    if (this.#disposed) {
      return makePreviewResult(
        '',
        undefined,
        undefined,
        false,
        'rejected',
        'UNAVAILABLE',
      );
    }
    if (!isRecord(input) || !hasOnlyKeys(input, PREVIEW_KEYS)) {
      return makePreviewResult(
        '',
        undefined,
        undefined,
        false,
        'rejected',
        'INVALID_REQUEST',
      );
    }

    const targetId = readString(input.targetId, MAX_TARGET_ID_LENGTH);
    const screenRev = readScreenRev(input.screenRev);
    const value = readString(input.value, MAX_VALUE_LENGTH);
    if (
      targetId === undefined ||
      screenRev === undefined ||
      value === undefined ||
      value.trim().length === 0
    ) {
      return makePreviewResult(
        '',
        targetId,
        undefined,
        false,
        'rejected',
        'INVALID_REQUEST',
      );
    }

    this.#pruneExpired();
    const context = this.#getCurrentContext();
    if (screenRev !== context.screenRev) {
      return makePreviewResult(
        '',
        targetId,
        undefined,
        false,
        'rejected',
        'STALE_SCREEN',
      );
    }

    const contextElement = context.elements.find(
      (element) => element.id === targetId,
    );
    if (!contextElement) {
      return makePreviewResult(
        '',
        targetId,
        undefined,
        false,
        'rejected',
        'TARGET_MISSING',
      );
    }

    const initialClassification = contextElement.fieldClassification;
    if (initialClassification === 'RESTRICTED') {
      return makePreviewResult(
        '',
        targetId,
        initialClassification,
        false,
        'rejected',
        'RESTRICTED_FIELD',
      );
    }
    if (!contextElement.permittedActions.includes('fill')) {
      return makePreviewResult(
        '',
        targetId,
        initialClassification,
        initialClassification === 'CONSENT_REQUIRED',
        'rejected',
        'NOT_PERMITTED',
      );
    }
    if (!contextElement.enabled) {
      return makePreviewResult(
        '',
        targetId,
        initialClassification,
        initialClassification === 'CONSENT_REQUIRED',
        'rejected',
        'DISABLED',
      );
    }
    if (contextElement.visibility === 'hidden') {
      return makePreviewResult(
        '',
        targetId,
        initialClassification,
        initialClassification === 'CONSENT_REQUIRED',
        'rejected',
        'HIDDEN',
      );
    }
    if (contextElement.readOnly) {
      return makePreviewResult(
        '',
        targetId,
        initialClassification,
        initialClassification === 'CONSENT_REQUIRED',
        'rejected',
        'READONLY',
      );
    }

    const resolved = this.#extractor.resolveTarget(targetId);
    if (!resolved) {
      return makePreviewResult(
        '',
        targetId,
        initialClassification,
        initialClassification === 'CONSENT_REQUIRED',
        'rejected',
        'TARGET_MISSING',
      );
    }

    const classification = resolved.context.fieldClassification;
    if (classification !== 'PUBLIC' && classification !== 'CONSENT_REQUIRED') {
      return makePreviewResult(
        '',
        targetId,
        classification,
        false,
        'rejected',
        classification === 'RESTRICTED' ? 'RESTRICTED_FIELD' : 'NOT_FILLABLE',
      );
    }
    if (!isFillableElement(resolved.element)) {
      return makePreviewResult(
        '',
        targetId,
        classification,
        classification === 'CONSENT_REQUIRED',
        'rejected',
        'NOT_FILLABLE',
      );
    }
    if (
      resolved.element.localName === 'select' &&
      !hasMatchingOption(resolved.element as HTMLSelectElement, value)
    ) {
      return makePreviewResult(
        '',
        targetId,
        classification,
        classification === 'CONSENT_REQUIRED',
        'rejected',
        'INVALID_VALUE',
      );
    }

    const previewId = this.#createPreviewId();
    const pending: PendingFill = {
      targetId,
      screenRev,
      classification,
      value,
      beforeValue: readFieldValue(resolved.element),
      expiresAt: Date.now() + PREVIEW_TTL_MS,
    };
    this.#previews.set(previewId, pending);
    this.#evictOldestPreview();
    return makePreviewResult(
      previewId,
      targetId,
      classification,
      classification === 'CONSENT_REQUIRED',
      'ready',
      'OK',
    );
  }

  confirm(input: unknown): FieldFillResult {
    if (this.#disposed) {
      return makeFillResult(
        '',
        undefined,
        undefined,
        'rejected',
        'UNAVAILABLE',
      );
    }
    if (!isRecord(input) || !hasOnlyKeys(input, CONFIRM_KEYS)) {
      return makeFillResult(
        '',
        undefined,
        undefined,
        'rejected',
        'INVALID_REQUEST',
      );
    }

    const previewId = readString(input.previewId, MAX_PREVIEW_ID_LENGTH);
    if (previewId === undefined) {
      return makeFillResult(
        '',
        undefined,
        undefined,
        'rejected',
        'INVALID_REQUEST',
      );
    }

    const pending = this.#previews.get(previewId);
    if (!pending) {
      return makeFillResult(
        previewId,
        undefined,
        undefined,
        'rejected',
        'PREVIEW_NOT_FOUND',
      );
    }
    this.#previews.delete(previewId);

    if (Date.now() > pending.expiresAt) {
      return makeFillResult(
        previewId,
        pending.targetId,
        pending.classification,
        'rejected',
        'PREVIEW_EXPIRED',
      );
    }
    if (input.userConfirmed !== true) {
      return makeFillResult(
        previewId,
        pending.targetId,
        pending.classification,
        'rejected',
        'USER_CONFIRMATION_REQUIRED',
      );
    }
    if (
      pending.classification === 'CONSENT_REQUIRED' &&
      input.consentGranted !== true
    ) {
      return makeFillResult(
        previewId,
        pending.targetId,
        pending.classification,
        'rejected',
        'CONSENT_REQUIRED',
      );
    }

    const context = this.#getCurrentContext();
    if (pending.screenRev !== context.screenRev) {
      return makeFillResult(
        previewId,
        pending.targetId,
        pending.classification,
        'rejected',
        'STALE_SCREEN',
      );
    }

    const resolved = this.#extractor.resolveTarget(pending.targetId);
    if (!resolved) {
      return makeFillResult(
        previewId,
        pending.targetId,
        pending.classification,
        'rejected',
        'TARGET_MISSING',
      );
    }

    const currentClassification = resolved.context.fieldClassification;
    if (currentClassification !== pending.classification) {
      return makeFillResult(
        previewId,
        pending.targetId,
        currentClassification,
        'rejected',
        currentClassification === 'RESTRICTED' ||
          currentClassification === undefined
          ? 'RESTRICTED_FIELD'
          : 'FIELD_CHANGED',
      );
    }
    if (!resolved.context.permittedActions.includes('fill')) {
      return makeFillResult(
        previewId,
        pending.targetId,
        currentClassification,
        'rejected',
        'NOT_PERMITTED',
      );
    }
    if (!resolved.context.enabled) {
      return makeFillResult(
        previewId,
        pending.targetId,
        currentClassification,
        'rejected',
        'DISABLED',
      );
    }
    if (resolved.context.visibility === 'hidden') {
      return makeFillResult(
        previewId,
        pending.targetId,
        currentClassification,
        'rejected',
        'HIDDEN',
      );
    }
    if (resolved.context.readOnly) {
      return makeFillResult(
        previewId,
        pending.targetId,
        currentClassification,
        'rejected',
        'READONLY',
      );
    }
    if (!isFillableElement(resolved.element)) {
      return makeFillResult(
        previewId,
        pending.targetId,
        currentClassification,
        'rejected',
        'NOT_FILLABLE',
      );
    }
    if (readFieldValue(resolved.element) !== pending.beforeValue) {
      return makeFillResult(
        previewId,
        pending.targetId,
        currentClassification,
        'rejected',
        'FIELD_CHANGED',
      );
    }

    const outcome = fillElement(resolved.element, pending.value);
    switch (outcome) {
      case 'verified':
        return makeFillResult(
          previewId,
          pending.targetId,
          currentClassification,
          'verified',
          'OK',
        );
      case 'invalid-value':
        return makeFillResult(
          previewId,
          pending.targetId,
          currentClassification,
          'rejected',
          'INVALID_VALUE',
        );
      case 'failed':
        return makeFillResult(
          previewId,
          pending.targetId,
          currentClassification,
          'failed',
          'EXECUTION_FAILED',
        );
      case 'unverified':
        return makeFillResult(
          previewId,
          pending.targetId,
          currentClassification,
          'uncertain',
          'VERIFY_FAILED',
        );
    }
  }

  cancelPending(): void {
    this.#previews.clear();
  }

  dispose(): void {
    if (this.#disposed) {
      return;
    }

    this.#previews.clear();
    this.#disposed = true;
  }

  #createPreviewId(): string {
    const previewId = `fill-${this.#nextPreviewId}`;
    this.#nextPreviewId += 1;
    return previewId;
  }

  #pruneExpired(): void {
    const now = Date.now();
    for (const [previewId, pending] of this.#previews) {
      if (now > pending.expiresAt) {
        this.#previews.delete(previewId);
      }
    }
  }

  #evictOldestPreview(): void {
    while (this.#previews.size > MAX_PENDING_PREVIEWS) {
      const oldest = this.#previews.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.#previews.delete(oldest);
    }
  }
}

function makePreviewResult(
  previewId: string,
  targetId: string | undefined,
  classification: FieldClassification | undefined,
  requiresConsent: boolean,
  status: FieldFillPreviewResult['status'],
  code: FieldFillReasonCode,
): FieldFillPreviewResult {
  return {
    previewId,
    targetId,
    classification,
    requiresConsent,
    status,
    code,
  };
}

function makeFillResult(
  previewId: string,
  targetId: string | undefined,
  classification: FieldClassification | undefined,
  status: FieldFillResult['status'],
  code: FieldFillReasonCode,
): FieldFillResult {
  return { previewId, targetId, classification, status, code };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(
  value: Record<string, unknown>,
  allowed: Set<string>,
): boolean {
  return Reflect.ownKeys(value).every(
    (key) => typeof key === 'string' && allowed.has(key),
  );
}

function readString(value: unknown, maxLength: number): string | undefined {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > maxLength
  ) {
    return undefined;
  }
  return value;
}

function readScreenRev(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    return undefined;
  }
  return value;
}

function isFillableElement(element: Element): boolean {
  if (element.localName === 'textarea' || element.localName === 'select') {
    return true;
  }
  if (element.localName !== 'input') {
    return false;
  }
  const type = (element as HTMLInputElement).type.toLowerCase();
  return !NON_FILLABLE_INPUT_TYPES.has(type);
}

function readFieldValue(element: Element): string {
  if (element.localName === 'input' || element.localName === 'textarea') {
    return (element as HTMLInputElement | HTMLTextAreaElement).value;
  }
  if (element.localName === 'select') {
    return (element as HTMLSelectElement).value;
  }
  return '';
}

function hasMatchingOption(select: HTMLSelectElement, value: string): boolean {
  return resolveSelectOption(select, value) !== undefined;
}

function resolveSelectOption(
  select: HTMLSelectElement,
  value: string,
): HTMLOptionElement | undefined {
  const matches = Array.from(select.options).filter(
    (option) =>
      option.value === value || (option.textContent ?? '').trim() === value,
  );
  if (matches.length === 0) {
    return undefined;
  }
  const uniqueValues = new Set(matches.map((option) => option.value));
  if (uniqueValues.size !== 1) {
    return undefined;
  }
  return matches[0];
}

function fillElement(element: Element, value: string): FillElementOutcome {
  try {
    if (element.localName === 'select') {
      const select = element as HTMLSelectElement;
      const option = resolveSelectOption(select, value);
      if (!option) {
        return 'invalid-value';
      }
      select.value = option.value;
      dispatchFieldEvents(select);
      return select.value === option.value ? 'verified' : 'unverified';
    }

    const control = element as HTMLInputElement | HTMLTextAreaElement;
    control.value = value;
    dispatchFieldEvents(control);
    return control.value === value ? 'verified' : 'unverified';
  } catch {
    return 'failed';
  }
}

function dispatchFieldEvents(element: HTMLElement): void {
  const view = element.ownerDocument.defaultView;
  if (!view || typeof view.Event !== 'function') {
    return;
  }

  element.dispatchEvent(new view.Event('input', { bubbles: true }));
  element.dispatchEvent(new view.Event('change', { bubbles: true }));
}
