import type { ResolvedAIJourneyConfig } from '../types/config';
import type { ResolvedScreenContextLimits } from '../types/screenContext';
import type { ResolvedWidgetConfig } from '../types/widget';

const DEFAULT_LOCALE = 'en-IN';
const DEFAULT_DEBUG = false;
const DEFAULT_SCREEN_CONTEXT: ResolvedScreenContextLimits = Object.freeze({
  maxElements: 100,
  maxTextLength: 200,
  maxOptionsPerElement: 25,
});
const DEFAULT_WIDGET_CONFIG: ResolvedWidgetConfig = Object.freeze({
  position: 'bottom-right',
  primaryColor: '#2563EB',
  userWaveColor: '#10B981',
  aiWaveColor: '#3B82F6',
  theme: 'light',
});
const ALLOWED_OPTIONS = new Set([
  'clientId',
  'locale',
  'debug',
  'widget',
  'screenContext',
]);
const ALLOWED_WIDGET_OPTIONS = new Set([
  'position',
  'primaryColor',
  'userWaveColor',
  'aiWaveColor',
  'theme',
]);
const HEX_COLOR_PATTERN = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i;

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

  const widget = resolveWidgetConfig(config.widget);
  const resolved: ResolvedAIJourneyConfig = {
    clientId: clientId.trim(),
    locale: locale ?? DEFAULT_LOCALE,
    debug: debug ?? DEFAULT_DEBUG,
    widget,
    screenContext: resolveScreenContextLimits(config.screenContext),
  };

  return Object.freeze(resolved);
}

function resolveScreenContextLimits(
  input: unknown,
): ResolvedScreenContextLimits {
  if (input === undefined) {
    return DEFAULT_SCREEN_CONTEXT;
  }

  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new TypeError('"screenContext" must be an object when provided.');
  }

  const config = input as Record<string, unknown>;
  const allowedOptions = new Set([
    'maxElements',
    'maxTextLength',
    'maxOptionsPerElement',
  ]);
  const unknownOptions = Reflect.ownKeys(config).filter(
    (key) => typeof key !== 'string' || !allowedOptions.has(key),
  );

  if (unknownOptions.length > 0) {
    const names = unknownOptions.map(String).join(', ');
    throw new TypeError(`Unsupported screenContext option(s): ${names}.`);
  }

  const resolved: ResolvedScreenContextLimits = {
    maxElements: resolveLimit(
      config.maxElements,
      DEFAULT_SCREEN_CONTEXT.maxElements,
      'screenContext.maxElements',
      500,
    ),
    maxTextLength: resolveLimit(
      config.maxTextLength,
      DEFAULT_SCREEN_CONTEXT.maxTextLength,
      'screenContext.maxTextLength',
      2000,
    ),
    maxOptionsPerElement: resolveLimit(
      config.maxOptionsPerElement,
      DEFAULT_SCREEN_CONTEXT.maxOptionsPerElement,
      'screenContext.maxOptionsPerElement',
      100,
    ),
  };

  return Object.freeze(resolved);
}

function resolveLimit(
  value: unknown,
  fallback: number,
  property: string,
  maximum: number,
): number {
  if (value === undefined) {
    return fallback;
  }

  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > maximum
  ) {
    throw new TypeError(
      `"${property}" must be an integer between 1 and ${maximum}.`,
    );
  }

  return value;
}

function resolveWidgetConfig(input: unknown): ResolvedWidgetConfig {
  if (input === undefined) {
    return DEFAULT_WIDGET_CONFIG;
  }

  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new TypeError('"widget" must be an object when provided.');
  }

  const config = input as Record<string, unknown>;
  const unknownOptions = Reflect.ownKeys(config).filter(
    (key) => typeof key !== 'string' || !ALLOWED_WIDGET_OPTIONS.has(key),
  );

  if (unknownOptions.length > 0) {
    const names = unknownOptions.map(String).join(', ');
    throw new TypeError(
      `Unsupported widget configuration option(s): ${names}.`,
    );
  }

  const position =
    config.position === undefined
      ? DEFAULT_WIDGET_CONFIG.position
      : config.position;
  const theme =
    config.theme === undefined ? DEFAULT_WIDGET_CONFIG.theme : config.theme;

  if (position !== 'bottom-right' && position !== 'bottom-left') {
    throw new TypeError(
      '"widget.position" must be "bottom-right" or "bottom-left".',
    );
  }

  if (theme !== 'light' && theme !== 'dark') {
    throw new TypeError('"widget.theme" must be "light" or "dark".');
  }

  const primaryColor = resolveColor(
    config.primaryColor,
    DEFAULT_WIDGET_CONFIG.primaryColor,
    'widget.primaryColor',
  );
  const userWaveColor = resolveColor(
    config.userWaveColor,
    DEFAULT_WIDGET_CONFIG.userWaveColor,
    'widget.userWaveColor',
  );
  const aiWaveColor = resolveColor(
    config.aiWaveColor,
    DEFAULT_WIDGET_CONFIG.aiWaveColor,
    'widget.aiWaveColor',
  );

  const resolved: ResolvedWidgetConfig = {
    position,
    primaryColor,
    userWaveColor,
    aiWaveColor,
    theme,
  };

  return Object.freeze(resolved);
}

function resolveColor(
  value: unknown,
  fallback: string,
  property: string,
): string {
  if (value === undefined) {
    return fallback;
  }

  if (typeof value !== 'string' || !HEX_COLOR_PATTERN.test(value)) {
    throw new TypeError(
      `"${property}" must be a hexadecimal color such as "#2563EB".`,
    );
  }

  return value;
}
