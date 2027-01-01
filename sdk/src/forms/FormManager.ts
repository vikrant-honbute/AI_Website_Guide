import type { ActionExecutor } from '../actions/ActionExecutor';
import type { ScreenContextExtractor } from '../context/ScreenContextExtractor';
import type { FieldClassification } from '../types/privacy';
import type {
  FormExecutionResult,
  FormExecutionStatus,
  FormFieldExecutionRequest,
  FormFieldExecutionResult,
  FormFieldExecutionStatus,
  FormFieldOperation,
  FormProposalConfirmRequest,
  FormProposalFieldResult,
  FormProposalResult,
  FormReasonCode,
  FormUndoResult,
} from '../types/forms';
import type { ScreenContextElement } from '../types/screenContext';
import {
  FormConfirmationPanel,
  type FormPanelFieldKind,
  type FormPanelFieldView,
  type FormPanelSelectOption,
  type FormPanelValidation,
} from '../ui/FormConfirmationPanel';

const MAX_PROPOSAL_ID_LENGTH = 128;
const MAX_TARGET_ID_LENGTH = 128;
const MAX_VALUE_LENGTH = 1000;
const MAX_CHANGES = 25;
const WAIT_TIMEOUT_MS = 1000;
const WAIT_POLL_INTERVAL_MS = 25;
const PROPOSAL_KEYS = new Set(['proposalId', 'screenRev', 'changes']);
const CHANGE_KEYS = new Set(['targetId', 'operation', 'value', 'dependsOn']);
const CONFIRM_KEYS = new Set(['proposalId', 'userConfirmed', 'consentGranted']);
const FORM_OPERATIONS = new Set<FormFieldOperation>([
  'fill',
  'select',
  'check',
  'uncheck',
]);
const WAITABLE_CODES = new Set<FormReasonCode>([
  'TARGET_MISSING',
  'DISABLED',
  'HIDDEN',
  'READONLY',
  'INVALID_VALUE',
]);

type AllowedClassification = 'PUBLIC' | 'CONSENT_REQUIRED';

interface FieldBaseline {
  readonly classification: AllowedClassification;
  readonly label: string;
  readonly beforeValue: string | undefined;
  readonly beforeChecked: boolean | undefined;
  readonly deferred: boolean;
  readonly optionsSignature: string | undefined;
}

interface DraftField {
  readonly targetId: string;
  operation: FormFieldOperation;
  value: string | undefined;
  readonly dependsOn: readonly string[];
  baseline: FieldBaseline | undefined;
}

interface ValidatedField {
  readonly targetId: string;
  readonly operation: FormFieldOperation;
  readonly value: string | undefined;
  readonly dependsOn: readonly string[];
  readonly classification: FieldClassification | undefined;
  readonly requiresConsent: boolean;
  readonly label: string;
  readonly kind: FormPanelFieldKind;
  readonly panelValue: string | undefined;
  readonly panelOptions: readonly FormPanelSelectOption[];
  readonly expectedValue: string | undefined;
  readonly expectedChecked: boolean | undefined;
  readonly readyNow: boolean;
  readonly pendingCode: FormReasonCode;
  readonly status: 'ready' | 'rejected';
  readonly code: FormReasonCode;
  readonly signature: string;
  readonly baseline: FieldBaseline | undefined;
}

interface ValidationSnapshot {
  readonly ok: boolean;
  readonly code: FormReasonCode;
  readonly fields: ReadonlyMap<string, ValidatedField>;
  readonly order: readonly string[];
  readonly errors: ReadonlyMap<string, string>;
  readonly fingerprint: string;
  readonly requiresConsent: boolean;
  readonly screenRev: number;
}

interface RunToken {
  cancelled: boolean;
  cancelWait: (() => void) | undefined;
}

interface ActiveProposal {
  readonly id: string;
  readonly changes: DraftField[];
  validation: ValidationSnapshot;
  requiresConsent: boolean;
  consentChecked: boolean;
  status: 'editing' | 'executing';
  draftRevision: number;
  runToken: RunToken | undefined;
}

interface UndoRecord {
  readonly targetId: string;
  readonly operation: FormFieldOperation;
  readonly classification: AllowedClassification;
  readonly value: string | undefined;
  readonly expectedValue: string | undefined;
  readonly expectedChecked: boolean | undefined;
}

interface Outcome {
  readonly proposalId: string;
  readonly result: FormExecutionResult;
  undoRecords: UndoRecord[];
  readonly labels: ReadonlyMap<string, string>;
}

export class FormManager {
  readonly #document: Document;
  readonly #extractor: ScreenContextExtractor;
  readonly #actionExecutor: ActionExecutor;
  readonly #getCurrentContext: () => ReturnType<
    ScreenContextExtractor['extract']
  >;
  readonly #panel: FormConfirmationPanel;
  #active: ActiveProposal | undefined;
  #outcome: Outcome | undefined;
  #undoToken: RunToken | undefined;
  #disposed = false;

  constructor(
    document: Document,
    extractor: ScreenContextExtractor,
    actionExecutor: ActionExecutor,
    getCurrentContext: () => ReturnType<ScreenContextExtractor['extract']>,
    panelHost: HTMLElement,
  ) {
    this.#document = document;
    this.#extractor = extractor;
    this.#actionExecutor = actionExecutor;
    this.#getCurrentContext = getCurrentContext;
    this.#panel = new FormConfirmationPanel(panelHost, {
      onValueChange: (targetId, value) => {
        this.#handleValueChange(targetId, value);
      },
      onToggleChange: (targetId, checked) => {
        this.#handleToggleChange(targetId, checked);
      },
      onRemove: (targetId) => {
        this.#handleRemove(targetId);
      },
      onConsentChange: (checked) => {
        this.#handleConsentChange(checked);
      },
      onConfirm: () => {
        const active = this.#active;
        if (!active || active.status !== 'editing') {
          return;
        }
        const consentRequired = active.requiresConsent;
        const consentGranted =
          consentRequired && active.consentChecked ? true : undefined;
        void this.confirmProposal({
          proposalId: active.id,
          userConfirmed: true,
          ...(consentGranted ? { consentGranted } : {}),
        });
      },
      onCancel: () => {
        if (this.#active) {
          this.cancelProposal(this.#active.id);
        } else {
          this.cancelActive();
        }
      },
      onUndo: () => {
        const outcome = this.#outcome;
        if (outcome) {
          void this.undoProposal({ proposalId: outcome.proposalId });
        }
      },
      onClose: () => {
        this.#clearActive();
        this.#clearOutcome();
        this.#panel.clear();
      },
    });
  }

  propose(input: unknown): FormProposalResult {
    if (this.#disposed) {
      return rejectedProposalResult('', 'UNAVAILABLE');
    }
    if (this.#active?.status === 'executing') {
      return rejectedProposalResult(this.#active.id, 'PROPOSAL_IN_PROGRESS');
    }
    if (this.#active) {
      this.#clearActive();
      this.#panel.clear();
    }
    if (this.#outcome) {
      this.#clearOutcome();
      this.#panel.clear();
    }

    const parsed = this.#parseProposal(input);
    if (!parsed.ok) {
      if (parsed.code === 'DUPLICATE_TARGET' && parsed.changes) {
        return {
          proposalId: parsed.proposalId,
          status: 'rejected',
          code: parsed.code,
          fields: parsed.changes.map((change) => ({
            targetId: change.targetId,
            operation: change.operation,
            classification: undefined,
            requiresConsent: false,
            dependsOn: [...change.dependsOn],
            status: 'rejected',
            code: 'DUPLICATE_TARGET',
          })),
        };
      }
      return rejectedProposalResult(parsed.proposalId, parsed.code);
    }

    const context = this.#getCurrentContext();
    if (parsed.screenRev !== context.screenRev) {
      return {
        proposalId: parsed.proposalId,
        status: 'rejected',
        code: 'STALE_SCREEN',
        fields: parsed.changes.map((change) =>
          makeProposalFieldResult(change, undefined, 'STALE_SCREEN'),
        ),
      };
    }

    const validation = this.#evaluateChanges(parsed.changes);
    const result = this.#proposalResult(
      parsed.proposalId,
      parsed.changes,
      validation,
    );
    if (!validation.ok) {
      return result;
    }

    for (const change of parsed.changes) {
      change.baseline =
        validation.fields.get(change.targetId)?.baseline ?? change.baseline;
    }
    const active: ActiveProposal = {
      id: parsed.proposalId,
      changes: parsed.changes,
      validation,
      requiresConsent: validation.requiresConsent,
      consentChecked: false,
      status: 'editing',
      draftRevision: 1,
      runToken: undefined,
    };
    this.#active = active;
    this.#panel.show(
      active.id,
      this.#panelFields(active.validation, active.changes),
      this.#panelValidation(active),
    );
    return result;
  }

  async confirmProposal(input: unknown): Promise<FormExecutionResult> {
    const parsed = this.#parseConfirm(input);
    if (!parsed.ok) {
      return rejectedExecutionResult(parsed.proposalId, parsed.code);
    }
    if (this.#disposed) {
      return rejectedExecutionResult(parsed.request.proposalId, 'UNAVAILABLE');
    }

    const active = this.#active;
    if (!active || active.id !== parsed.request.proposalId) {
      return rejectedExecutionResult(
        parsed.request.proposalId,
        'PROPOSAL_NOT_FOUND',
      );
    }
    if (active.status === 'executing') {
      return rejectedExecutionResult(active.id, 'PROPOSAL_IN_PROGRESS');
    }

    const validation = this.#evaluateChanges(active.changes);
    active.validation = validation;
    active.requiresConsent = validation.requiresConsent;
    if (!validation.ok) {
      this.#panel.updateValidation(this.#panelValidation(active));
      return executionResultFromValidation(
        active.id,
        active.changes,
        validation,
        validation.code,
      );
    }
    if (validation.requiresConsent && parsed.request.consentGranted !== true) {
      active.consentChecked = false;
      this.#panel.updateValidation(this.#panelValidation(active));
      return executionResultFromValidation(
        active.id,
        active.changes,
        validation,
        'CONSENT_REQUIRED',
      );
    }

    active.status = 'executing';
    active.runToken = { cancelled: false, cancelWait: undefined };
    const token = active.runToken;
    this.#panel.setExecuting();

    const { result, undoRecords } = await this.#executeChanges(
      active,
      validation,
      token,
    );

    if (this.#active === active) {
      this.#active = undefined;
    }
    if (
      !this.#disposed &&
      this.#active === undefined &&
      !active.changes.every((change) => change.value === undefined)
    ) {
      for (const change of active.changes) {
        change.value = undefined;
      }
    }
    if (token.cancelled || this.#disposed) {
      return result;
    }

    const labels = new Map(
      active.changes.map((change) => [
        change.targetId,
        validation.fields.get(change.targetId)?.label ?? change.targetId,
      ]),
    );
    this.#outcome = {
      proposalId: active.id,
      result,
      undoRecords,
      labels,
    };
    this.#panel.setResult(result, 'execution');
    return result;
  }

  cancelProposal(proposalId?: string): void {
    if (this.#disposed) {
      return;
    }
    if (
      proposalId !== undefined &&
      this.#active !== undefined &&
      this.#active.id !== proposalId
    ) {
      return;
    }
    this.cancelActive();
  }

  cancelActive(): void {
    const active = this.#active;
    if (active) {
      if (active.runToken) {
        active.runToken.cancelled = true;
        active.runToken.cancelWait?.();
      }
      this.#clearActive();
    }
    if (this.#undoToken) {
      this.#undoToken.cancelled = true;
      this.#undoToken.cancelWait?.();
      this.#undoToken = undefined;
    }
    this.#clearOutcome();
    this.#panel.clear();
  }

  async undoProposal(input: unknown): Promise<FormUndoResult> {
    if (this.#disposed) {
      return rejectedUndoResult('', 'UNAVAILABLE');
    }
    if (!isRecord(input) || !hasOnlyKeys(input, new Set(['proposalId']))) {
      return rejectedUndoResult('', 'INVALID_REQUEST');
    }
    const proposalId = readString(input.proposalId, MAX_PROPOSAL_ID_LENGTH);
    if (proposalId === undefined) {
      return rejectedUndoResult('', 'INVALID_REQUEST');
    }
    const outcome = this.#outcome;
    if (!outcome || outcome.proposalId !== proposalId) {
      return rejectedUndoResult(proposalId, 'PROPOSAL_NOT_FOUND');
    }
    if (this.#active) {
      return rejectedUndoResult(proposalId, 'PROPOSAL_IN_PROGRESS');
    }
    if (this.#undoToken) {
      return rejectedUndoResult(proposalId, 'PROPOSAL_IN_PROGRESS');
    }
    const records = outcome.undoRecords;
    if (records.length === 0) {
      return rejectedUndoResult(proposalId, 'UNDO_NOT_SAFE');
    }

    const token: RunToken = { cancelled: false, cancelWait: undefined };
    this.#undoToken = token;
    const results: FormFieldExecutionResult[] = [];

    for (const record of records) {
      if (token.cancelled || this.#disposed) {
        results.push({
          targetId: record.targetId,
          operation: record.operation,
          classification: record.classification,
          status: 'cancelled',
          code: 'CANCELLED',
        });
        continue;
      }

      const context = this.#getCurrentContext();
      const resolved = this.#extractor.resolveTarget(record.targetId);
      if (!resolved) {
        results.push({
          targetId: record.targetId,
          operation: record.operation,
          classification: record.classification,
          status: 'failed',
          code: 'TARGET_MISSING',
        });
        continue;
      }

      const classification = resolved.context.fieldClassification;
      if (
        classification !== 'PUBLIC' &&
        classification !== 'CONSENT_REQUIRED'
      ) {
        results.push({
          targetId: record.targetId,
          operation: record.operation,
          classification,
          status: 'failed',
          code:
            classification === 'RESTRICTED'
              ? 'RESTRICTED_FIELD'
              : 'NOT_FILLABLE',
        });
        continue;
      }
      if (classification !== record.classification) {
        results.push({
          targetId: record.targetId,
          operation: record.operation,
          classification,
          status: 'failed',
          code: 'APPROVAL_STALE',
        });
        continue;
      }

      const currentState = readFormElementState(
        resolved.element,
        record.operation,
      );
      const expectedStateMatches =
        record.operation === 'fill' || record.operation === 'select'
          ? currentState.value === record.expectedValue
          : currentState.checked === record.expectedChecked;
      if (!expectedStateMatches) {
        results.push({
          targetId: record.targetId,
          operation: record.operation,
          classification,
          status: 'failed',
          code: 'USER_EDITED',
        });
        continue;
      }

      const request: FormFieldExecutionRequest = {
        actionId: `undo:${proposalId}:${record.targetId}`,
        operation: record.operation,
        targetId: record.targetId,
        screenRev: context.screenRev,
        expectedClassification: classification,
        ...(record.operation === 'fill' || record.operation === 'select'
          ? {
              value: record.value ?? '',
              expectedValue: record.expectedValue ?? '',
              allowEmptyValue: true,
            }
          : { expectedChecked: record.expectedChecked === true }),
      };
      const actionResult =
        await this.#actionExecutor.executeFormChange(request);
      if (token.cancelled || this.#disposed) {
        results.push({
          targetId: record.targetId,
          operation: record.operation,
          classification,
          status: 'cancelled',
          code: 'CANCELLED',
        });
        continue;
      }
      if (actionResult.status === 'verified') {
        results.push({
          targetId: record.targetId,
          operation: record.operation,
          classification,
          status: 'completed',
          code: 'OK',
        });
      } else {
        results.push({
          targetId: record.targetId,
          operation: record.operation,
          classification,
          status: 'failed',
          code:
            actionResult.status === 'uncertain'
              ? 'VERIFY_FAILED'
              : actionResult.code,
        });
      }
    }

    outcome.undoRecords = [];
    this.#undoToken = undefined;
    const result = summarizeExecution(
      proposalId,
      results,
      token.cancelled,
      false,
    );
    const undoResult: FormUndoResult = {
      proposalId: result.proposalId,
      status: result.status,
      code: result.code,
      fields: result.fields,
    };
    if (!this.#disposed && !token.cancelled && this.#outcome === outcome) {
      this.#panel.setResult(undoResult, 'undo');
    }
    return undoResult;
  }

  dispose(): void {
    if (this.#disposed) {
      return;
    }

    this.cancelActive();
    this.#panel.destroy();
    this.#disposed = true;
  }

  #handleValueChange(targetId: string, value: string): void {
    const active = this.#active;
    if (!active || active.status !== 'editing') {
      return;
    }
    const change = active.changes.find(
      (candidate) => candidate.targetId === targetId,
    );
    if (
      !change ||
      (change.operation !== 'fill' && change.operation !== 'select')
    ) {
      return;
    }
    change.value = value;
    this.#revalidateAfterEdit(active);
  }

  #handleToggleChange(targetId: string, checked: boolean): void {
    const active = this.#active;
    if (!active || active.status !== 'editing') {
      return;
    }
    const change = active.changes.find(
      (candidate) => candidate.targetId === targetId,
    );
    if (
      !change ||
      (change.operation !== 'check' && change.operation !== 'uncheck')
    ) {
      return;
    }
    change.operation = checked ? 'check' : 'uncheck';
    change.value = undefined;
    this.#revalidateAfterEdit(active);
  }

  #handleRemove(targetId: string): void {
    const active = this.#active;
    if (!active || active.status !== 'editing') {
      return;
    }
    const index = active.changes.findIndex(
      (candidate) => candidate.targetId === targetId,
    );
    if (index < 0) {
      return;
    }
    active.changes.splice(index, 1);
    active.consentChecked = false;
    active.draftRevision += 1;
    const validation = this.#evaluateChanges(active.changes);
    active.validation = validation;
    active.requiresConsent = validation.requiresConsent;
    this.#panel.show(
      active.id,
      this.#panelFields(active.validation, active.changes),
      this.#panelValidation(active),
    );
  }

  #handleConsentChange(checked: boolean): void {
    const active = this.#active;
    if (!active || active.status !== 'editing' || !active.requiresConsent) {
      return;
    }
    active.consentChecked = checked;
    this.#panel.updateValidation(this.#panelValidation(active));
  }

  #revalidateAfterEdit(active: ActiveProposal): void {
    const previous = active.validation;
    active.consentChecked = false;
    active.draftRevision += 1;
    const validation = this.#evaluateChanges(active.changes);
    active.validation = validation;
    active.requiresConsent = validation.requiresConsent;
    if (this.#panelStructureChanged(previous, validation, active.changes)) {
      this.#panel.show(
        active.id,
        this.#panelFields(active.validation, active.changes),
        this.#panelValidation(active),
      );
    } else {
      this.#panel.updateValidation(this.#panelValidation(active));
    }
  }

  async #executeChanges(
    active: ActiveProposal,
    approved: ValidationSnapshot,
    token: RunToken,
  ): Promise<{
    readonly result: FormExecutionResult;
    readonly undoRecords: UndoRecord[];
  }> {
    const states = new Map<string, FormFieldExecutionResult>();
    const undoRecords: UndoRecord[] = [];
    const draftByTarget = new Map(
      active.changes.map((change) => [change.targetId, change]),
    );
    const approvedSignatures = new Map(
      [...approved.fields.entries()].map(([targetId, field]) => [
        targetId,
        field.signature,
      ]),
    );
    const executionOrder =
      approved.order.length > 0
        ? approved.order
        : active.changes.map((change) => change.targetId);

    try {
      for (const targetId of executionOrder) {
        const draft = draftByTarget.get(targetId);
        if (!draft) {
          continue;
        }
        if (token.cancelled || this.#disposed) {
          states.set(
            targetId,
            makeFieldExecutionResult(
              draft,
              approved.fields.get(targetId)?.classification,
              'cancelled',
              'CANCELLED',
            ),
          );
          continue;
        }

        const dependencyFailed = draft.dependsOn.some(
          (dependency) => states.get(dependency)?.status !== 'completed',
        );
        if (dependencyFailed) {
          states.set(
            targetId,
            makeFieldExecutionResult(
              draft,
              approved.fields.get(targetId)?.classification,
              'skipped',
              'DEPENDENCY_FAILED',
            ),
          );
          continue;
        }

        let snapshot = this.#evaluateChanges(active.changes);
        let field = snapshot.fields.get(targetId);
        let waited = false;
        if (
          draft.dependsOn.length > 0 &&
          field &&
          !field.readyNow &&
          (field.status === 'ready' || WAITABLE_CODES.has(field.code))
        ) {
          waited = true;
          await this.#waitForReady(active, targetId, token);
          if (token.cancelled || this.#disposed) {
            states.set(
              targetId,
              makeFieldExecutionResult(
                draft,
                field.classification,
                'cancelled',
                'CANCELLED',
              ),
            );
            continue;
          }
          snapshot = this.#evaluateChanges(active.changes);
          field = snapshot.fields.get(targetId);
        }

        if (!field) {
          states.set(
            targetId,
            makeFieldExecutionResult(
              draft,
              draft.baseline?.classification,
              'failed',
              'TARGET_MISSING',
            ),
          );
          continue;
        }
        if (token.cancelled || this.#disposed) {
          states.set(
            targetId,
            makeFieldExecutionResult(
              draft,
              field.classification,
              'cancelled',
              'CANCELLED',
            ),
          );
          continue;
        }
        if (field.status === 'rejected') {
          states.set(
            targetId,
            makeFieldExecutionResult(
              draft,
              field.classification,
              'failed',
              field.code,
            ),
          );
          continue;
        }
        if (!field.readyNow) {
          states.set(
            targetId,
            makeFieldExecutionResult(
              draft,
              field.classification,
              'failed',
              waited
                ? 'WAIT_TIMEOUT'
                : field.pendingCode === 'OK'
                  ? 'WAIT_TIMEOUT'
                  : field.pendingCode,
            ),
          );
          continue;
        }
        if (approvedSignatures.get(targetId) !== field.signature) {
          states.set(
            targetId,
            makeFieldExecutionResult(
              draft,
              field.classification,
              'failed',
              'APPROVAL_STALE',
            ),
          );
          continue;
        }
        if (
          field.classification !== 'PUBLIC' &&
          field.classification !== 'CONSENT_REQUIRED'
        ) {
          states.set(
            targetId,
            makeFieldExecutionResult(
              draft,
              field.classification,
              'failed',
              'RESTRICTED_FIELD',
            ),
          );
          continue;
        }

        const request: FormFieldExecutionRequest = {
          actionId: `${active.id}:${targetId}`,
          operation: draft.operation,
          targetId,
          screenRev: snapshot.screenRev,
          expectedClassification: field.classification,
          ...(draft.operation === 'fill' || draft.operation === 'select'
            ? {
                value: draft.value ?? '',
                expectedValue: field.expectedValue ?? '',
              }
            : { expectedChecked: field.expectedChecked === true }),
        };
        const actionResult =
          await this.#actionExecutor.executeFormChange(request);
        if (actionResult.status === 'verified') {
          states.set(
            targetId,
            makeFieldExecutionResult(
              draft,
              field.classification,
              'completed',
              'OK',
            ),
          );
          const undoRecord = this.#createUndoRecord(
            draft,
            field.baseline,
            field.classification,
          );
          if (undoRecord) {
            undoRecords.push(undoRecord);
          }
        } else {
          states.set(
            targetId,
            makeFieldExecutionResult(
              draft,
              field.classification,
              'failed',
              actionResult.status === 'uncertain'
                ? 'VERIFY_FAILED'
                : actionResult.code,
            ),
          );
        }
      }
    } catch {
      for (const draft of active.changes) {
        if (!states.has(draft.targetId)) {
          states.set(
            draft.targetId,
            makeFieldExecutionResult(
              draft,
              approved.fields.get(draft.targetId)?.classification,
              'failed',
              'EXECUTION_FAILED',
            ),
          );
        }
      }
    }

    const results = active.changes.map((draft) => {
      const state = states.get(draft.targetId);
      if (state) {
        return state;
      }
      return makeFieldExecutionResult(
        draft,
        approved.fields.get(draft.targetId)?.classification,
        token.cancelled ? 'cancelled' : 'failed',
        token.cancelled ? 'CANCELLED' : 'EXECUTION_FAILED',
      );
    });
    const result = summarizeExecution(
      active.id,
      results,
      token.cancelled,
      undoRecords.length > 0,
    );
    for (const change of active.changes) {
      change.value = undefined;
    }
    return { result, undoRecords };
  }

  #createUndoRecord(
    draft: DraftField,
    baseline: FieldBaseline | undefined,
    classification: AllowedClassification,
  ): UndoRecord | undefined {
    if (!baseline) {
      return undefined;
    }
    if (draft.operation === 'fill' || draft.operation === 'select') {
      if (baseline.beforeValue !== '') {
        return undefined;
      }
      const resolved = this.#extractor.resolveTarget(draft.targetId);
      if (!resolved) {
        return undefined;
      }
      const state = readFormElementState(resolved.element, draft.operation);
      if (state.value === undefined) {
        return undefined;
      }
      return {
        targetId: draft.targetId,
        operation: draft.operation,
        classification,
        value: '',
        expectedValue: state.value,
        expectedChecked: undefined,
      };
    }
    if (draft.operation === 'check' && baseline.beforeChecked === false) {
      return {
        targetId: draft.targetId,
        operation: 'uncheck',
        classification,
        value: undefined,
        expectedValue: undefined,
        expectedChecked: true,
      };
    }
    return undefined;
  }

  #waitForReady(
    active: ActiveProposal,
    targetId: string,
    token: RunToken,
  ): Promise<void> {
    return new Promise<void>((resolve) => {
      if (token.cancelled || this.#disposed) {
        resolve();
        return;
      }
      const view = this.#document.defaultView;
      if (!view) {
        resolve();
        return;
      }
      let finished = false;
      let timer: number | undefined;
      const finish = (): void => {
        if (finished) {
          return;
        }
        finished = true;
        if (timer !== undefined) {
          view.clearTimeout(timer);
        }
        token.cancelWait = undefined;
        resolve();
      };
      token.cancelWait = finish;
      const deadline = Date.now() + WAIT_TIMEOUT_MS;
      const poll = (): void => {
        if (finished) {
          return;
        }
        if (token.cancelled || this.#disposed) {
          finish();
          return;
        }
        const snapshot = this.#evaluateChanges(active.changes);
        const field = snapshot.fields.get(targetId);
        if (!field || field.status !== 'ready' || field.readyNow) {
          finish();
          return;
        }
        if (Date.now() >= deadline) {
          finish();
          return;
        }
        timer = view.setTimeout(poll, WAIT_POLL_INTERVAL_MS);
      };
      timer = view.setTimeout(poll, WAIT_POLL_INTERVAL_MS);
    });
  }

  #evaluateChanges(changes: readonly DraftField[]): ValidationSnapshot {
    const context = this.#getCurrentContext();
    const draftByTarget = new Map(
      changes.map((change) => [change.targetId, change]),
    );
    const dependencyErrors = new Map<string, FormReasonCode>();
    const dependents = new Map<string, string[]>();

    for (const change of changes) {
      const validDependencies: string[] = [];
      for (const dependency of change.dependsOn) {
        if (dependency === change.targetId) {
          dependencyErrors.set(change.targetId, 'DEPENDENCY_CYCLE');
          continue;
        }
        if (!draftByTarget.has(dependency)) {
          dependencyErrors.set(change.targetId, 'UNKNOWN_DEPENDENCY');
          continue;
        }
        validDependencies.push(dependency);
        const list = dependents.get(dependency) ?? [];
        list.push(change.targetId);
        dependents.set(dependency, list);
      }
    }

    const order: string[] = [];
    if (dependencyErrors.size === 0) {
      const indexByTarget = new Map(
        changes.map((change, index) => [change.targetId, index]),
      );
      const indegree = new Map(
        changes.map((change) => [change.targetId, change.dependsOn.length]),
      );
      const ready = changes
        .filter((change) => indegree.get(change.targetId) === 0)
        .map((change) => change.targetId);
      while (ready.length > 0) {
        ready.sort(
          (first, second) =>
            (indexByTarget.get(first) ?? 0) - (indexByTarget.get(second) ?? 0),
        );
        const targetId = ready.shift();
        if (targetId === undefined) {
          break;
        }
        order.push(targetId);
        for (const dependent of dependents.get(targetId) ?? []) {
          const next = (indegree.get(dependent) ?? 0) - 1;
          indegree.set(dependent, next);
          if (next === 0) {
            ready.push(dependent);
          }
        }
      }
      if (order.length < changes.length) {
        const ordered = new Set(order);
        for (const change of changes) {
          if (!ordered.has(change.targetId)) {
            dependencyErrors.set(change.targetId, 'DEPENDENCY_CYCLE');
          }
        }
        order.length = 0;
      }
    }

    const fields = new Map<string, ValidatedField>();
    const errors = new Map<string, string>();
    const signatures: string[] = [];
    let requiresConsent = false;

    for (const change of changes) {
      const contextElement = context.elements.find(
        (element) => element.id === change.targetId,
      );
      const resolved = this.#extractor.resolveTarget(change.targetId);
      const structuralCode = dependencyErrors.get(change.targetId) ?? 'OK';
      let code: FormReasonCode = structuralCode;
      let label = change.baseline?.label ?? change.targetId;
      let readyNow: boolean;
      let pendingCode: FormReasonCode;
      let panelKind: FormPanelFieldKind =
        change.operation === 'check' || change.operation === 'uncheck'
          ? 'toggle'
          : 'text';
      let panelValue: string | undefined = change.value;
      let panelOptions: readonly FormPanelSelectOption[] = [];
      let expectedValue: string | undefined = change.baseline?.beforeValue;
      let expectedChecked: boolean | undefined = change.baseline?.beforeChecked;
      let baseline: FieldBaseline | undefined = change.baseline;
      let valueError: FormReasonCode | undefined;

      if (
        (change.operation === 'fill' || change.operation === 'select') &&
        (typeof change.value !== 'string' ||
          change.value.length === 0 ||
          change.value.length > MAX_VALUE_LENGTH ||
          change.value.trim().length === 0)
      ) {
        valueError = 'INVALID_VALUE';
      }
      if (
        (change.operation === 'check' || change.operation === 'uncheck') &&
        change.value !== undefined
      ) {
        valueError = 'INVALID_VALUE';
      }

      if (!contextElement || !resolved) {
        const errorCode = code === 'OK' ? 'TARGET_MISSING' : code;
        const field = makeValidatedField({
          change,
          classification: undefined,
          label,
          requiresConsent: false,
          kind: panelKind,
          panelValue,
          panelOptions,
          expectedValue,
          expectedChecked,
          readyNow: false,
          pendingCode: 'TARGET_MISSING',
          status: 'rejected',
          code: errorCode,
          signature: '',
          baseline,
        });
        fields.set(change.targetId, field);
        errors.set(change.targetId, formatFieldError(label, errorCode));
        signatures.push(field.signature);
        continue;
      }

      label = resolved.context.label ?? label;
      const classification = resolved.context.fieldClassification;
      const requiresConsentForField = classification === 'CONSENT_REQUIRED';
      if (
        classification !== 'PUBLIC' &&
        classification !== 'CONSENT_REQUIRED'
      ) {
        if (code === 'OK') {
          code = 'RESTRICTED_FIELD';
        }
      } else if (
        change.baseline &&
        classification !== change.baseline.classification
      ) {
        if (code === 'OK') {
          code = 'APPROVAL_STALE';
        }
      }

      if (change.baseline && label !== change.baseline.label) {
        if (code === 'OK') {
          code = 'APPROVAL_STALE';
        }
      }

      if (!supportsOperation(resolved.element, change.operation)) {
        if (code === 'OK') {
          code = 'NOT_FILLABLE';
        }
      }
      if (
        !hasFormPermission(resolved.context.permittedActions, change.operation)
      ) {
        if (code === 'OK') {
          code = 'NOT_PERMITTED';
        }
      }

      const state = readFormElementState(resolved.element, change.operation);
      if (change.baseline) {
        if (
          (change.operation === 'fill' || change.operation === 'select') &&
          state.value !== change.baseline.beforeValue
        ) {
          if (code === 'OK') {
            code = 'USER_EDITED';
          }
        }
        if (
          (change.operation === 'check' || change.operation === 'uncheck') &&
          state.checked !== change.baseline.beforeChecked
        ) {
          if (code === 'OK') {
            code = 'USER_EDITED';
          }
        }
      }

      if (
        change.operation === 'select' &&
        resolved.element.localName === 'select'
      ) {
        const select = resolved.element as HTMLSelectElement;
        panelOptions = readSelectOptions(select);
        if (
          change.baseline &&
          change.baseline.optionsSignature !== undefined &&
          optionsSignature(panelOptions) !== change.baseline.optionsSignature
        ) {
          if (code === 'OK') {
            code = 'APPROVAL_STALE';
          }
        }
        if (typeof change.value === 'string') {
          const selectValue = change.value;
          const selected = panelOptions.find(
            (option) =>
              option.value === selectValue ||
              option.label === selectValue.trim(),
          );
          if (selected) {
            panelKind = 'select';
            panelValue = selected.value;
          }
        }
      }

      const readiness = evaluateReadiness(
        resolved.context,
        resolved.element,
        change.operation,
        change.value,
      );
      readyNow = readiness.readyNow;
      pendingCode = readiness.code;
      if (valueError) {
        if (code === 'OK') {
          code = valueError;
        }
        readyNow = false;
        pendingCode = valueError;
      }

      if (!change.baseline) {
        const deferred = !readiness.readyNow && change.dependsOn.length > 0;
        if (!readiness.readyNow && !deferred && code === 'OK') {
          code = readiness.code;
        }
        if (
          classification === 'PUBLIC' ||
          classification === 'CONSENT_REQUIRED'
        ) {
          baseline = {
            classification,
            label,
            beforeValue:
              change.operation === 'fill' || change.operation === 'select'
                ? state.value
                : undefined,
            beforeChecked:
              change.operation === 'check' || change.operation === 'uncheck'
                ? state.checked
                : undefined,
            deferred,
            optionsSignature:
              change.operation === 'select' && !deferred
                ? optionsSignature(panelOptions)
                : undefined,
          };
        }
      } else {
        baseline = change.baseline;
        if (
          !change.baseline.deferred &&
          !readiness.readyNow &&
          change.dependsOn.length === 0 &&
          code === 'OK'
        ) {
          code = readiness.code;
        }
      }

      if (baseline) {
        expectedValue = baseline.beforeValue;
        expectedChecked = baseline.beforeChecked;
      }

      const status = code === 'OK' ? 'ready' : 'rejected';
      if (status === 'rejected') {
        errors.set(change.targetId, formatFieldError(label, code));
      }
      if (requiresConsentForField) {
        requiresConsent = true;
      }
      const signature = JSON.stringify({
        targetId: change.targetId,
        operation: change.operation,
        value: change.value ?? null,
        dependsOn: change.dependsOn,
        classification: classification ?? null,
        label: baseline?.label ?? label,
        beforeValue: baseline?.beforeValue ?? null,
        beforeChecked: baseline?.beforeChecked ?? null,
        optionsSignature: baseline?.optionsSignature ?? null,
      });
      signatures.push(signature);
      fields.set(
        change.targetId,
        makeValidatedField({
          change,
          classification,
          label,
          requiresConsent: requiresConsentForField,
          kind: panelKind,
          panelValue,
          panelOptions,
          expectedValue,
          expectedChecked,
          readyNow,
          pendingCode,
          status,
          code,
          signature,
          baseline,
        }),
      );
    }

    const ok =
      changes.length > 0 &&
      errors.size === 0 &&
      (dependencyErrors.size === 0 || order.length === changes.length) &&
      order.length === changes.length &&
      [...fields.values()].every((field) => field.status === 'ready');
    let snapshotCode: FormReasonCode = 'OK';
    if (!ok) {
      const rejected = [...fields.values()].find(
        (field) => field.status === 'rejected',
      );
      snapshotCode = rejected?.code ?? 'INVALID_REQUEST';
    }

    return {
      ok,
      code: snapshotCode,
      fields,
      order: ok ? order : [],
      errors,
      fingerprint: JSON.stringify(signatures),
      requiresConsent,
      screenRev: context.screenRev,
    };
  }

  #parseProposal(input: unknown):
    | {
        readonly ok: true;
        readonly proposalId: string;
        readonly screenRev: number;
        readonly changes: DraftField[];
      }
    | {
        readonly ok: false;
        readonly proposalId: string;
        readonly code: FormReasonCode;
        readonly changes?: DraftField[];
      } {
    if (!isRecord(input) || !hasOnlyKeys(input, PROPOSAL_KEYS)) {
      return { ok: false, proposalId: '', code: 'INVALID_REQUEST' };
    }
    const proposalId = readString(input.proposalId, MAX_PROPOSAL_ID_LENGTH);
    const screenRev = readScreenRev(input.screenRev);
    if (proposalId === undefined || screenRev === undefined) {
      return {
        ok: false,
        proposalId: proposalId ?? '',
        code: 'INVALID_REQUEST',
      };
    }
    if (
      !Array.isArray(input.changes) ||
      input.changes.length === 0 ||
      input.changes.length > MAX_CHANGES
    ) {
      return { ok: false, proposalId, code: 'INVALID_REQUEST' };
    }

    const changes: DraftField[] = [];
    const targets = new Set<string>();
    let duplicate = false;
    for (const rawChange of input.changes) {
      if (!isRecord(rawChange) || !hasOnlyKeys(rawChange, CHANGE_KEYS)) {
        return { ok: false, proposalId, code: 'INVALID_REQUEST' };
      }
      const targetId = readString(rawChange.targetId, MAX_TARGET_ID_LENGTH);
      const operation = rawChange.operation;
      if (
        targetId === undefined ||
        typeof operation !== 'string' ||
        !FORM_OPERATIONS.has(operation as FormFieldOperation)
      ) {
        return { ok: false, proposalId, code: 'INVALID_REQUEST' };
      }
      const dependsOn = readDependsOn(rawChange.dependsOn);
      if (dependsOn === undefined) {
        return { ok: false, proposalId, code: 'INVALID_REQUEST' };
      }
      if (targets.has(targetId)) {
        duplicate = true;
      }
      targets.add(targetId);
      const formOperation = operation as FormFieldOperation;
      if (formOperation === 'fill' || formOperation === 'select') {
        if (
          typeof rawChange.value !== 'string' ||
          rawChange.value.length > MAX_VALUE_LENGTH
        ) {
          return { ok: false, proposalId, code: 'INVALID_REQUEST' };
        }
        changes.push({
          targetId,
          operation: formOperation,
          value: rawChange.value,
          dependsOn,
          baseline: undefined,
        });
      } else {
        if (rawChange.value !== undefined) {
          return { ok: false, proposalId, code: 'INVALID_REQUEST' };
        }
        changes.push({
          targetId,
          operation: formOperation,
          value: undefined,
          dependsOn,
          baseline: undefined,
        });
      }
    }
    if (duplicate) {
      return {
        ok: false,
        proposalId,
        code: 'DUPLICATE_TARGET',
        changes,
      };
    }
    return { ok: true, proposalId, screenRev, changes };
  }

  #parseConfirm(input: unknown):
    | { readonly ok: true; readonly request: FormProposalConfirmRequest }
    | {
        readonly ok: false;
        readonly proposalId: string;
        readonly code: FormReasonCode;
      } {
    if (!isRecord(input) || !hasOnlyKeys(input, CONFIRM_KEYS)) {
      return { ok: false, proposalId: '', code: 'INVALID_REQUEST' };
    }
    const proposalId = readString(input.proposalId, MAX_PROPOSAL_ID_LENGTH);
    if (proposalId === undefined) {
      return {
        ok: false,
        proposalId: proposalId ?? '',
        code: 'INVALID_REQUEST',
      };
    }
    if (input.userConfirmed !== true) {
      return {
        ok: false,
        proposalId,
        code: 'USER_CONFIRMATION_REQUIRED',
      };
    }
    if (input.consentGranted !== undefined && input.consentGranted !== true) {
      return { ok: false, proposalId, code: 'CONSENT_REQUIRED' };
    }
    return {
      ok: true,
      request: {
        proposalId,
        userConfirmed: true,
        ...(input.consentGranted === true ? { consentGranted: true } : {}),
      },
    };
  }

  #proposalResult(
    proposalId: string,
    changes: readonly DraftField[],
    validation: ValidationSnapshot,
  ): FormProposalResult {
    return {
      proposalId,
      status: validation.ok ? 'ready' : 'rejected',
      code: validation.code,
      fields: changes.map((change) => {
        const field = validation.fields.get(change.targetId);
        return {
          targetId: change.targetId,
          operation: change.operation,
          classification: field?.classification,
          requiresConsent: field?.requiresConsent ?? false,
          dependsOn: [...change.dependsOn],
          status: field?.status ?? 'rejected',
          code: field?.code ?? validation.code,
        };
      }),
    };
  }

  #panelValidation(active: ActiveProposal): FormPanelValidation {
    return {
      fieldErrors: active.validation.errors,
      requiresConsent: active.requiresConsent,
      consentChecked: active.consentChecked,
      canConfirm:
        active.status === 'editing' &&
        active.validation.ok &&
        (!active.requiresConsent || active.consentChecked),
    };
  }

  #panelFields(
    validation: ValidationSnapshot,
    changes: readonly DraftField[],
  ): FormPanelFieldView[] {
    return changes.map((change) => {
      const field = validation.fields.get(change.targetId);
      const label = field?.label ?? change.targetId;
      if (change.operation === 'check' || change.operation === 'uncheck') {
        return {
          targetId: change.targetId,
          label,
          operation: change.operation,
          classification: field?.classification,
          requiresConsent: field?.requiresConsent ?? false,
          dependsOn: change.dependsOn,
          kind: 'toggle',
          checked: change.operation === 'check',
        };
      }
      if (
        change.operation === 'select' &&
        field?.kind === 'select' &&
        field.panelOptions.length > 0
      ) {
        return {
          targetId: change.targetId,
          label,
          operation: change.operation,
          classification: field.classification,
          requiresConsent: field.requiresConsent,
          dependsOn: change.dependsOn,
          kind: 'select',
          value: field.panelValue ?? change.value ?? '',
          options: field.panelOptions,
        };
      }
      return {
        targetId: change.targetId,
        label,
        operation: change.operation,
        classification: field?.classification,
        requiresConsent: field?.requiresConsent ?? false,
        dependsOn: change.dependsOn,
        kind: 'text',
        value: change.value ?? '',
      };
    });
  }

  #panelStructureChanged(
    previous: ValidationSnapshot,
    next: ValidationSnapshot,
    changes: readonly DraftField[],
  ): boolean {
    if (previous.requiresConsent !== next.requiresConsent) {
      return true;
    }
    return changes.some((change) => {
      const first = previous.fields.get(change.targetId);
      const second = next.fields.get(change.targetId);
      return (
        !first ||
        !second ||
        first.label !== second.label ||
        first.kind !== second.kind ||
        JSON.stringify(first.panelOptions) !==
          JSON.stringify(second.panelOptions)
      );
    });
  }

  #clearActive(): void {
    const active = this.#active;
    this.#active = undefined;
    if (active) {
      for (const change of active.changes) {
        change.value = undefined;
      }
    }
  }

  #clearOutcome(): void {
    const outcome = this.#outcome;
    this.#outcome = undefined;
    if (outcome) {
      outcome.undoRecords = [];
    }
  }
}

function makeValidatedField(input: {
  readonly change: DraftField;
  readonly classification: FieldClassification | undefined;
  readonly label: string;
  readonly requiresConsent: boolean;
  readonly kind: FormPanelFieldKind;
  readonly panelValue: string | undefined;
  readonly panelOptions: readonly FormPanelSelectOption[];
  readonly expectedValue: string | undefined;
  readonly expectedChecked: boolean | undefined;
  readonly readyNow: boolean;
  readonly pendingCode: FormReasonCode;
  readonly status: 'ready' | 'rejected';
  readonly code: FormReasonCode;
  readonly signature: string;
  readonly baseline: FieldBaseline | undefined;
}): ValidatedField {
  return {
    targetId: input.change.targetId,
    operation: input.change.operation,
    value: input.change.value,
    dependsOn: input.change.dependsOn,
    classification: input.classification,
    requiresConsent: input.requiresConsent,
    label: input.label,
    kind: input.kind,
    panelValue: input.panelValue,
    panelOptions: input.panelOptions,
    expectedValue: input.expectedValue,
    expectedChecked: input.expectedChecked,
    readyNow: input.readyNow,
    pendingCode: input.pendingCode,
    status: input.status,
    code: input.code,
    signature: input.signature,
    baseline: input.baseline,
  };
}

function evaluateReadiness(
  context: ScreenContextElement,
  element: Element,
  operation: FormFieldOperation,
  value: string | undefined,
): { readonly readyNow: boolean; readonly code: FormReasonCode } {
  if (!context.enabled) {
    return { readyNow: false, code: 'DISABLED' };
  }
  if (context.visibility === 'hidden') {
    return { readyNow: false, code: 'HIDDEN' };
  }
  if (context.readOnly) {
    return { readyNow: false, code: 'READONLY' };
  }
  if (operation === 'select') {
    if (
      element.localName !== 'select' ||
      typeof value !== 'string' ||
      value.trim().length === 0
    ) {
      return { readyNow: false, code: 'INVALID_VALUE' };
    }
    const option = resolveSelectOption(element as HTMLSelectElement, value);
    if (!option || option.disabled || option.matches(':disabled')) {
      return { readyNow: false, code: 'INVALID_VALUE' };
    }
  }
  return { readyNow: true, code: 'OK' };
}

function supportsOperation(
  element: Element,
  operation: FormFieldOperation,
): boolean {
  switch (operation) {
    case 'fill':
      return isTextFillableElement(element);
    case 'select':
      return element.localName === 'select';
    case 'check':
    case 'uncheck':
      return isCheckboxElement(element);
  }
}

function hasFormPermission(
  permitted: readonly ScreenContextElement['permittedActions'][number][],
  operation: FormFieldOperation,
): boolean {
  switch (operation) {
    case 'fill':
      return permitted.includes('fill');
    case 'select':
      return permitted.includes('fill') || permitted.includes('select');
    case 'check':
    case 'uncheck':
      return permitted.includes('fill') || permitted.includes('toggle');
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
  return !new Set([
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
  ]).has(type);
}

function isCheckboxElement(element: Element): boolean {
  return (
    element.localName === 'input' &&
    (element as HTMLInputElement).type.toLowerCase() === 'checkbox'
  );
}

function readFormElementState(
  element: Element,
  operation: FormFieldOperation,
): {
  readonly value: string | undefined;
  readonly checked: boolean | undefined;
} {
  if (operation === 'fill' || operation === 'select') {
    if (element.localName === 'select') {
      return {
        value: (element as HTMLSelectElement).value,
        checked: undefined,
      };
    }
    if (element.localName === 'input' || element.localName === 'textarea') {
      return {
        value: (element as HTMLInputElement | HTMLTextAreaElement).value,
        checked: undefined,
      };
    }
    return { value: undefined, checked: undefined };
  }
  if (element.localName === 'input') {
    return {
      value: undefined,
      checked: (element as HTMLInputElement).checked,
    };
  }
  return { value: undefined, checked: undefined };
}

function readSelectOptions(select: HTMLSelectElement): FormPanelSelectOption[] {
  return Array.from(select.options).map((option) => ({
    value: option.value,
    label: (option.textContent ?? '').trim() || option.value,
    disabled: option.disabled || option.matches(':disabled'),
  }));
}

function optionsSignature(options: readonly FormPanelSelectOption[]): string {
  return JSON.stringify(
    options.map((option) => [option.value, option.label, option.disabled]),
  );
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

function makeFieldExecutionResult(
  draft: DraftField,
  classification: FieldClassification | undefined,
  status: FormFieldExecutionStatus,
  code: FormReasonCode,
): FormFieldExecutionResult {
  return {
    targetId: draft.targetId,
    operation: draft.operation,
    classification: classification ?? draft.baseline?.classification,
    status,
    code,
  };
}

function summarizeExecution(
  proposalId: string,
  fields: readonly FormFieldExecutionResult[],
  cancelled: boolean,
  undoAvailable: boolean,
): FormExecutionResult {
  const completed = fields.filter(
    (field) => field.status === 'completed',
  ).length;
  let status: FormExecutionStatus;
  let code: FormReasonCode;
  if (cancelled) {
    status = 'cancelled';
    code = 'CANCELLED';
  } else if (completed === fields.length && fields.length > 0) {
    status = 'completed';
    code = 'OK';
  } else if (completed > 0) {
    status = 'partial';
    code = 'PARTIAL';
  } else {
    status = 'failed';
    code =
      fields.find((field) => field.status !== 'completed')?.code ??
      'EXECUTION_FAILED';
  }
  return { proposalId, status, code, fields, undoAvailable };
}

function executionResultFromValidation(
  proposalId: string,
  changes: readonly DraftField[],
  validation: ValidationSnapshot,
  code: FormReasonCode,
): FormExecutionResult {
  return summarizeExecution(
    proposalId,
    changes.map((change) => {
      const field = validation.fields.get(change.targetId);
      return {
        targetId: change.targetId,
        operation: change.operation,
        classification: field?.classification,
        status: 'failed' as const,
        code:
          field?.code && field.status === 'rejected'
            ? field.code
            : code === 'CONSENT_REQUIRED'
              ? 'CONSENT_REQUIRED'
              : code,
      };
    }),
    false,
    false,
  );
}

function rejectedExecutionResult(
  proposalId: string,
  code: FormReasonCode,
): FormExecutionResult {
  return {
    proposalId,
    status: 'failed',
    code,
    fields: [],
    undoAvailable: false,
  };
}

function rejectedUndoResult(
  proposalId: string,
  code: FormReasonCode,
): FormUndoResult {
  return {
    proposalId,
    status: 'failed',
    code,
    fields: [],
  };
}

function rejectedProposalResult(
  proposalId: string,
  code: FormReasonCode,
): FormProposalResult {
  return { proposalId, status: 'rejected', code, fields: [] };
}

function makeProposalFieldResult(
  change: DraftField,
  classification: FieldClassification | undefined,
  code: FormReasonCode,
): FormProposalFieldResult {
  return {
    targetId: change.targetId,
    operation: change.operation,
    classification,
    requiresConsent: false,
    dependsOn: [...change.dependsOn],
    status: 'rejected',
    code,
  };
}

function formatFieldError(label: string, code: FormReasonCode): string {
  const messages: Partial<Record<FormReasonCode, string>> = {
    INVALID_REQUEST: 'This change is invalid.',
    STALE_SCREEN: 'The page changed. Refresh and try again.',
    DUPLICATE_TARGET: 'A field can only appear once.',
    UNKNOWN_DEPENDENCY: 'A required field was removed.',
    DEPENDENCY_CYCLE: 'Field dependencies cannot form a cycle.',
    TARGET_MISSING: 'This field is no longer available.',
    RESTRICTED_FIELD: 'This field must be completed manually.',
    NOT_PERMITTED: 'This field does not allow that action.',
    NOT_FILLABLE: 'This field type does not support that action.',
    DISABLED: 'This field is currently disabled.',
    HIDDEN: 'This field is not visible.',
    READONLY: 'This field is read-only.',
    INVALID_VALUE: 'Enter a valid value or option.',
    FIELD_CHANGED: 'This field changed. Review it again.',
    USER_EDITED: 'You changed this field manually. Cancel and start again.',
    APPROVAL_REQUIRED: 'Review and confirm the changes again.',
    APPROVAL_STALE: 'This field changed meaning. Cancel and start again.',
  };
  return `${label}: ${messages[code] ?? 'This change cannot be applied.'}`;
}

function readDependsOn(value: unknown): readonly string[] | undefined {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value) || value.length > MAX_CHANGES) {
    return undefined;
  }
  const dependencyIds: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const id = readString(item, MAX_TARGET_ID_LENGTH);
    if (id === undefined || seen.has(id)) {
      return undefined;
    }
    seen.add(id);
    dependencyIds.push(id);
  }
  return dependencyIds;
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
