import type { FieldClassification } from './privacy';

export type ScreenElementVisibility =
  'visible' | 'hidden' | 'offscreen' | 'obstructed';

export type PermittedScreenAction =
  'activate' | 'focus' | 'select' | 'toggle' | 'fill';

export type ScreenClickEffect = 'read-only' | 'accordion' | 'navigation';

export interface ScreenContextLimits {
  maxElements?: number;
  maxTextLength?: number;
  maxOptionsPerElement?: number;
}

export interface ResolvedScreenContextLimits {
  readonly maxElements: number;
  readonly maxTextLength: number;
  readonly maxOptionsPerElement: number;
}

export interface ScreenContextElement {
  id: string;
  role: string;
  label?: string;
  text?: string;
  options?: string[];
  disabledOptions?: string[];
  visibility: ScreenElementVisibility;
  inViewport: boolean;
  enabled: boolean;
  required: boolean;
  readOnly: boolean;
  expanded?: boolean;
  clickEffect?: ScreenClickEffect;
  fieldClassification?: FieldClassification;
  permittedActions: PermittedScreenAction[];
}

export interface ScreenContext {
  version: 1;
  screenRev: number;
  page: {
    title?: string;
  };
  elements: ScreenContextElement[];
  truncated: boolean;
}

export interface ScreenChangedEvent {
  screenRev: number;
  context: ScreenContext;
}

export type ScreenChangedListener = (event: ScreenChangedEvent) => void;
