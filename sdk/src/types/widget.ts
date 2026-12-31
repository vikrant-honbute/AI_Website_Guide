export type WidgetPosition = 'bottom-right' | 'bottom-left';
export type WidgetTheme = 'light' | 'dark';

export type AssistantInteractionState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'processing'
  | 'speaking'
  | 'disconnected'
  | 'error';

export type WaveformMode = AssistantInteractionState;

export interface WidgetConfig {
  position?: WidgetPosition;
  primaryColor?: string;
  userWaveColor?: string;
  aiWaveColor?: string;
  theme?: WidgetTheme;
}

export interface ResolvedWidgetConfig {
  readonly position: WidgetPosition;
  readonly primaryColor: string;
  readonly userWaveColor: string;
  readonly aiWaveColor: string;
  readonly theme: WidgetTheme;
}
