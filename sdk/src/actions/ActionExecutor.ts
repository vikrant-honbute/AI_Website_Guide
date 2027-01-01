import type { ScreenContextExtractor } from '../context/ScreenContextExtractor';
import type {
  ActionOperation,
  ActionReasonCode,
  ActionRequest,
  ActionResult,
  ActionStatus,
  ClearHighlightActionRequest,
  ClickActionRequest,
  HighlightActionRequest,
  ScrollActionRequest,
} from '../types/actions';
import type { HighlightFailureReason } from '../types/highlight';
import type {
  FormFieldActionResult,
  FormFieldExecutionRequest,
  FormFieldOperation,
  FormReasonCode,
} from '../types/forms';
import type {
  PermittedScreenAction,
  ScreenClickEffect,
  ScreenContext,
  ScreenContextElement,
} from '../types/screenContext';
import type { HighlightingEngine } from '../ui/HighlightingEngine';

const MAX_ACTION_ID_LENGTH = 128;
const MAX_TARGET_ID_LENGTH = 128;
const MAX_CACHED_ACTIONS = 100;
const ACCORDION_VERIFY_TIMEOUT_MS = 200;
const SCROLL_VERIFY_TIMEOUT_MS = 1000;
const VERIFY_POLL_INTERVAL_MS = 25;
const HIGHLIGHT_COLOR_PATTERN = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i;
const URL_SCHEME_PATTERN = /^([a-z][a-z0-9+.-]*):/i;
const CLICK_EFFECTS = new Set<ScreenClickEffect>([
  'read-only',
  'accordion',
  'navigation',
]);
const RESTRICTED_EFFECT_PATTERN =
  /(?:\bpay\b|\bpayment\b|\bpurchase\b|\bbuy\b|\bcheckout\b|\btransfer\b|\bsubmit\b|\bsubmission\b|\bapply\s+(?:now|for)\b|\bapplication\b|\bcontinue\b|\bproceed\b|\baccept\b|\bagree\b|\bconsent\b|\bauthori[sz]e\b|\bauthenticat\w*\b|\blog\s*in\b|\bsign\s*in\b|\bsign\s*up\b|\bsignature\b|\be-?sign\b|\bmandate\b|\bcredit\b|\bborrow\b|\bopen\s+account\b|\bkyc\b|\botp\b|\bone[\s-]*time\b|\bpassword\b|\bpin\b|\bverify\s+identity\b|\bwithdraw\b|\bdeposit\b|\binvest\b|\bredeem\b|\bbook\b|\bfinali[sz]e\b)/i;
const CLEAR_KEYS = new Set(['actionId', 'op']);
const TARGET_KEYS = new Set(['actionId', 'op', 'targetId', 'screenRev']);
const HIGHLIGHT_KEYS = new Set([
  'actionId',
  'op',
  'targetId',
  'screenRev',
  'color',
  'padding',
  'borderRadius',
]);
const MAX_FORM_VALUE_LENGTH = 1000;
const FORM_OPERATIONS = new Set<FormFieldOperation>([
  'fill',
  'select',
  'check',
  'uncheck',
]);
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

type ParsedRequest =
  | {
      readonly ok: true;
      readonly request: ActionRequest;
      readonly signature: string;
    }
  | { readonly ok: false; readonly result: ActionResult };

type ParsedFormRequest =
  | { readonly ok: true; readonly request: FormFieldExecutionRequest }
  | { readonly ok: false; readonly result: FormFieldActionResult };

interface CachedAction {
  readonly signature: string;
  readonly promise: Promise<ActionResult>;
  settled: boolean;
}

interface WaitToken {
  cancelled: boolean;
  cancel: () => void;
}

type WaitCheck = 'satisfied' | 'pending' | 'unavailable' | 'hidden';
type WaitOutcome =
  'satisfied' | 'unavailable' | 'hidden' | 'timeout' | 'cancelled';

interface ResolvedTarget {
  readonly element: Element;
  readonly context: ScreenContextElement;
}

type TargetResolution =
  | {
      readonly ok: true;
      readonly target: ResolvedTarget;
      readonly screenRev: number;
    }
  | { readonly ok: false; readonly result: ActionResult };

export class ActionExecutor {
  readonly #document: Document;
  readonly #extractor: ScreenContextExtractor;
  readonly #highlighter: HighlightingEngine;
  readonly #getCurrentContext: () => ScreenContext;
  readonly #cache = new Map<string, CachedAction>();
  readonly #pendingWaits = new Set<WaitToken>();
  #disposed = false;

  constructor(
    document: Document,
    extractor: ScreenContextExtractor,
    highlighter: HighlightingEngine,
    getCurrentContext: () => ScreenContext,
  ) {
    this.#document = document;
    this.#extractor = extractor;
    this.#highlighter = highlighter;
    this.#getCurrentContext = getCurrentContext;
  }

  execute(input: unknown): Promise<ActionResult> {
    if (this.#disposed) {
      return Promise.resolve(
        makeResult('', 'unknown', undefined, 'rejected', 'UNAVAILABLE'),
      );
    }

    const parsed = this.#parseRequest(input);
    if (!parsed.ok) {
      return Promise.resolve(parsed.result);
    }

    const { request, signature } = parsed;
    const targetId = 'targetId' in request ? request.targetId : undefined;
    const existing = this.#cache.get(request.actionId);
    if (existing) {
      if (existing.signature !== signature) {
        return Promise.resolve(
          makeResult(
            request.actionId,
            request.op,
            targetId,
            'rejected',
            'ACTION_ID_CONFLICT',
          ),
        );
      }

      return existing.promise.then((result) => ({ ...result }));
    }

    const promise = this.#run(request).catch(() =>
      makeResult(
        request.actionId,
        request.op,
        targetId,
        'failed',
        'EXECUTION_FAILED',
      ),
    );
    const entry: CachedAction = { signature, promise, settled: false };
    this.#cache.set(request.actionId, entry);
    void promise.then(() => {
      entry.settled = true;
    });
    this.#evictCache();

    return promise.then((result) => ({ ...result }));
  }

  executeFormChange(
    input: FormFieldExecutionRequest,
  ): Promise<FormFieldActionResult> {
    if (this.#disposed) {
      return Promise.resolve(
        makeFormResult('', 'unknown', undefined, 'rejected', 'UNAVAILABLE'),
      );
    }

    const parsed = this.#parseFormRequest(input);
    if (!parsed.ok) {
      return Promise.resolve(parsed.result);
    }

    return Promise.resolve(this.#formChange(parsed.request)).catch(() =>
      makeFormResult(
        parsed.request.actionId,
        parsed.request.operation,
        parsed.request.targetId,
        'failed',
        'EXECUTION_FAILED',
      ),
    );
  }

  cancelPending(): void {
    for (const token of [...this.#pendingWaits]) {
      token.cancelled = true;
      token.cancel();
    }
    this.#pendingWaits.clear();
  }

  dispose(): void {
    if (this.#disposed) {
      return;
    }

    this.cancelPending();
    this.#disposed = true;
    this.#cache.clear();
  }

  async #run(request: ActionRequest): Promise<ActionResult> {
    switch (request.op) {
      case 'clearHighlight':
        return this.#clearHighlight(request);
      case 'highlight':
        return this.#highlight(request);
      case 'scroll':
        return this.#scroll(request);
      case 'click':
        return this.#click(request);
    }
  }

  #clearHighlight(request: ClearHighlightActionRequest): ActionResult {
    this.#highlighter.clearHighlight();
    const cleared = !this.#highlighter.hasActiveHighlight();
    return makeResult(
      request.actionId,
      'clearHighlight',
      undefined,
      cleared ? 'verified' : 'failed',
      cleared ? 'OK' : 'EXECUTION_FAILED',
    );
  }

  async #highlight(request: HighlightActionRequest): Promise<ActionResult> {
    const resolution = this.#resolveTarget(
      request.actionId,
      'highlight',
      request.targetId,
      request.screenRev,
    );
    if (!resolution.ok) {
      return resolution.result;
    }

    if (resolution.target.context.permittedActions.length === 0) {
      return makeResult(
        request.actionId,
        'highlight',
        request.targetId,
        'rejected',
        'NOT_PERMITTED',
      );
    }

    const options = {
      screenRev: resolution.screenRev,
      ...(request.color === undefined ? {} : { color: request.color }),
      ...(request.padding === undefined ? {} : { padding: request.padding }),
      ...(request.borderRadius === undefined
        ? {}
        : { borderRadius: request.borderRadius }),
    };
    const result = this.#highlighter.highlight(request.targetId, options);
    if (!result.success) {
      return makeResult(
        request.actionId,
        'highlight',
        request.targetId,
        'rejected',
        mapHighlightFailure(result.reason),
      );
    }

    const verified = this.#highlighter.hasActiveHighlight();
    return makeResult(
      request.actionId,
      'highlight',
      request.targetId,
      verified ? 'verified' : 'uncertain',
      verified ? 'OK' : 'UNVERIFIED',
    );
  }

  async #scroll(request: ScrollActionRequest): Promise<ActionResult> {
    const resolution = this.#resolveTarget(
      request.actionId,
      'scroll',
      request.targetId,
      request.screenRev,
    );
    if (!resolution.ok) {
      return resolution.result;
    }

    const { element, context } = resolution.target;
    if (context.permittedActions.length === 0) {
      return makeResult(
        request.actionId,
        'scroll',
        request.targetId,
        'rejected',
        'NOT_PERMITTED',
      );
    }
    if (context.visibility === 'hidden') {
      return makeResult(
        request.actionId,
        'scroll',
        request.targetId,
        'rejected',
        'HIDDEN',
      );
    }
    if (typeof element.scrollIntoView !== 'function') {
      return makeResult(
        request.actionId,
        'scroll',
        request.targetId,
        'failed',
        'EXECUTION_FAILED',
      );
    }

    const behavior: ScrollBehavior = this.#prefersReducedMotion()
      ? 'auto'
      : 'smooth';
    try {
      element.scrollIntoView({
        behavior,
        block: 'center',
        inline: 'nearest',
      });
    } catch {
      return makeResult(
        request.actionId,
        'scroll',
        request.targetId,
        'failed',
        'EXECUTION_FAILED',
      );
    }

    const token = this.#createWaitToken();
    const outcome = await this.#waitForOutcome(
      () => {
        const target = this.#extractor.resolveTarget(request.targetId);
        if (!target) {
          return 'unavailable';
        }
        if (target.context.visibility === 'hidden') {
          return 'hidden';
        }
        return target.context.visibility === 'visible'
          ? 'satisfied'
          : 'pending';
      },
      SCROLL_VERIFY_TIMEOUT_MS,
      token,
    );

    switch (outcome) {
      case 'satisfied':
        return makeResult(
          request.actionId,
          'scroll',
          request.targetId,
          'verified',
          'OK',
        );
      case 'cancelled':
        return makeResult(
          request.actionId,
          'scroll',
          request.targetId,
          'rejected',
          'CANCELLED',
        );
      case 'unavailable':
        return makeResult(
          request.actionId,
          'scroll',
          request.targetId,
          'failed',
          'TARGET_MISSING',
        );
      case 'hidden':
        return makeResult(
          request.actionId,
          'scroll',
          request.targetId,
          'failed',
          'HIDDEN',
        );
      case 'timeout':
        return makeResult(
          request.actionId,
          'scroll',
          request.targetId,
          'uncertain',
          'UNVERIFIED',
        );
    }
  }

  async #click(request: ClickActionRequest): Promise<ActionResult> {
    const resolution = this.#resolveTarget(
      request.actionId,
      'click',
      request.targetId,
      request.screenRev,
    );
    if (!resolution.ok) {
      return resolution.result;
    }

    const { element, context } = resolution.target;
    if (!context.permittedActions.includes('activate')) {
      return makeResult(
        request.actionId,
        'click',
        request.targetId,
        'rejected',
        'NOT_PERMITTED',
      );
    }
    if (!context.enabled) {
      return makeResult(
        request.actionId,
        'click',
        request.targetId,
        'rejected',
        'DISABLED',
      );
    }
    if (context.visibility === 'hidden') {
      return makeResult(
        request.actionId,
        'click',
        request.targetId,
        'rejected',
        'HIDDEN',
      );
    }
    if (context.visibility === 'offscreen') {
      return makeResult(
        request.actionId,
        'click',
        request.targetId,
        'rejected',
        'OFFSCREEN',
      );
    }
    if (context.visibility === 'obstructed') {
      return makeResult(
        request.actionId,
        'click',
        request.targetId,
        'rejected',
        'OBSTRUCTED',
      );
    }

    const effectValue =
      element.getAttribute('data-ai-journey-click-effect')?.trim() ?? '';
    const metadata = [
      context.label ?? '',
      context.text ?? '',
      effectValue,
    ].join(' ');
    if (RESTRICTED_EFFECT_PATTERN.test(metadata)) {
      return makeResult(
        request.actionId,
        'click',
        request.targetId,
        'rejected',
        'RESTRICTED_EFFECT',
      );
    }
    if (!CLICK_EFFECTS.has(effectValue as ScreenClickEffect)) {
      return makeResult(
        request.actionId,
        'click',
        request.targetId,
        'rejected',
        'UNKNOWN_EFFECT',
      );
    }
    const effect = effectValue as ScreenClickEffect;

    if (effect === 'navigation') {
      if (
        !element.matches('a[href]') ||
        !isSafeNavigationHref(element.getAttribute('href'))
      ) {
        return makeResult(
          request.actionId,
          'click',
          request.targetId,
          'rejected',
          'UNSAFE_NAVIGATION',
        );
      }
    } else {
      if (element.matches('a[href]') || !isClickableElement(element)) {
        return makeResult(
          request.actionId,
          'click',
          request.targetId,
          'rejected',
          'NOT_CLICKABLE',
        );
      }
    }

    if (typeof (element as HTMLElement).click !== 'function') {
      return makeResult(
        request.actionId,
        'click',
        request.targetId,
        'rejected',
        'NOT_CLICKABLE',
      );
    }

    const beforeExpanded =
      effect === 'accordion' && element.hasAttribute('aria-expanded')
        ? element.getAttribute('aria-expanded')
        : undefined;
    try {
      (element as HTMLElement).click();
    } catch {
      return makeResult(
        request.actionId,
        'click',
        request.targetId,
        'failed',
        'EXECUTION_FAILED',
      );
    }

    if (effect !== 'accordion' || beforeExpanded === undefined) {
      return makeResult(
        request.actionId,
        'click',
        request.targetId,
        'executed',
        'OK',
      );
    }

    const token = this.#createWaitToken();
    const outcome = await this.#waitForOutcome(
      () => {
        if (!element.isConnected) {
          return 'unavailable';
        }
        return element.getAttribute('aria-expanded') !== beforeExpanded
          ? 'satisfied'
          : 'pending';
      },
      ACCORDION_VERIFY_TIMEOUT_MS,
      token,
    );

    switch (outcome) {
      case 'satisfied':
        return makeResult(
          request.actionId,
          'click',
          request.targetId,
          'verified',
          'OK',
        );
      case 'cancelled':
        return makeResult(
          request.actionId,
          'click',
          request.targetId,
          'rejected',
          'CANCELLED',
        );
      case 'unavailable':
        return makeResult(
          request.actionId,
          'click',
          request.targetId,
          'failed',
          'TARGET_MISSING',
        );
      case 'hidden':
        return makeResult(
          request.actionId,
          'click',
          request.targetId,
          'failed',
          'HIDDEN',
        );
      case 'timeout':
        return makeResult(
          request.actionId,
          'click',
          request.targetId,
          'uncertain',
          'UNVERIFIED',
        );
    }
  }

  #resolveTarget(
    actionId: string,
    operation: ActionOperation,
    targetId: string,
    screenRev: number,
  ): TargetResolution {
    const context = this.#getCurrentContext();
    if (screenRev !== context.screenRev) {
      return {
        ok: false,
        result: makeResult(
          actionId,
          operation,
          targetId,
          'rejected',
          'STALE_SCREEN',
        ),
      };
    }
    if (!context.elements.some((element) => element.id === targetId)) {
      return {
        ok: false,
        result: makeResult(
          actionId,
          operation,
          targetId,
          'rejected',
          'TARGET_MISSING',
        ),
      };
    }

    const resolved = this.#extractor.resolveTarget(targetId);
    if (!resolved) {
      return {
        ok: false,
        result: makeResult(
          actionId,
          operation,
          targetId,
          'rejected',
          'TARGET_MISSING',
        ),
      };
    }

    return {
      ok: true,
      target: { element: resolved.element, context: resolved.context },
      screenRev: context.screenRev,
    };
  }

  #parseRequest(input: unknown): ParsedRequest {
    if (!isRecord(input)) {
      return invalidRequest('', 'unknown', undefined);
    }

    const actionId = readActionId(input.actionId);
    const rawOp = input.op;
    if (actionId === undefined) {
      return invalidRequest(
        '',
        isActionOperation(rawOp) ? rawOp : 'unknown',
        undefined,
        isActionOperation(rawOp) ? 'INVALID_REQUEST' : 'UNSUPPORTED_ACTION',
      );
    }
    if (typeof rawOp !== 'string' || rawOp.length === 0) {
      return invalidRequest(actionId, 'unknown', undefined);
    }
    if (!isActionOperation(rawOp)) {
      return invalidRequest(
        actionId,
        'unknown',
        undefined,
        'UNSUPPORTED_ACTION',
      );
    }

    if (rawOp === 'clearHighlight') {
      if (!hasOnlyKeys(input, CLEAR_KEYS)) {
        return invalidRequest(actionId, 'clearHighlight', undefined);
      }
      return {
        ok: true,
        request: { actionId, op: 'clearHighlight' },
        signature: 'clearHighlight',
      };
    }

    const targetId = readTargetId(input.targetId);
    const screenRev = readScreenRev(input.screenRev);
    if (targetId === undefined || screenRev === undefined) {
      return invalidRequest(actionId, rawOp, targetId);
    }

    if (rawOp === 'highlight') {
      if (!hasOnlyKeys(input, HIGHLIGHT_KEYS)) {
        return invalidRequest(actionId, 'highlight', targetId);
      }

      const rawColor = input.color;
      if (
        rawColor !== undefined &&
        (typeof rawColor !== 'string' ||
          !HIGHLIGHT_COLOR_PATTERN.test(rawColor))
      ) {
        return invalidRequest(actionId, 'highlight', targetId);
      }
      const rawPadding = input.padding;
      if (
        rawPadding !== undefined &&
        (typeof rawPadding !== 'number' ||
          !Number.isFinite(rawPadding) ||
          rawPadding < 0 ||
          rawPadding > 50)
      ) {
        return invalidRequest(actionId, 'highlight', targetId);
      }
      const rawRadius = input.borderRadius;
      if (
        rawRadius !== undefined &&
        (typeof rawRadius !== 'number' ||
          !Number.isFinite(rawRadius) ||
          rawRadius < 0 ||
          rawRadius > 100)
      ) {
        return invalidRequest(actionId, 'highlight', targetId);
      }

      const request: HighlightActionRequest = {
        actionId,
        op: 'highlight',
        targetId,
        screenRev,
        ...(typeof rawColor === 'string' ? { color: rawColor } : {}),
        ...(typeof rawPadding === 'number' ? { padding: rawPadding } : {}),
        ...(typeof rawRadius === 'number' ? { borderRadius: rawRadius } : {}),
      };
      return {
        ok: true,
        request,
        signature: JSON.stringify({
          op: 'highlight',
          targetId,
          screenRev,
          color: rawColor ?? null,
          padding: rawPadding ?? null,
          borderRadius: rawRadius ?? null,
        }),
      };
    }

    if (!hasOnlyKeys(input, TARGET_KEYS)) {
      return invalidRequest(actionId, rawOp, targetId);
    }
    if (rawOp === 'scroll') {
      const request: ScrollActionRequest = {
        actionId,
        op: 'scroll',
        targetId,
        screenRev,
      };
      return {
        ok: true,
        request,
        signature: JSON.stringify({ op: 'scroll', targetId, screenRev }),
      };
    }

    const request: ClickActionRequest = {
      actionId,
      op: 'click',
      targetId,
      screenRev,
    };
    return {
      ok: true,
      request,
      signature: JSON.stringify({ op: 'click', targetId, screenRev }),
    };
  }

  #parseFormRequest(input: unknown): ParsedFormRequest {
    if (!isRecord(input)) {
      return {
        ok: false,
        result: makeFormResult(
          '',
          'unknown',
          undefined,
          'rejected',
          'INVALID_REQUEST',
        ),
      };
    }

    const actionId = readActionId(input.actionId);
    const operation = input.operation;
    const targetId = readTargetId(input.targetId);
    const screenRev = readScreenRev(input.screenRev);
    const expectedClassification = input.expectedClassification;
    const validClassification =
      expectedClassification === 'PUBLIC' ||
      expectedClassification === 'CONSENT_REQUIRED';
    const validOperation =
      typeof operation === 'string' &&
      FORM_OPERATIONS.has(operation as FormFieldOperation);

    if (
      actionId === undefined ||
      targetId === undefined ||
      screenRev === undefined ||
      !validOperation ||
      !validClassification
    ) {
      return {
        ok: false,
        result: makeFormResult(
          actionId ?? '',
          validOperation ? (operation as FormFieldOperation) : 'unknown',
          targetId,
          'rejected',
          'INVALID_REQUEST',
        ),
      };
    }

    const formOperation = operation as FormFieldOperation;
    const allowEmptyValue = input.allowEmptyValue === true;
    const rawValue = input.value;
    const rawExpectedValue = input.expectedValue;
    const rawExpectedChecked = input.expectedChecked;

    if (formOperation === 'fill' || formOperation === 'select') {
      const value = readFormValue(rawValue, allowEmptyValue);
      const expectedValue = readFormValue(rawExpectedValue, true);
      if (value === undefined || expectedValue === undefined) {
        return {
          ok: false,
          result: makeFormResult(
            actionId,
            formOperation,
            targetId,
            'rejected',
            'INVALID_REQUEST',
          ),
        };
      }
      if (
        rawExpectedChecked !== undefined ||
        (input.allowEmptyValue !== undefined && allowEmptyValue !== true)
      ) {
        return {
          ok: false,
          result: makeFormResult(
            actionId,
            formOperation,
            targetId,
            'rejected',
            'INVALID_REQUEST',
          ),
        };
      }

      return {
        ok: true,
        request: {
          actionId,
          operation: formOperation,
          targetId,
          screenRev,
          expectedClassification,
          value,
          expectedValue,
          ...(allowEmptyValue ? { allowEmptyValue: true } : {}),
        },
      };
    }

    if (
      rawValue !== undefined ||
      rawExpectedValue !== undefined ||
      typeof rawExpectedChecked !== 'boolean' ||
      (input.allowEmptyValue !== undefined && !allowEmptyValue)
    ) {
      return {
        ok: false,
        result: makeFormResult(
          actionId,
          formOperation,
          targetId,
          'rejected',
          'INVALID_REQUEST',
        ),
      };
    }

    return {
      ok: true,
      request: {
        actionId,
        operation: formOperation,
        targetId,
        screenRev,
        expectedClassification,
        expectedChecked: rawExpectedChecked,
      },
    };
  }

  #formChange(request: FormFieldExecutionRequest): FormFieldActionResult {
    const context = this.#getCurrentContext();
    if (request.screenRev !== context.screenRev) {
      return makeFormResult(
        request.actionId,
        request.operation,
        request.targetId,
        'rejected',
        'STALE_SCREEN',
      );
    }
    if (!context.elements.some((element) => element.id === request.targetId)) {
      return makeFormResult(
        request.actionId,
        request.operation,
        request.targetId,
        'rejected',
        'TARGET_MISSING',
      );
    }

    const resolved = this.#extractor.resolveTarget(request.targetId);
    if (!resolved) {
      return makeFormResult(
        request.actionId,
        request.operation,
        request.targetId,
        'rejected',
        'TARGET_MISSING',
      );
    }

    const { element, context: target } = resolved;
    const classification = target.fieldClassification;
    if (classification !== 'PUBLIC' && classification !== 'CONSENT_REQUIRED') {
      return makeFormResult(
        request.actionId,
        request.operation,
        request.targetId,
        'rejected',
        classification === 'RESTRICTED' ? 'RESTRICTED_FIELD' : 'NOT_FILLABLE',
      );
    }
    if (classification !== request.expectedClassification) {
      return makeFormResult(
        request.actionId,
        request.operation,
        request.targetId,
        'rejected',
        'FIELD_CHANGED',
      );
    }
    if (!hasFormPermission(target.permittedActions, request.operation)) {
      return makeFormResult(
        request.actionId,
        request.operation,
        request.targetId,
        'rejected',
        'NOT_PERMITTED',
      );
    }
    if (!target.enabled) {
      return makeFormResult(
        request.actionId,
        request.operation,
        request.targetId,
        'rejected',
        'DISABLED',
      );
    }
    if (target.visibility === 'hidden') {
      return makeFormResult(
        request.actionId,
        request.operation,
        request.targetId,
        'rejected',
        'HIDDEN',
      );
    }
    if (target.readOnly) {
      return makeFormResult(
        request.actionId,
        request.operation,
        request.targetId,
        'rejected',
        'READONLY',
      );
    }

    switch (request.operation) {
      case 'fill':
        return this.#fillFormField(request, element);
      case 'select':
        return this.#selectFormField(request, element);
      case 'check':
      case 'uncheck':
        return this.#toggleFormField(request, element);
    }
  }

  #fillFormField(
    request: FormFieldExecutionRequest,
    element: Element,
  ): FormFieldActionResult {
    if (!isTextFillableElement(element) || request.value === undefined) {
      return makeFormResult(
        request.actionId,
        request.operation,
        request.targetId,
        'rejected',
        'NOT_FILLABLE',
      );
    }
    if (request.value.trim().length === 0 && request.allowEmptyValue !== true) {
      return makeFormResult(
        request.actionId,
        request.operation,
        request.targetId,
        'rejected',
        'INVALID_VALUE',
      );
    }
    if (readFormFieldValue(element) !== request.expectedValue) {
      return makeFormResult(
        request.actionId,
        request.operation,
        request.targetId,
        'rejected',
        'FIELD_CHANGED',
      );
    }

    try {
      const control = element as HTMLInputElement | HTMLTextAreaElement;
      control.value = request.value;
      dispatchFormFieldEvents(control);
      return control.value === request.value
        ? makeFormResult(
            request.actionId,
            request.operation,
            request.targetId,
            'verified',
            'OK',
          )
        : makeFormResult(
            request.actionId,
            request.operation,
            request.targetId,
            'uncertain',
            'VERIFY_FAILED',
          );
    } catch {
      return makeFormResult(
        request.actionId,
        request.operation,
        request.targetId,
        'failed',
        'EXECUTION_FAILED',
      );
    }
  }

  #selectFormField(
    request: FormFieldExecutionRequest,
    element: Element,
  ): FormFieldActionResult {
    if (element.localName !== 'select' || request.value === undefined) {
      return makeFormResult(
        request.actionId,
        request.operation,
        request.targetId,
        'rejected',
        'NOT_FILLABLE',
      );
    }
    if (!canSelectValue(request.value, request.allowEmptyValue === true)) {
      return makeFormResult(
        request.actionId,
        request.operation,
        request.targetId,
        'rejected',
        'INVALID_VALUE',
      );
    }
    const select = element as HTMLSelectElement;
    if (select.value !== request.expectedValue) {
      return makeFormResult(
        request.actionId,
        request.operation,
        request.targetId,
        'rejected',
        'FIELD_CHANGED',
      );
    }
    const option = resolveFormSelectOption(select, request.value);
    if (!option || option.matches(':disabled')) {
      return makeFormResult(
        request.actionId,
        request.operation,
        request.targetId,
        'rejected',
        'INVALID_VALUE',
      );
    }

    try {
      select.value = option.value;
      dispatchFormFieldEvents(select);
      return select.value === option.value
        ? makeFormResult(
            request.actionId,
            request.operation,
            request.targetId,
            'verified',
            'OK',
          )
        : makeFormResult(
            request.actionId,
            request.operation,
            request.targetId,
            'uncertain',
            'VERIFY_FAILED',
          );
    } catch {
      return makeFormResult(
        request.actionId,
        request.operation,
        request.targetId,
        'failed',
        'EXECUTION_FAILED',
      );
    }
  }

  #toggleFormField(
    request: FormFieldExecutionRequest,
    element: Element,
  ): FormFieldActionResult {
    if (!isCheckboxElement(element) || request.expectedChecked === undefined) {
      return makeFormResult(
        request.actionId,
        request.operation,
        request.targetId,
        'rejected',
        'NOT_FILLABLE',
      );
    }
    const checkbox = element as HTMLInputElement;
    if (checkbox.checked !== request.expectedChecked) {
      return makeFormResult(
        request.actionId,
        request.operation,
        request.targetId,
        'rejected',
        'FIELD_CHANGED',
      );
    }
    const targetChecked = request.operation === 'check';

    try {
      checkbox.checked = targetChecked;
      dispatchFormFieldEvents(checkbox);
      return checkbox.checked === targetChecked
        ? makeFormResult(
            request.actionId,
            request.operation,
            request.targetId,
            'verified',
            'OK',
          )
        : makeFormResult(
            request.actionId,
            request.operation,
            request.targetId,
            'uncertain',
            'VERIFY_FAILED',
          );
    } catch {
      return makeFormResult(
        request.actionId,
        request.operation,
        request.targetId,
        'failed',
        'EXECUTION_FAILED',
      );
    }
  }

  #createWaitToken(): WaitToken {
    return { cancelled: false, cancel: () => {} };
  }

  #waitForOutcome(
    check: () => WaitCheck,
    timeoutMs: number,
    token: WaitToken,
  ): Promise<WaitOutcome> {
    if (token.cancelled) {
      return Promise.resolve('cancelled');
    }

    const initial = check();
    if (initial !== 'pending') {
      return Promise.resolve(initial);
    }

    const view = this.#document.defaultView;
    if (!view) {
      return Promise.resolve('unavailable');
    }

    return new Promise<WaitOutcome>((resolve) => {
      let finished = false;
      let timer: number | undefined;
      const deadline = Date.now() + timeoutMs;
      const finish = (outcome: WaitOutcome): void => {
        if (finished) {
          return;
        }
        finished = true;
        if (timer !== undefined) {
          view.clearTimeout(timer);
        }
        this.#pendingWaits.delete(token);
        token.cancel = () => {};
        resolve(outcome);
      };

      token.cancel = () => finish('cancelled');
      this.#pendingWaits.add(token);

      const poll = (): void => {
        if (finished) {
          return;
        }
        if (token.cancelled) {
          finish('cancelled');
          return;
        }
        const result = check();
        if (result !== 'pending') {
          finish(result);
          return;
        }
        if (Date.now() >= deadline) {
          finish('timeout');
          return;
        }
        timer = view.setTimeout(poll, VERIFY_POLL_INTERVAL_MS);
      };
      timer = view.setTimeout(poll, VERIFY_POLL_INTERVAL_MS);
    });
  }

  #prefersReducedMotion(): boolean {
    const view = this.#document.defaultView;
    const matchMedia = view?.matchMedia;
    if (typeof matchMedia !== 'function' || !view) {
      return false;
    }

    try {
      return matchMedia.call(view, '(prefers-reduced-motion: reduce)').matches;
    } catch {
      return false;
    }
  }

  #evictCache(): void {
    while (this.#cache.size > MAX_CACHED_ACTIONS) {
      let removed = false;
      for (const [actionId, entry] of this.#cache) {
        if (entry.settled) {
          this.#cache.delete(actionId);
          removed = true;
          break;
        }
      }
      if (!removed) {
        const oldest = this.#cache.keys().next().value;
        if (oldest === undefined) {
          break;
        }
        this.#cache.delete(oldest);
      }
    }
  }
}

function makeResult(
  actionId: string,
  operation: ActionOperation | 'unknown',
  targetId: string | undefined,
  status: ActionStatus,
  code: ActionReasonCode,
): ActionResult {
  return { actionId, operation, targetId, status, code };
}

function makeFormResult(
  actionId: string,
  operation: FormFieldOperation | 'unknown',
  targetId: string | undefined,
  status: FormFieldActionResult['status'],
  code: FormReasonCode,
): FormFieldActionResult {
  return { actionId, operation, targetId, status, code };
}

function invalidRequest(
  actionId: string,
  operation: ActionOperation | 'unknown',
  targetId: string | undefined,
  code: ActionReasonCode = 'INVALID_REQUEST',
): ParsedRequest {
  return {
    ok: false,
    result: makeResult(actionId, operation, targetId, 'rejected', code),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isActionOperation(value: unknown): value is ActionOperation {
  return (
    value === 'highlight' ||
    value === 'clearHighlight' ||
    value === 'scroll' ||
    value === 'click'
  );
}

function hasOnlyKeys(
  value: Record<string, unknown>,
  allowed: Set<string>,
): boolean {
  return Reflect.ownKeys(value).every(
    (key) => typeof key === 'string' && allowed.has(key),
  );
}

function readActionId(value: unknown): string | undefined {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > MAX_ACTION_ID_LENGTH
  ) {
    return undefined;
  }
  return value;
}

function readTargetId(value: unknown): string | undefined {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > MAX_TARGET_ID_LENGTH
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

function isClickableElement(element: Element): boolean {
  return (
    element.localName === 'button' || element.getAttribute('role') === 'button'
  );
}

function isSafeNavigationHref(href: string | null): boolean {
  if (href === null) {
    return false;
  }
  if (hasControlCharacters(href)) {
    return false;
  }

  const trimmed = href.trim();
  if (trimmed.length === 0) {
    return false;
  }

  const scheme = URL_SCHEME_PATTERN.exec(trimmed);
  if (!scheme) {
    return true;
  }

  const name = scheme[1]?.toLowerCase();
  return name === 'http' || name === 'https';
}

function readFormValue(
  value: unknown,
  allowEmpty: boolean,
): string | undefined {
  if (
    typeof value !== 'string' ||
    value.length > MAX_FORM_VALUE_LENGTH ||
    (!allowEmpty && value.length === 0)
  ) {
    return undefined;
  }
  return value;
}

function hasFormPermission(
  permittedActions: readonly PermittedScreenAction[],
  operation: FormFieldOperation,
): boolean {
  switch (operation) {
    case 'fill':
      return permittedActions.includes('fill');
    case 'select':
      return (
        permittedActions.includes('fill') || permittedActions.includes('select')
      );
    case 'check':
    case 'uncheck':
      return (
        permittedActions.includes('fill') || permittedActions.includes('toggle')
      );
  }
}

function isTextFillableElement(element: Element): boolean {
  if (element.localName === 'textarea') {
    return true;
  }
  if (element.localName !== 'input') {
    return false;
  }
  const type = (element as HTMLInputElement).type.toLowerCase();
  return !NON_FILLABLE_INPUT_TYPES.has(type);
}

function isCheckboxElement(element: Element): boolean {
  return (
    element.localName === 'input' &&
    (element as HTMLInputElement).type.toLowerCase() === 'checkbox'
  );
}

function readFormFieldValue(element: Element): string {
  if (element.localName === 'input' || element.localName === 'textarea') {
    return (element as HTMLInputElement | HTMLTextAreaElement).value;
  }
  if (element.localName === 'select') {
    return (element as HTMLSelectElement).value;
  }
  return '';
}

function canSelectValue(value: string, allowEmpty: boolean): boolean {
  return allowEmpty || value.trim().length > 0;
}

function resolveFormSelectOption(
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

function dispatchFormFieldEvents(element: HTMLElement): void {
  const view = element.ownerDocument.defaultView;
  if (!view || typeof view.Event !== 'function') {
    return;
  }

  element.dispatchEvent(new view.Event('input', { bubbles: true }));
  element.dispatchEvent(new view.Event('change', { bubbles: true }));
}

function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 32 || code === 127) {
      return true;
    }
  }
  return false;
}

function mapHighlightFailure(reason: HighlightFailureReason): ActionReasonCode {
  switch (reason) {
    case 'invalid_options':
      return 'INVALID_REQUEST';
    case 'unavailable':
      return 'UNAVAILABLE';
    case 'stale_screen_revision':
      return 'STALE_SCREEN';
    case 'not_permitted':
      return 'NOT_PERMITTED';
    case 'hidden':
      return 'HIDDEN';
    case 'offscreen':
      return 'OFFSCREEN';
    case 'obstructed':
      return 'OBSTRUCTED';
  }
}
