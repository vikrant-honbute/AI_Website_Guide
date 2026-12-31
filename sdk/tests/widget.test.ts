import { afterEach, describe, expect, it, vi } from 'vitest';
import { AIJourney } from '../src';
import type { JourneySDK } from '../src/core/JourneySDK';
import type { AssistantInteractionState } from '../src/types/widget';

const instances: JourneySDK[] = [];

function createInstance(): JourneySDK {
  const instance = AIJourney.init({ clientId: 'fintech_widget_test' });
  instances.push(instance);
  return instance;
}

function getWidgetRoot(): ShadowRoot {
  const host = document.querySelector<HTMLDivElement>('[data-ai-journey-host]');
  if (!host?.shadowRoot) {
    throw new Error(
      'Expected the assistant widget to be mounted in Shadow DOM.',
    );
  }

  return host.shadowRoot;
}

afterEach(() => {
  for (const instance of instances) {
    instance.destroy();
  }
  instances.length = 0;
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('assistant widget', () => {
  it('creates one isolated Shadow DOM widget and launcher', () => {
    const hostPageStyleCount = document.head.querySelectorAll('style').length;
    const instance = createInstance();
    const root = getWidgetRoot();

    expect(instance.getState()).toBe('ready');
    expect(document.querySelectorAll('[data-ai-journey-host]')).toHaveLength(1);
    expect(root.querySelector('.launcher')).not.toBeNull();
    expect(root.querySelectorAll('.waveform-bar')).toHaveLength(20);
    expect(document.head.querySelectorAll('style')).toHaveLength(
      hostPageStyleCount,
    );
    expect(root.querySelector('style')?.textContent).toContain(':host');
  });

  it('opens and closes through the SDK and accessible widget buttons', async () => {
    const instance = createInstance();
    const root = getWidgetRoot();
    const panel = root.querySelector<HTMLElement>('.assistant-panel');
    const launcher = root.querySelector<HTMLButtonElement>('.launcher');

    expect(panel?.hidden).toBe(true);
    expect(launcher?.hidden).toBe(false);

    launcher?.click();
    expect(instance.getState()).toBe('open');
    expect(panel?.hidden).toBe(false);
    expect(root.activeElement?.getAttribute('aria-label')).toBe(
      'Mute microphone',
    );

    vi.useFakeTimers();
    root.querySelector<HTMLButtonElement>('.close-button')?.click();
    expect(instance.getState()).toBe('closed');
    expect(panel?.inert).toBe(true);
    expect(panel?.getAttribute('aria-hidden')).toBe('true');
    expect(launcher?.hidden).toBe(false);
    expect(root.activeElement).toBe(launcher);
    await vi.advanceTimersByTimeAsync(200);
    expect(panel?.hidden).toBe(true);
    vi.useRealTimers();
  });

  it('keeps duplicate initialization from adding another widget', () => {
    const instance = createInstance();
    const duplicate = AIJourney.init({ clientId: 'fintech_widget_test' });

    expect(duplicate).toBe(instance);
    expect(document.querySelectorAll('[data-ai-journey-host]')).toHaveLength(1);
  });

  it.each([
    ['idle', 'How can I help?'],
    ['connecting', 'Connecting...'],
    ['listening', 'Listening...'],
    ['processing', 'Thinking...'],
    ['speaking', 'Speaking...'],
    ['disconnected', 'Reconnecting...'],
    ['error', 'Something went wrong. Please try again.'],
  ] as const)(
    'renders the %s interaction state independently of SDK lifecycle',
    (state, expectedStatus) => {
      const instance = createInstance();
      const root = getWidgetRoot();

      instance.setInteractionState(state as AssistantInteractionState);

      expect(instance.getState()).toBe('ready');
      expect(root.querySelector('[role="status"]')?.textContent).toBe(
        expectedStatus,
      );
      expect(root.querySelector('.waveform')?.getAttribute('data-mode')).toBe(
        state,
      );
    },
  );

  it('reports microphone changes and keeps AI speaking visible while muted', () => {
    const requestFrame = vi.spyOn(window, 'requestAnimationFrame');
    const instance = createInstance();
    const root = getWidgetRoot();
    const changes: boolean[] = [];
    instance.onMicrophoneMuteChange((muted) => changes.push(muted));
    instance.open();

    root.querySelector<HTMLButtonElement>('.microphone-button')?.click();
    expect(instance.isMicrophoneMuted()).toBe(true);
    expect(changes).toEqual([true]);

    instance.setInteractionState('speaking');

    expect(root.querySelector('[role="status"]')?.textContent).toBe(
      'Speaking... · microphone muted',
    );
    expect(root.querySelector('.waveform')?.getAttribute('data-mode')).toBe(
      'speaking',
    );
    expect(requestFrame).toHaveBeenCalled();

    instance.setMicrophoneMuted(false);
    expect(instance.isMicrophoneMuted()).toBe(false);
    expect(changes).toEqual([true, false]);
    expect(
      root
        .querySelector<HTMLButtonElement>('.microphone-button')
        ?.getAttribute('aria-label'),
    ).toBe('Mute microphone');
  });

  it('stops user waveform activity while muted and supports responsive accessible controls', () => {
    const requestFrame = vi.spyOn(window, 'requestAnimationFrame');
    const instance = createInstance();
    const root = getWidgetRoot();
    const styleText = root.querySelector('style')?.textContent ?? '';

    instance.setMicrophoneMuted(true);
    instance.setInteractionState('listening');

    expect(root.querySelector('[role="status"]')?.textContent).toBe(
      'Microphone muted',
    );
    expect(requestFrame).not.toHaveBeenCalled();
    expect(
      root
        .querySelector<HTMLButtonElement>('.microphone-button')
        ?.getAttribute('aria-pressed'),
    ).toBe('true');
    expect(
      root
        .querySelector<HTMLButtonElement>('.close-button')
        ?.getAttribute('aria-label'),
    ).toBe('Close assistant');
    expect(styleText).toContain('@media (max-width: 420px)');
    expect(styleText).toContain('calc(100vw - 32px)');
    expect(styleText).toContain('prefers-reduced-motion: reduce');
  });

  it('resets interaction and waveform state on stop without closing the SDK', () => {
    const instance = createInstance();
    const root = getWidgetRoot();
    instance.open();
    instance.setInteractionState('speaking');
    instance.setWaveformAmplitudes(Array.from({ length: 20 }, () => 1));

    instance.stop();

    expect(instance.getState()).toBe('open');
    expect(root.querySelector('.waveform')?.getAttribute('data-mode')).toBe(
      'idle',
    );
    expect(root.querySelector('[role="status"]')?.textContent).toBe(
      'How can I help?',
    );
  });

  it('destroys the widget and allows a clean reinitialization', () => {
    const cancelFrame = vi.spyOn(window, 'cancelAnimationFrame');
    const oldInstance = createInstance();
    oldInstance.open();
    oldInstance.setInteractionState('speaking');
    oldInstance.setWaveformAmplitudes(Array.from({ length: 20 }, () => 1));
    const oldHost = document.querySelector('[data-ai-journey-host]');

    oldInstance.destroy();
    expect(document.querySelector('[data-ai-journey-host]')).toBeNull();
    expect(oldHost?.isConnected).toBe(false);
    expect(cancelFrame).toHaveBeenCalled();

    const newInstance = AIJourney.init({ clientId: 'fintech_widget_test' });
    instances.push(newInstance);
    oldInstance.destroy();

    expect(newInstance.getState()).toBe('ready');
    expect(document.querySelectorAll('[data-ai-journey-host]')).toHaveLength(1);
  });

  it('clears close-transition timers when the widget is destroyed', () => {
    vi.useFakeTimers();
    const instance = createInstance();
    instance.open();
    instance.close();
    instance.destroy();

    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });

  it('uses the configured side, theme, and brand colors', () => {
    const instance = AIJourney.init({
      clientId: 'fintech_widget_theme',
      widget: {
        position: 'bottom-left',
        theme: 'dark',
        primaryColor: '#123456',
        userWaveColor: '#234567',
        aiWaveColor: '#345678',
      },
    });
    instances.push(instance);

    const host = document.querySelector<HTMLDivElement>(
      '[data-ai-journey-host]',
    );
    const root = getWidgetRoot();
    const styleText = root.querySelector('style')?.textContent ?? '';

    expect(host?.dataset.position).toBe('bottom-left');
    expect(host?.dataset.theme).toBe('dark');
    expect(styleText).toContain('--aj-primary: #123456');
    expect(styleText).toContain('--aj-user-wave: #234567');
    expect(styleText).toContain('--aj-ai-wave: #345678');
  });
});
