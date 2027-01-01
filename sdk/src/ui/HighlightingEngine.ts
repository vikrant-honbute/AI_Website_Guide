import type {
  HighlightFailureReason,
  HighlightOptions,
  HighlightResult,
} from '../types/highlight';
import type {
  ScreenContext,
  ScreenContextElement,
} from '../types/screenContext';
import { ScreenContextExtractor } from '../context/ScreenContextExtractor';

const DEFAULT_COLOR = '#8B5CF6';
const DEFAULT_PADDING = 4;
const DEFAULT_BORDER_RADIUS = 12;
const COLOR_PATTERN = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i;
const ALLOWED_OPTIONS = new Set([
  'color',
  'padding',
  'borderRadius',
  'screenRev',
]);
const HIGHLIGHT_STYLES = `
  :host {
    all: initial;
    display: block;
    position: fixed !important;
    z-index: 2147482999 !important;
    pointer-events: none !important;
  }

  .highlight-frame {
    position: absolute;
    inset: 0;
    box-sizing: border-box;
    border: 2px solid var(--aj-highlight-color);
    border-radius: var(--aj-highlight-radius);
    background: transparent;
    box-shadow: 0 0 12px 2px
      color-mix(in srgb, var(--aj-highlight-color) 45%, transparent);
    pointer-events: none;
    animation: highlight-pulse 1.8s ease-in-out infinite;
  }

  @keyframes highlight-pulse {
    0%,
    100% {
      box-shadow: 0 0 8px 1px
        color-mix(in srgb, var(--aj-highlight-color) 32%, transparent);
    }

    50% {
      box-shadow: 0 0 14px 3px
        color-mix(in srgb, var(--aj-highlight-color) 54%, transparent);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .highlight-frame {
      animation: none;
    }
  }
`;

interface ResolvedHighlightOptions {
  color: string;
  padding: number;
  borderRadius: number;
  screenRev?: number;
}

interface ActiveHighlight {
  elementId: string;
  options: ResolvedHighlightOptions;
}

type ValidationResult =
  { success: true; options: ResolvedHighlightOptions } | { success: false };

export class HighlightingEngine {
  readonly #document: Document;
  readonly #extractor: ScreenContextExtractor;
  readonly #getCurrentContext: () => ScreenContext;
  #active: ActiveHighlight | undefined;
  #host: HTMLDivElement | undefined;
  #frame: HTMLDivElement | undefined;
  #view: Window | undefined;
  #resizeObserver: ResizeObserver | undefined;
  #animationFrameId: number | undefined;
  #disposed = false;

  constructor(
    document: Document,
    extractor: ScreenContextExtractor,
    getCurrentContext: () => ScreenContext,
  ) {
    this.#document = document;
    this.#extractor = extractor;
    this.#getCurrentContext = getCurrentContext;
  }

  highlight(elementId: string, input?: HighlightOptions): HighlightResult {
    this.clearHighlight();
    if (this.#disposed || typeof elementId !== 'string' || !elementId) {
      return { success: false, reason: 'unavailable' };
    }

    const validation = this.#resolveOptions(input);
    if (!validation.success) {
      return { success: false, reason: 'invalid_options' };
    }

    const context = this.#getCurrentContext();
    if (
      validation.options.screenRev !== undefined &&
      validation.options.screenRev !== context.screenRev
    ) {
      return { success: false, reason: 'stale_screen_revision' };
    }

    const elementContext = context.elements.find(
      (element) => element.id === elementId,
    );
    if (!elementContext) {
      return { success: false, reason: 'unavailable' };
    }

    const reason = this.#getContextFailure(elementContext);
    if (reason) {
      return { success: false, reason };
    }

    const target = this.#extractor.resolveTarget(elementId);
    if (!target) {
      return { success: false, reason: 'unavailable' };
    }

    const view = this.#document.defaultView;
    if (
      !view ||
      typeof view.requestAnimationFrame !== 'function' ||
      typeof view.cancelAnimationFrame !== 'function'
    ) {
      return { success: false, reason: 'unavailable' };
    }

    this.#view = view;
    this.#active = { elementId, options: validation.options };
    if (!this.#createOverlay(validation.options)) {
      this.clearHighlight();
      return { success: false, reason: 'unavailable' };
    }

    this.#attachTracking(target.element);
    const initialFailure = this.#updatePosition();
    if (initialFailure) {
      this.clearHighlight();
      return { success: false, reason: initialFailure };
    }

    this.#scheduleFrame();
    return { success: true, elementId };
  }

  hasActiveHighlight(): boolean {
    return this.#active !== undefined && this.#host !== undefined;
  }

  clearHighlight(): void {
    if (this.#animationFrameId !== undefined && this.#view) {
      this.#view.cancelAnimationFrame(this.#animationFrameId);
    }
    this.#animationFrameId = undefined;

    this.#resizeObserver?.disconnect();
    this.#resizeObserver = undefined;
    this.#document.removeEventListener('scroll', this.#scheduleFrame, true);
    this.#view?.removeEventListener('scroll', this.#scheduleFrame);
    this.#view?.removeEventListener('resize', this.#scheduleFrame);
    this.#host?.remove();

    this.#active = undefined;
    this.#host = undefined;
    this.#frame = undefined;
    this.#view = undefined;
  }

  dispose(): void {
    if (this.#disposed) {
      return;
    }

    this.clearHighlight();
    this.#disposed = true;
  }

  readonly #scheduleFrame = (): void => {
    if (
      !this.#active ||
      !this.#view ||
      this.#animationFrameId !== undefined ||
      this.#disposed
    ) {
      return;
    }

    this.#animationFrameId = this.#view.requestAnimationFrame(
      this.#updateFrame,
    );
  };

  readonly #updateFrame = (): void => {
    this.#animationFrameId = undefined;
    if (!this.#active || this.#disposed) {
      return;
    }

    if (this.#updatePosition()) {
      this.clearHighlight();
      return;
    }

    this.#scheduleFrame();
  };

  #updatePosition(): HighlightFailureReason | undefined {
    const active = this.#active;
    if (!active || !this.#host || !this.#frame) {
      return 'unavailable';
    }

    const target = this.#extractor.resolveTarget(active.elementId);
    if (!target) {
      return 'unavailable';
    }

    const failure = this.#getContextFailure(target.context);
    if (failure) {
      return failure;
    }

    const rect = target.element.getBoundingClientRect();
    if (
      !Number.isFinite(rect.left) ||
      !Number.isFinite(rect.top) ||
      !Number.isFinite(rect.width) ||
      !Number.isFinite(rect.height)
    ) {
      return 'unavailable';
    }

    const { padding } = active.options;
    this.#setImportantStyle(this.#host, 'left', `${rect.left - padding}px`);
    this.#setImportantStyle(this.#host, 'top', `${rect.top - padding}px`);
    this.#setImportantStyle(
      this.#host,
      'width',
      `${rect.width + padding * 2}px`,
    );
    this.#setImportantStyle(
      this.#host,
      'height',
      `${rect.height + padding * 2}px`,
    );
    return undefined;
  }

  #createOverlay(options: ResolvedHighlightOptions): boolean {
    const host = this.#document.createElement('div');
    host.setAttribute('data-ai-journey-host', '');
    host.setAttribute('data-ai-journey-exclude', '');
    host.setAttribute('data-ai-journey-highlight-host', '');
    host.setAttribute('aria-hidden', 'true');
    this.#setImportantStyle(host, 'position', 'fixed');
    this.#setImportantStyle(host, 'z-index', '2147482999');
    this.#setImportantStyle(host, 'pointer-events', 'none');

    if (typeof host.attachShadow !== 'function') {
      return false;
    }

    const shadow = host.attachShadow({ mode: 'open' });
    const style = this.#document.createElement('style');
    style.textContent = HIGHLIGHT_STYLES;
    const frame = this.#document.createElement('div');
    frame.className = 'highlight-frame';
    frame.style.setProperty('--aj-highlight-color', options.color);
    frame.style.setProperty(
      '--aj-highlight-radius',
      `${options.borderRadius}px`,
    );
    shadow.append(style, frame);

    const mountPoint = this.#document.body ?? this.#document.documentElement;
    if (!mountPoint) {
      return false;
    }

    mountPoint.append(host);
    this.#host = host;
    this.#frame = frame;
    return true;
  }

  #attachTracking(target: Element): void {
    const view = this.#view;
    if (!view) {
      return;
    }

    view.addEventListener('scroll', this.#scheduleFrame, { passive: true });
    view.addEventListener('resize', this.#scheduleFrame, { passive: true });
    this.#document.addEventListener('scroll', this.#scheduleFrame, {
      capture: true,
      passive: true,
    });

    if (typeof ResizeObserver !== 'undefined') {
      this.#resizeObserver = new ResizeObserver(this.#scheduleFrame);
      this.#resizeObserver.observe(target);
    }
  }

  #getContextFailure(
    element: ScreenContextElement,
  ): HighlightFailureReason | undefined {
    if (element.permittedActions.length === 0) {
      return 'not_permitted';
    }

    switch (element.visibility) {
      case 'hidden':
        return 'hidden';
      case 'offscreen':
        return 'offscreen';
      case 'obstructed':
        return 'obstructed';
      case 'visible':
        return undefined;
    }
  }

  #resolveOptions(input: unknown): ValidationResult {
    if (
      input !== undefined &&
      (typeof input !== 'object' || input === null || Array.isArray(input))
    ) {
      return { success: false };
    }

    const values = (input ?? {}) as Record<string, unknown>;
    if (
      Reflect.ownKeys(values).some(
        (key) => typeof key !== 'string' || !ALLOWED_OPTIONS.has(key),
      )
    ) {
      return { success: false };
    }

    const color = values.color ?? DEFAULT_COLOR;
    const padding = values.padding ?? DEFAULT_PADDING;
    const borderRadius = values.borderRadius ?? DEFAULT_BORDER_RADIUS;
    const screenRev = values.screenRev;
    if (typeof color !== 'string' || !COLOR_PATTERN.test(color)) {
      return { success: false };
    }
    if (
      typeof padding !== 'number' ||
      !Number.isFinite(padding) ||
      padding < 0 ||
      padding > 50
    ) {
      return { success: false };
    }
    if (
      typeof borderRadius !== 'number' ||
      !Number.isFinite(borderRadius) ||
      borderRadius < 0 ||
      borderRadius > 100
    ) {
      return { success: false };
    }
    if (
      screenRev !== undefined &&
      (typeof screenRev !== 'number' ||
        !Number.isSafeInteger(screenRev) ||
        screenRev < 0)
    ) {
      return { success: false };
    }

    return {
      success: true,
      options: {
        color,
        padding,
        borderRadius,
        ...(screenRev === undefined ? {} : { screenRev }),
      },
    };
  }

  #setImportantStyle(
    element: HTMLElement,
    property: string,
    value: string,
  ): void {
    element.style.setProperty(property, value, 'important');
  }
}
