import { resolveConfig } from './core/ConfigManager';
import { JourneySDK } from './core/JourneySDK';
import type { AIJourneyConfig } from './types/config';

export type {
  PermittedScreenAction,
  ScreenChangedEvent,
  ScreenChangedListener,
  ScreenContext,
  ScreenContextElement,
  ScreenContextLimits,
  ScreenElementVisibility,
} from './types/screenContext';
export type {
  HighlightFailureReason,
  HighlightOptions,
  HighlightResult,
} from './types/highlight';

export const version = '1.0.0';

let activeInstance: JourneySDK | undefined;

export const AIJourney = Object.freeze({
  version,

  init(config: AIJourneyConfig): JourneySDK {
    const resolvedConfig = resolveConfig(config);

    if (activeInstance) {
      if (configsAreEqual(activeInstance.getConfig(), resolvedConfig)) {
        return activeInstance;
      }

      throw new Error(
        'AIJourney is already initialized with a different configuration. Destroy the active instance before initializing another configuration.',
      );
    }

    const instance = new JourneySDK(resolvedConfig, (destroyedInstance) => {
      if (activeInstance === destroyedInstance) {
        activeInstance = undefined;
      }
    });

    activeInstance = instance;
    return instance;
  },
});

function configsAreEqual(
  first: ReturnType<JourneySDK['getConfig']>,
  second: ReturnType<typeof resolveConfig>,
): boolean {
  return (
    first.clientId === second.clientId &&
    first.locale === second.locale &&
    first.debug === second.debug &&
    first.widget.position === second.widget.position &&
    first.widget.primaryColor === second.widget.primaryColor &&
    first.widget.userWaveColor === second.widget.userWaveColor &&
    first.widget.aiWaveColor === second.widget.aiWaveColor &&
    first.widget.theme === second.widget.theme &&
    first.screenContext.maxElements === second.screenContext.maxElements &&
    first.screenContext.maxTextLength === second.screenContext.maxTextLength &&
    first.screenContext.maxOptionsPerElement ===
      second.screenContext.maxOptionsPerElement
  );
}
