export interface HighlightOptions {
  readonly color?: string;
  readonly padding?: number;
  readonly borderRadius?: number;
  readonly screenRev?: number;
}

export type HighlightFailureReason =
  | 'invalid_options'
  | 'unavailable'
  | 'stale_screen_revision'
  | 'not_permitted'
  | 'hidden'
  | 'offscreen'
  | 'obstructed';

export type HighlightResult =
  | { readonly success: true; readonly elementId: string }
  | {
      readonly success: false;
      readonly reason: HighlightFailureReason;
    };
