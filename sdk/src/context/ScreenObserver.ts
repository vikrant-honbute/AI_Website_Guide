import type {
  ScreenChangedEvent,
  ScreenChangedListener,
  ScreenContext,
} from '../types/screenContext';
import { ScreenContextExtractor } from './ScreenContextExtractor';

const DEBOUNCE_DELAY_MS = 200;
const MAX_WAIT_MS = 1000;
const OBSERVED_ATTRIBUTES = [
  'aria-controls',
  'aria-disabled',
  'aria-expanded',
  'aria-hidden',
  'aria-label',
  'aria-labelledby',
  'aria-required',
  'aria-readonly',
  'aria-selected',
  'aria-checked',
  'autocomplete',
  'class',
  'content',
  'data-ai-journey-actions',
  'data-ai-journey-click-effect',
  'data-ai-journey-exclude',
  'data-ai-journey-field-classification',
  'data-ai-journey-label',
  'data-ai-journey-private',
  'data-ai-journey-scope',
  'data-ai-journey-sensitive',
  'data-ai-journey-text',
  'disabled',
  'hidden',
  'href',
  'id',
  'multiple',
  'name',
  'open',
  'placeholder',
  'readonly',
  'required',
  'role',
  'style',
  'type',
];
const PRIVACY_ATTRIBUTES = new Set([
  'data-ai-journey-exclude',
  'data-ai-journey-private',
  'data-ai-journey-scope',
  'data-ai-journey-sensitive',
]);
const CLASSIFICATION_ATTRIBUTES = new Set([
  'aria-label',
  'autocomplete',
  'data-ai-journey-click-effect',
  'data-ai-journey-field-classification',
  'data-ai-journey-label',
  'id',
  'name',
  'placeholder',
  'role',
  'type',
]);

export class ScreenObserver {
  readonly #document: Document;
  readonly #extractor: ScreenContextExtractor;
  readonly #listeners = new Set<ScreenChangedListener>();
  #view: Window | undefined;
  #mutationObserver: MutationObserver | undefined;
  #lastSnapshot: string | undefined;
  #screenRev = 0;
  #debounceTimer: number | undefined;
  #maxWaitTimer: number | undefined;
  #started = false;
  #disposed = false;

  constructor(document: Document, extractor: ScreenContextExtractor) {
    this.#document = document;
    this.#extractor = extractor;
  }

  startObserving(): void {
    if (this.#disposed) {
      throw new Error('Cannot observe a destroyed AIJourney SDK instance.');
    }
    if (this.#started) {
      return;
    }

    const view = this.#document.defaultView;
    const root = this.#document.documentElement;
    if (!view || !root || !view.MutationObserver) {
      throw new Error('Screen observation requires browser DOM APIs.');
    }

    this.#view = view;
    this.#mutationObserver = new view.MutationObserver(this.#handleMutations);
    this.#mutationObserver.observe(root, {
      attributes: true,
      attributeFilter: OBSERVED_ATTRIBUTES,
      childList: true,
      characterData: true,
      subtree: true,
    });

    this.#started = true;
    view.addEventListener('scroll', this.#handleVisibilityChange, {
      passive: true,
    });
    view.addEventListener('resize', this.#handleVisibilityChange, {
      passive: true,
    });
    view.addEventListener('popstate', this.#handleNavigation);
    view.addEventListener('hashchange', this.#handleNavigation);
    this.#document.addEventListener(
      'scroll',
      this.#handleVisibilityChange,
      true,
    );

    this.refreshContext();
  }

  stopObserving(): void {
    if (!this.#started) {
      return;
    }

    this.#started = false;
    this.#mutationObserver?.disconnect();
    this.#mutationObserver = undefined;

    const view = this.#view;
    if (view) {
      view.removeEventListener('scroll', this.#handleVisibilityChange);
      view.removeEventListener('resize', this.#handleVisibilityChange);
      view.removeEventListener('popstate', this.#handleNavigation);
      view.removeEventListener('hashchange', this.#handleNavigation);
    }
    this.#document.removeEventListener(
      'scroll',
      this.#handleVisibilityChange,
      true,
    );
    this.#cancelTimers();
    this.#view = undefined;
  }

  refreshContext(): ScreenContext {
    if (this.#disposed) {
      throw new Error(
        'Cannot refresh context for a destroyed AIJourney SDK instance.',
      );
    }

    this.#cancelTimers();
    const context = this.#extractor.extract();
    const snapshot = JSON.stringify({
      version: context.version,
      page: context.page,
      elements: context.elements,
      truncated: context.truncated,
    });

    if (this.#lastSnapshot === undefined) {
      this.#lastSnapshot = snapshot;
    } else if (this.#lastSnapshot !== snapshot) {
      this.#lastSnapshot = snapshot;
      this.#screenRev += 1;
      const event: ScreenChangedEvent = {
        screenRev: this.#screenRev,
        context: { ...context, screenRev: this.#screenRev },
      };
      for (const listener of [...this.#listeners]) {
        listener(event);
      }
    }

    return { ...context, screenRev: this.#screenRev };
  }

  onScreenChanged(listener: ScreenChangedListener): () => void {
    if (this.#disposed) {
      throw new Error(
        'Cannot subscribe on a destroyed AIJourney SDK instance.',
      );
    }

    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  dispose(): void {
    if (this.#disposed) {
      return;
    }

    this.stopObserving();
    this.#disposed = true;
    this.#listeners.clear();
    this.#lastSnapshot = undefined;
    this.#extractor.clear();
  }

  readonly #handleVisibilityChange = (): void => {
    this.#scheduleRefresh();
  };

  readonly #handleNavigation = (): void => {
    if (this.#started) {
      this.refreshContext();
    }
  };

  readonly #handleMutations = (records: MutationRecord[]): void => {
    if (!this.#started || this.#disposed) {
      return;
    }

    let relevant = false;
    let privacyTransition = false;

    for (const record of records) {
      if (record.type === 'attributes') {
        const target = record.target as Element;
        const attribute = record.attributeName ?? '';
        const inPublicScope = this.#extractor.isWithinPublicScope(target);
        const boundaryChange =
          PRIVACY_ATTRIBUTES.has(attribute) &&
          (inPublicScope ||
            this.#extractor.isPrivacyBoundary(target) ||
            attribute === 'data-ai-journey-scope');
        const classificationChange =
          CLASSIFICATION_ATTRIBUTES.has(attribute) &&
          this.#extractor.isObservationRelevant(target);

        if (this.#extractor.isObservationRelevant(target) || boundaryChange) {
          relevant = true;
          privacyTransition ||= boundaryChange || classificationChange;
        }
        continue;
      }

      if (record.type === 'characterData') {
        relevant ||= this.#extractor.isObservationRelevant(record.target);
        continue;
      }

      const addedNodes = Array.from(record.addedNodes);
      const removedNodes = Array.from(record.removedNodes);
      const changedNodes = [...addedNodes, ...removedNodes];
      const targetRelevant = this.#extractor.isObservationRelevant(
        record.target,
      );
      const scopeOrMetadataChanged = changedNodes.some(
        (node) =>
          this.#extractor.containsApprovedScope(node) ||
          this.#extractor.containsPageMetadata(node),
      );
      const visibleContentChanged =
        changedNodes.some(
          (node) => !this.#extractor.isExcludedFromContext(node),
        ) && targetRelevant;

      if (scopeOrMetadataChanged || visibleContentChanged) {
        relevant = true;
      }

      privacyTransition ||=
        removedNodes.some((node) =>
          this.#extractor.containsApprovedScope(node),
        ) ||
        (targetRelevant &&
          changedNodes.some((node) =>
            this.#extractor.containsPrivacyBoundary(node),
          ));
    }

    if (!relevant) {
      return;
    }

    if (privacyTransition) {
      this.refreshContext();
    } else {
      this.#scheduleRefresh();
    }
  };

  #scheduleRefresh(): void {
    if (!this.#started || !this.#view || this.#disposed) {
      return;
    }

    if (this.#debounceTimer !== undefined) {
      this.#view.clearTimeout(this.#debounceTimer);
    }
    this.#debounceTimer = this.#view.setTimeout(() => {
      if (this.#started && !this.#disposed) {
        this.refreshContext();
      }
    }, DEBOUNCE_DELAY_MS);

    if (this.#maxWaitTimer === undefined) {
      this.#maxWaitTimer = this.#view.setTimeout(() => {
        if (this.#started && !this.#disposed) {
          this.refreshContext();
        }
      }, MAX_WAIT_MS);
    }
  }

  #cancelTimers(): void {
    if (!this.#view) {
      return;
    }

    if (this.#debounceTimer !== undefined) {
      this.#view.clearTimeout(this.#debounceTimer);
      this.#debounceTimer = undefined;
    }
    if (this.#maxWaitTimer !== undefined) {
      this.#view.clearTimeout(this.#maxWaitTimer);
      this.#maxWaitTimer = undefined;
    }
  }
}
