import type { FieldClassification } from './privacy';

export type FormFieldOperation = 'fill' | 'select' | 'check' | 'uncheck';

export type FormReasonCode =
  | 'OK'
  | 'PARTIAL'
  | 'INVALID_REQUEST'
  | 'PROPOSAL_NOT_FOUND'
  | 'PROPOSAL_IN_PROGRESS'
  | 'STALE_SCREEN'
  | 'DUPLICATE_TARGET'
  | 'UNKNOWN_DEPENDENCY'
  | 'DEPENDENCY_CYCLE'
  | 'DEPENDENCY_FAILED'
  | 'TARGET_MISSING'
  | 'RESTRICTED_FIELD'
  | 'NOT_PERMITTED'
  | 'NOT_FILLABLE'
  | 'DISABLED'
  | 'HIDDEN'
  | 'READONLY'
  | 'INVALID_VALUE'
  | 'FIELD_CHANGED'
  | 'USER_EDITED'
  | 'APPROVAL_REQUIRED'
  | 'APPROVAL_STALE'
  | 'USER_CONFIRMATION_REQUIRED'
  | 'CONSENT_REQUIRED'
  | 'WAIT_TIMEOUT'
  | 'EXECUTION_FAILED'
  | 'VERIFY_FAILED'
  | 'CANCELLED'
  | 'UNDO_NOT_SAFE'
  | 'UNAVAILABLE';

export interface FormFieldChangeBase {
  readonly targetId: string;
  readonly dependsOn?: readonly string[];
}

export interface FormFillChange extends FormFieldChangeBase {
  readonly operation: 'fill';
  readonly value: string;
}

export interface FormSelectChange extends FormFieldChangeBase {
  readonly operation: 'select';
  readonly value: string;
}

export interface FormCheckChange extends FormFieldChangeBase {
  readonly operation: 'check';
}

export interface FormUncheckChange extends FormFieldChangeBase {
  readonly operation: 'uncheck';
}

export type FormFieldChange =
  FormFillChange | FormSelectChange | FormCheckChange | FormUncheckChange;

export interface FormProposalRequest {
  readonly proposalId: string;
  readonly screenRev: number;
  readonly changes: readonly FormFieldChange[];
}

export interface FormProposalConfirmRequest {
  readonly proposalId: string;
  readonly userConfirmed: true;
  readonly consentGranted?: true;
}

export type FormProposalStatus = 'ready' | 'rejected';

export type FormProposalFieldStatus = 'ready' | 'rejected';

export interface FormProposalFieldResult {
  readonly targetId: string;
  readonly operation: FormFieldOperation;
  readonly classification: FieldClassification | undefined;
  readonly requiresConsent: boolean;
  readonly dependsOn: readonly string[];
  readonly status: FormProposalFieldStatus;
  readonly code: FormReasonCode;
}

export interface FormProposalResult {
  readonly proposalId: string;
  readonly status: FormProposalStatus;
  readonly code: FormReasonCode;
  readonly fields: readonly FormProposalFieldResult[];
}

export type FormExecutionStatus =
  'completed' | 'partial' | 'failed' | 'cancelled';

export type FormFieldExecutionStatus =
  'completed' | 'failed' | 'skipped' | 'cancelled';

export interface FormFieldExecutionResult {
  readonly targetId: string;
  readonly operation: FormFieldOperation;
  readonly classification: FieldClassification | undefined;
  readonly status: FormFieldExecutionStatus;
  readonly code: FormReasonCode;
}

export interface FormExecutionResult {
  readonly proposalId: string;
  readonly status: FormExecutionStatus;
  readonly code: FormReasonCode;
  readonly fields: readonly FormFieldExecutionResult[];
  readonly undoAvailable: boolean;
}

export interface FormUndoRequest {
  readonly proposalId: string;
}

export interface FormUndoResult {
  readonly proposalId: string;
  readonly status: FormExecutionStatus;
  readonly code: FormReasonCode;
  readonly fields: readonly FormFieldExecutionResult[];
}

export interface FormFieldExecutionRequest {
  readonly actionId: string;
  readonly operation: FormFieldOperation;
  readonly targetId: string;
  readonly screenRev: number;
  readonly expectedClassification: 'PUBLIC' | 'CONSENT_REQUIRED';
  readonly value?: string;
  readonly expectedValue?: string;
  readonly expectedChecked?: boolean;
  readonly allowEmptyValue?: boolean;
}

export type FormFieldExecutionActionStatus =
  'verified' | 'rejected' | 'failed' | 'uncertain';

export interface FormFieldActionResult {
  readonly actionId: string;
  readonly operation: FormFieldOperation | 'unknown';
  readonly targetId: string | undefined;
  readonly status: FormFieldExecutionActionStatus;
  readonly code: FormReasonCode;
}
