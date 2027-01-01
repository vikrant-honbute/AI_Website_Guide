import type { ResolvedWidgetConfig } from '../types/widget';

export function createWidgetStyles(config: ResolvedWidgetConfig): string {
  const theme =
    config.theme === 'dark'
      ? `
        --aj-surface: #111827;
        --aj-text: #f9fafb;
        --aj-muted: #9ca3af;
        --aj-border: rgba(255, 255, 255, 0.1);
        --aj-control: #1f2937;
      `
      : `
        --aj-surface: #ffffff;
        --aj-text: #172033;
        --aj-muted: #64748b;
        --aj-border: rgba(15, 23, 42, 0.08);
        --aj-control: #f1f5f9;
      `;

  return `
    :host {
      all: initial;
      --aj-primary: ${config.primaryColor};
      --aj-user-wave: ${config.userWaveColor};
      --aj-ai-wave: ${config.aiWaveColor};
      ${theme}
      position: fixed;
      z-index: 2147483000;
      right: 22px;
      bottom: calc(20px + env(safe-area-inset-bottom, 0px));
      display: block;
      color: var(--aj-text);
      color-scheme: ${config.theme};
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: 14px;
      line-height: 1.4;
      pointer-events: none;
      -webkit-font-smoothing: antialiased;
    }

    :host([data-position="bottom-left"]) {
      right: auto;
      left: 22px;
    }

    *,
    *::before,
    *::after {
      box-sizing: border-box;
    }

    button {
      color: inherit;
      font: inherit;
    }

    .widget-shell {
      display: grid;
      pointer-events: none;
    }

    .form-proposal-slot {
      position: absolute;
      right: 0;
      bottom: calc(100% + 10px);
      width: min(360px, calc(100vw - 32px));
      pointer-events: none;
    }

    :host([data-position="bottom-left"]) .form-proposal-slot {
      right: auto;
      left: 0;
    }

    .form-proposal-panel [hidden] {
      display: none !important;
    }

    .form-proposal-panel {
      display: grid;
      gap: 10px;
      max-height: min(70vh, 520px);
      overflow: auto;
      border: 1px solid var(--aj-border);
      border-radius: 18px;
      background: var(--aj-surface);
      box-shadow: 0 16px 44px rgba(15, 23, 42, 0.2), 0 2px 8px rgba(15, 23, 42, 0.08);
      padding: 14px;
      color: var(--aj-text);
      pointer-events: auto;
      text-align: left;
    }

    .form-proposal-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
    }

    .form-proposal-eyebrow {
      margin: 0 0 3px;
      color: var(--aj-muted);
      font-size: 9px;
      font-weight: 750;
      letter-spacing: 0.12em;
    }

    .form-proposal-title {
      margin: 0;
      color: var(--aj-text);
      font-size: 14px;
      font-weight: 700;
      letter-spacing: -0.01em;
    }

    .form-proposal-count {
      flex: 0 0 auto;
      border-radius: 99px;
      background: var(--aj-control);
      color: var(--aj-muted);
      font-size: 10px;
      font-weight: 650;
      padding: 4px 8px;
      white-space: nowrap;
    }

    .form-proposal-note,
    .form-proposal-dependency,
    .form-proposal-field-error,
    .form-proposal-status {
      margin: 0;
      color: var(--aj-muted);
      font-size: 10px;
      line-height: 1.45;
    }

    .form-proposal-fields {
      display: grid;
      gap: 9px;
    }

    .form-proposal-field {
      display: grid;
      gap: 5px;
      border-top: 1px solid var(--aj-border);
      padding-top: 9px;
    }

    .form-proposal-field:first-child {
      border-top: 0;
      padding-top: 0;
    }

    .form-proposal-field-head {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 5px;
    }

    .form-proposal-field-label {
      flex: 1 1 auto;
      min-width: 0;
      color: var(--aj-text);
      font-size: 11px;
      font-weight: 650;
    }

    .form-proposal-badge {
      border-radius: 99px;
      background: var(--aj-control);
      color: var(--aj-muted);
      font-size: 9px;
      font-weight: 650;
      padding: 2px 6px;
    }

    .form-proposal-badge[data-consent="true"] {
      background: rgba(180, 83, 9, 0.14);
      color: #b45309;
    }

    .form-proposal-input {
      width: 100%;
      min-height: 32px;
      border: 1px solid var(--aj-border);
      border-radius: 8px;
      outline: 0;
      background: var(--aj-control);
      color: var(--aj-text);
      font: inherit;
      font-size: 11px;
      padding: 6px 8px;
    }

    .form-proposal-input:focus-visible {
      border-color: var(--aj-primary);
      box-shadow: 0 0 0 2px color-mix(in srgb, var(--aj-primary) 22%, transparent);
    }

    .form-proposal-toggle {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      color: var(--aj-text);
      font-size: 11px;
    }

    .form-proposal-toggle-input,
    .form-proposal-consent-input {
      accent-color: var(--aj-primary);
    }

    .form-proposal-remove,
    .form-proposal-cancel,
    .form-proposal-confirm,
    .form-proposal-undo,
    .form-proposal-close {
      min-height: 28px;
      border: 1px solid var(--aj-border);
      border-radius: 8px;
      cursor: pointer;
      font: inherit;
      font-size: 10px;
      font-weight: 650;
      padding: 0 8px;
    }

    .form-proposal-remove,
    .form-proposal-cancel,
    .form-proposal-close,
    .form-proposal-undo {
      background: transparent;
      color: var(--aj-muted);
    }

    .form-proposal-remove:hover,
    .form-proposal-cancel:hover,
    .form-proposal-close:hover,
    .form-proposal-undo:hover {
      background: var(--aj-control);
      color: var(--aj-text);
    }

    .form-proposal-confirm {
      border-color: var(--aj-primary);
      background: var(--aj-primary);
      color: #ffffff;
    }

    .form-proposal-confirm:disabled,
    .form-proposal-input:disabled,
    .form-proposal-remove:disabled,
    .form-proposal-consent-input:disabled {
      cursor: not-allowed;
      opacity: 0.55;
    }

    .form-proposal-consent {
      display: flex;
      align-items: flex-start;
      gap: 7px;
      color: var(--aj-text);
      font-size: 10px;
      line-height: 1.45;
    }

    .form-proposal-consent[hidden] {
      display: none;
    }

    .form-proposal-actions,
    .form-proposal-result-actions {
      display: flex;
      justify-content: flex-end;
      gap: 6px;
    }

    .form-proposal-results {
      display: grid;
      gap: 5px;
    }

    .form-proposal-result-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      border: 1px solid var(--aj-border);
      border-radius: 8px;
      background: var(--aj-control);
      padding: 6px 8px;
      font-size: 10px;
    }

    .form-proposal-result-label {
      min-width: 0;
      overflow: hidden;
      color: var(--aj-text);
      font-weight: 600;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .form-proposal-result-outcome {
      flex: 0 0 auto;
      color: var(--aj-muted);
    }

    .form-proposal-field-error {
      color: #b91c1c;
    }

    .form-proposal-status {
      color: var(--aj-muted);
    }

    .assistant-panel,
    .launcher {
      grid-area: 1 / 1;
      pointer-events: auto;
    }

    .assistant-panel {
      display: flex;
      align-items: center;
      gap: 10px;
      width: min(300px, calc(100vw - 32px));
      min-height: 68px;
      padding: 10px 11px;
      border: 1px solid var(--aj-border);
      border-radius: 20px;
      background: var(--aj-surface);
      box-shadow: 0 12px 36px rgba(15, 23, 42, 0.16), 0 2px 8px rgba(15, 23, 42, 0.06);
      opacity: 0;
      pointer-events: none;
      transform: translateY(8px) scale(0.985);
      transition: opacity 180ms ease, transform 180ms ease;
    }

    .assistant-panel[data-open="true"] {
      opacity: 1;
      pointer-events: auto;
      transform: translateY(0) scale(1);
    }

    .assistant-panel[hidden],
    .launcher[hidden] {
      display: none;
    }

    .waveform {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 1px;
      width: 58px;
      height: 36px;
    }

    .waveform-bar {
      flex: 0 0 2px;
      min-height: 4px;
      border-radius: 999px;
      background: var(--wave-color, var(--aj-primary));
      transition: height 70ms linear, background-color 160ms ease;
    }

    .waveform-slot {
      display: flex;
      flex: 0 0 58px;
      align-items: center;
      justify-content: center;
      height: 40px;
      overflow: hidden;
    }

    .assistant-status {
      flex: 1 1 auto;
      min-width: 0;
      overflow: hidden;
      color: var(--aj-text);
      font-size: 13px;
      font-weight: 550;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .assistant-controls {
      display: flex;
      flex: 0 0 auto;
      align-items: center;
      gap: 5px;
    }

    .microphone-button,
    .close-button,
    .launcher {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: 0;
      cursor: pointer;
      -webkit-tap-highlight-color: transparent;
    }

    .microphone-button {
      width: 40px;
      height: 40px;
      border-radius: 50%;
      background: var(--aj-primary);
      color: #ffffff;
      transition: background-color 160ms ease, transform 160ms ease;
    }

    .microphone-button:hover {
      filter: brightness(0.94);
    }

    .microphone-button[aria-pressed="true"] {
      background: #64748b;
    }

    .microphone-button:active,
    .launcher:active {
      transform: scale(0.96);
    }

    .close-button {
      width: 29px;
      height: 29px;
      border-radius: 50%;
      background: transparent;
      color: var(--aj-muted);
      transition: background-color 160ms ease, color 160ms ease;
    }

    .close-button:hover {
      background: var(--aj-control);
      color: var(--aj-text);
    }

    .microphone-button svg,
    .close-button svg,
    .launcher svg {
      width: 19px;
      height: 19px;
      fill: none;
      stroke: currentColor;
      stroke-linecap: round;
      stroke-linejoin: round;
      stroke-width: 1.8;
    }

    .launcher {
      align-self: end;
      justify-self: end;
      width: 56px;
      height: 56px;
      border: 1px solid rgba(255, 255, 255, 0.24);
      border-radius: 50%;
      background: var(--aj-primary);
      box-shadow: 0 10px 28px rgba(15, 23, 42, 0.22);
      color: #ffffff;
      transition: transform 160ms ease, box-shadow 160ms ease;
    }

    .launcher:hover {
      box-shadow: 0 12px 32px rgba(15, 23, 42, 0.28);
      transform: translateY(-2px);
    }

    .launcher svg {
      width: 25px;
      height: 25px;
    }

    button:focus-visible {
      outline: 3px solid var(--aj-primary);
      outline-offset: 3px;
    }

    @media (max-width: 420px) {
      :host {
        right: 16px;
        bottom: calc(16px + env(safe-area-inset-bottom, 0px));
      }

      :host([data-position="bottom-left"]) {
        right: auto;
        left: 16px;
      }

      .assistant-panel {
        width: min(300px, calc(100vw - 32px));
        gap: 7px;
        padding-inline: 8px;
      }

      .waveform-slot {
        flex-basis: 48px;
      }

      .assistant-status {
        font-size: 12px;
      }

      .microphone-button {
        width: 38px;
        height: 38px;
      }

      .form-proposal-slot {
        width: min(340px, calc(100vw - 32px));
      }
    }

    @media (prefers-reduced-motion: reduce) {
      *,
      *::before,
      *::after {
        scroll-behavior: auto !important;
        transition-duration: 0.01ms !important;
      }
    }
  `;
}
