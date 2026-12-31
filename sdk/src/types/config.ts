export interface AIJourneyConfig {
  clientId: string;
  locale?: string;
  debug?: boolean;
}

export interface ResolvedAIJourneyConfig {
  readonly clientId: string;
  readonly locale: string;
  readonly debug: boolean;
}
