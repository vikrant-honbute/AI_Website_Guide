import type { ResolvedAIJourneyConfig } from '../types/config';

const DEFAULT_LOCALE = 'en-IN';
const DEFAULT_DEBUG = false;
const ALLOWED_OPTIONS = new Set(['clientId', 'locale', 'debug']);

export function resolveConfig(input: unknown): ResolvedAIJourneyConfig {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new TypeError('AIJourney.init() configuration must be an object.');
  }

  const config = input as Record<string, unknown>;

  if (!Object.hasOwn(config, 'clientId')) {
    throw new TypeError(
      'AIJourney.init() requires a non-empty "clientId" string.',
    );
  }

  const unknownOptions = Reflect.ownKeys(config).filter(
    (key) => typeof key !== 'string' || !ALLOWED_OPTIONS.has(key),
  );

  if (unknownOptions.length > 0) {
    const names = unknownOptions.map(String).join(', ');
    throw new TypeError(
      `Unsupported AIJourney configuration option(s): ${names}.`,
    );
  }

  const clientId = config.clientId;
  const locale = config.locale;
  const debug = config.debug;

  if (typeof clientId !== 'string' || clientId.trim().length === 0) {
    throw new TypeError(
      'AIJourney.init() requires a non-empty "clientId" string.',
    );
  }

  if (locale !== undefined && typeof locale !== 'string') {
    throw new TypeError('"locale" must be a string when provided.');
  }

  if (debug !== undefined && typeof debug !== 'boolean') {
    throw new TypeError('"debug" must be a boolean when provided.');
  }

  const resolved: ResolvedAIJourneyConfig = {
    clientId: clientId.trim(),
    locale: locale ?? DEFAULT_LOCALE,
    debug: debug ?? DEFAULT_DEBUG,
  };

  return Object.freeze(resolved);
}
