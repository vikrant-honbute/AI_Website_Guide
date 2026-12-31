type LifecycleLogMessage =
  'SDK initialized' | 'Assistant opened' | 'Assistant closed' | 'SDK destroyed';

export function createLogger(
  debug: boolean,
): (message: LifecycleLogMessage) => void {
  return (message) => {
    if (debug) {
      console.info(`[AIJourney] ${message}`);
    }
  };
}
