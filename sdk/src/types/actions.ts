export type ActionOperation =
  'highlight' | 'clearHighlight' | 'scroll' | 'click';

export type ActionStatus =
  'executed' | 'verified' | 'rejected' | 'failed' | 'uncertain';

export type ActionReasonCode =
  | 'OK'
  | 'INVALID_REQUEST'
  | 'ACTION_ID_CONFLICT'
  | 'UNSUPPORTED_ACTION'
  | 'TARGET_MISSING'
  | 'STALE_SCREEN'
  | 'NOT_PERMITTED'
  | 'HIDDEN'
  | 'OFFSCREEN'
  | 'OBSTRUCTED'
  | 'DISABLED'
  | 'UNKNOWN_EFFECT'
  | 'RESTRICTED_EFFECT'
  | 'UNSAFE_NAVIGATION'
  | 'NOT_CLICKABLE'
  | 'UNVERIFIED'
  | 'CANCELLED'
  | 'EXECUTION_FAILED'
  | 'UNAVAILABLE';

export interface BaseTargetActionRequest {
  readonly actionId: string;
  readonly targetId: string;
  readonly screenRev: number;
}

export interface HighlightActionRequest extends BaseTargetActionRequest {
  readonly op: 'highlight';
  readonly color?: string;
  readonly padding?: number;
  readonly borderRadius?: number;
}

export interface ClearHighlightActionRequest {
  readonly actionId: string;
  readonly op: 'clearHighlight';
}

export interface ScrollActionRequest extends BaseTargetActionRequest {
  readonly op: 'scroll';
}

export interface ClickActionRequest extends BaseTargetActionRequest {
  readonly op: 'click';
}

export type ActionRequest =
  | HighlightActionRequest
  | ClearHighlightActionRequest
  | ScrollActionRequest
  | ClickActionRequest;

export interface ActionResult {
  readonly actionId: string;
  readonly operation: ActionOperation | 'unknown';
  readonly targetId: string | undefined;
  readonly status: ActionStatus;
  readonly code: ActionReasonCode;
}
