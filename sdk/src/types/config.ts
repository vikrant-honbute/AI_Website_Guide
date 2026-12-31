import type { ResolvedWidgetConfig, WidgetConfig } from './widget';
import type {
  ResolvedScreenContextLimits,
  ScreenContextLimits,
} from './screenContext';

export interface AIJourneyConfig {
  clientId: string;
  locale?: string;
  debug?: boolean;
  widget?: WidgetConfig;
  screenContext?: ScreenContextLimits;
}

export interface ResolvedAIJourneyConfig {
  readonly clientId: string;
  readonly locale: string;
  readonly debug: boolean;
  readonly widget: ResolvedWidgetConfig;
  readonly screenContext: ResolvedScreenContextLimits;
}
