export type FieldClassification = 'PUBLIC' | 'CONSENT_REQUIRED' | 'RESTRICTED';

export type FieldFillPreviewStatus = 'ready' | 'rejected';

export type FieldFillStatus = 'verified' | 'rejected' | 'failed' | 'uncertain';

export type FieldFillReasonCode =
  | 'OK'
  | 'INVALID_REQUEST'
  | 'TARGET_MISSING'
  | 'STALE_SCREEN'
  | 'NOT_PERMITTED'
  | 'NOT_FILLABLE'
  | 'RESTRICTED_FIELD'
  | 'DISABLED'
  | 'HIDDEN'
  | 'READONLY'
  | 'INVALID_VALUE'
  | 'USER_CONFIRMATION_REQUIRED'
  | 'CONSENT_REQUIRED'
  | 'PREVIEW_NOT_FOUND'
  | 'PREVIEW_EXPIRED'
  | 'FIELD_CHANGED'
  | 'EXECUTION_FAILED'
  | 'VERIFY_FAILED'
  | 'UNAVAILABLE';

export interface FieldFillPreviewRequest {
  readonly targetId: string;
  readonly screenRev: number;
  readonly value: string;
}

export interface FieldFillPreviewResult {
  readonly previewId: string;
  readonly targetId: string | undefined;
  readonly classification: FieldClassification | undefined;
  readonly requiresConsent: boolean;
  readonly status: FieldFillPreviewStatus;
  readonly code: FieldFillReasonCode;
}

export interface FieldFillConfirmRequest {
  readonly previewId: string;
  readonly userConfirmed: true;
  readonly consentGranted?: true;
}

export interface FieldFillResult {
  readonly previewId: string;
  readonly targetId: string | undefined;
  readonly classification: FieldClassification | undefined;
  readonly status: FieldFillStatus;
  readonly code: FieldFillReasonCode;
}
