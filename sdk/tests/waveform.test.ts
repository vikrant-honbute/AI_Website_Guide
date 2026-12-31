import { describe, expect, it, vi } from 'vitest';
import { resolveConfig } from '../src/core/ConfigManager';
import {
  WaveformRenderer,
  WAVEFORM_BAR_COUNT,
} from '../src/ui/WaveformRenderer';

describe('waveform renderer', () => {
  it('renders externally supplied normalized amplitudes and state colors', () => {
    const element = document.createElement('div');
    const config = resolveConfig({ clientId: 'waveform_test' });
    const renderer = new WaveformRenderer(element, config.widget);
    const amplitudes = Array.from({ length: WAVEFORM_BAR_COUNT }, (_, index) =>
      index === 10 ? 1 : 0,
    );

    renderer.setAmplitudes(amplitudes);
    renderer.setMode('speaking');

    expect(element.children).toHaveLength(WAVEFORM_BAR_COUNT);
    expect(element.children[10]?.getAttribute('style')).toContain('29px');
    expect(element.children[0]?.getAttribute('style')).toContain('4px');
    expect(element.dataset.mode).toBe('speaking');
    expect(element.style.getPropertyValue('--wave-color')).toBe(
      config.widget.aiWaveColor,
    );

    renderer.destroy();
  });

  it('rejects invalid amplitude data', () => {
    const element = document.createElement('div');
    const renderer = new WaveformRenderer(
      element,
      resolveConfig({ clientId: 'waveform_test' }).widget,
    );

    expect(() => renderer.setAmplitudes([])).toThrow(
      'at least one normalized amplitude',
    );
    expect(() =>
      renderer.setAmplitudes(
        Array.from({ length: WAVEFORM_BAR_COUNT }, () => Number.NaN),
      ),
    ).toThrow('finite numbers between 0 and 1');
    renderer.destroy();
  });

  it('resamples non-empty normalized amplitude input to the bar count', () => {
    const element = document.createElement('div');
    const renderer = new WaveformRenderer(
      element,
      resolveConfig({ clientId: 'waveform_test' }).widget,
    );

    renderer.setAmplitudes([0, 1]);

    expect(element.children).toHaveLength(WAVEFORM_BAR_COUNT);
    expect(element.children[0]?.getAttribute('style')).toContain('4px');
    expect(
      element.children[WAVEFORM_BAR_COUNT - 1]?.getAttribute('style'),
    ).toContain('29px');
    renderer.destroy();
  });

  it('cancels its animation frame and event listeners when destroyed', () => {
    const cancelFrame = vi.spyOn(window, 'cancelAnimationFrame');
    const element = document.createElement('div');
    const renderer = new WaveformRenderer(
      element,
      resolveConfig({ clientId: 'waveform_test' }).widget,
    );

    renderer.start();
    renderer.destroy();
    renderer.destroy();

    expect(cancelFrame).toHaveBeenCalledOnce();
    expect(element.childElementCount).toBe(0);
  });
});
