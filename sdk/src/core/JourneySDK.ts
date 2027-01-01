import { CleanupManager } from './CleanupManager';
import { ActionExecutor } from '../actions/ActionExecutor';
import { ScreenContextExtractor } from '../context/ScreenContextExtractor';
import { ScreenObserver } from '../context/ScreenObserver';
import { FormFillEngine } from '../privacy/FormFillEngine';
import { FormManager } from '../forms/FormManager';
import { HighlightingEngine } from '../ui/HighlightingEngine';
import { AssistantWidget } from '../ui/AssistantWidget';
import type { ActionRequest, ActionResult } from '../types/actions';
import type { ResolvedAIJourneyConfig } from '../types/config';
import type {
  FormExecutionResult,
  FormProposalConfirmRequest,
  FormProposalRequest,
  FormProposalResult,
  FormUndoRequest,
  FormUndoResult,
} from '../types/forms';
import type { HighlightOptions, HighlightResult } from '../types/highlight';
import type { LifecycleState } from '../types/lifecycle';
import type {
  FieldFillConfirmRequest,
  FieldFillPreviewRequest,
  FieldFillPreviewResult,
  FieldFillResult,
} from '../types/privacy';
import type {
  ScreenChangedListener,
  ScreenContext,
} from '../types/screenContext';
import type { AssistantInteractionState } from '../types/widget';
import { createLogger } from '../utils/logger';

type OnDestroy = (instance: JourneySDK) => void;
export type MicrophoneMuteListener = (muted: boolean) => void;

export class JourneySDK {
  readonly #config: ResolvedAIJourneyConfig;
  readonly #cleanups = new CleanupManager();
  readonly #onDestroy: OnDestroy;
  readonly #log: ReturnType<typeof createLogger>;
  readonly #microphoneMuteListeners = new Set<MicrophoneMuteListener>();
  #screenObserver: ScreenObserver | undefined;
  #highlighter: HighlightingEngine | undefined;
  #actionExecutor: ActionExecutor | undefined;
  #formFillEngine: FormFillEngine | undefined;
  #formManager: FormManager | undefined;
  readonly #lifecycleStateListeners = new Set<
    (state: LifecycleState) => void
  >();
  #widget: AssistantWidget | undefined;
  #state: LifecycleState = 'ready';
  #interactionState: AssistantInteractionState = 'idle';
  #microphoneMuted = false;
  readonly #interactionStateListeners = new Set<
    (state: AssistantInteractionState) => void
  >();

  constructor(config: ResolvedAIJourneyConfig, onDestroy: OnDestroy) {
    this.#config = config;
    this.#onDestroy = onDestroy;
    this.#log = createLogger(config.debug);

    if (typeof document !== 'undefined') {
      const extractor = new ScreenContextExtractor(
        document,
        config.screenContext,
      );
      const screenObserver = new ScreenObserver(document, extractor);
      this.#screenObserver = screenObserver;
      this.#cleanups.add(() => screenObserver.dispose());
      const highlighter = new HighlightingEngine(document, extractor, () =>
        screenObserver.refreshContext(),
      );
      this.#highlighter = highlighter;
      this.#cleanups.add(() => highlighter.dispose());
      const actionExecutor = new ActionExecutor(
        document,
        extractor,
        highlighter,
        () => screenObserver.refreshContext(),
      );
      this.#actionExecutor = actionExecutor;
      this.#cleanups.add(() => actionExecutor.dispose());
      const formFillEngine = new FormFillEngine(extractor, () =>
        screenObserver.refreshContext(),
      );
      this.#formFillEngine = formFillEngine;
      this.#cleanups.add(() => formFillEngine.dispose());
      const widget = new AssistantWidget(document, config.widget, {
        onOpen: () => this.open(),
        onClose: () => this.close(),
        onMicrophoneMuteChange: (muted) => this.#setMicrophoneMuted(muted),
      });

      this.#widget = widget;
      this.#cleanups.add(() => widget.destroy());
      const formManager = new FormManager(
        document,
        extractor,
        actionExecutor,
        () => screenObserver.refreshContext(),
        widget.getFormProposalMount(),
      );
      this.#formManager = formManager;
      this.#cleanups.add(() => formManager.dispose());
    }

    this.#log('SDK initialized');
  }

  getState(): LifecycleState {
    return this.#state;
  }

  getConfig(): ResolvedAIJourneyConfig {
    return this.#config;
  }

  getScreenContext(): ScreenContext {
    this.#assertNotDestroyed('extract screen context from');
    if (!this.#screenObserver) {
      throw new Error('Screen context extraction requires a browser document.');
    }

    return this.#screenObserver.refreshContext();
  }

  startObserving(): void {
    this.#assertNotDestroyed('start observing on');
    this.#requireScreenObserver().startObserving();
  }

  stopObserving(): void {
    if (this.#state === 'destroyed') {
      return;
    }

    this.#screenObserver?.stopObserving();
  }

  refreshContext(): ScreenContext {
    this.#assertNotDestroyed('refresh screen context on');
    return this.#requireScreenObserver().refreshContext();
  }

  on(event: 'screen:changed', listener: ScreenChangedListener): () => void {
    this.#assertNotDestroyed('subscribe to screen changes on');
    if (event !== 'screen:changed') {
      throw new Error(`Unsupported AIJourney event "${event}".`);
    }

    return this.#requireScreenObserver().onScreenChanged(listener);
  }

  highlight(elementId: string, options?: HighlightOptions): HighlightResult {
    this.#assertNotDestroyed('highlight an element on');
    return (
      this.#highlighter?.highlight(elementId, options) ?? {
        success: false,
        reason: 'unavailable',
      }
    );
  }

  clearHighlight(): void {
    this.#highlighter?.clearHighlight();
  }

  executeAction(request: ActionRequest): Promise<ActionResult> {
    this.#assertNotDestroyed('execute an action on');
    if (!this.#actionExecutor) {
      return Promise.resolve({
        actionId: '',
        operation: 'unknown',
        targetId: undefined,
        status: 'rejected',
        code: 'UNAVAILABLE',
      });
    }

    return this.#actionExecutor.execute(request);
  }

  previewFieldFill(request: FieldFillPreviewRequest): FieldFillPreviewResult {
    this.#assertNotDestroyed('preview a field fill on');
    return (
      this.#formFillEngine?.preview(request) ?? {
        previewId: '',
        targetId: undefined,
        classification: undefined,
        requiresConsent: false,
        status: 'rejected',
        code: 'UNAVAILABLE',
      }
    );
  }

  confirmFieldFill(request: FieldFillConfirmRequest): FieldFillResult {
    this.#assertNotDestroyed('confirm a field fill on');
    return (
      this.#formFillEngine?.confirm(request) ?? {
        previewId: request.previewId,
        targetId: undefined,
        classification: undefined,
        status: 'rejected',
        code: 'UNAVAILABLE',
      }
    );
  }

  proposeFormChanges(request: FormProposalRequest): FormProposalResult {
    this.#assertNotDestroyed('propose form changes on');
    return (
      this.#formManager?.propose(request) ?? {
        proposalId: request.proposalId,
        status: 'rejected',
        code: 'UNAVAILABLE',
        fields: [],
      }
    );
  }

  confirmFormProposal(
    request: FormProposalConfirmRequest,
  ): Promise<FormExecutionResult> {
    this.#assertNotDestroyed('confirm a form proposal on');
    return (
      this.#formManager?.confirmProposal(request) ??
      Promise.resolve({
        proposalId: request.proposalId,
        status: 'failed',
        code: 'UNAVAILABLE',
        fields: [],
        undoAvailable: false,
      })
    );
  }

  cancelFormProposal(proposalId?: string): void {
    this.#formManager?.cancelProposal(proposalId);
  }

  undoFormProposal(request: FormUndoRequest): Promise<FormUndoResult> {
    this.#assertNotDestroyed('undo form changes on');
    return (
      this.#formManager?.undoProposal(request) ??
      Promise.resolve({
        proposalId: request.proposalId,
        status: 'failed',
        code: 'UNAVAILABLE',
        fields: [],
      })
    );
  }

  open(): void {
    this.#assertNotDestroyed('open');

    if (this.#state === 'open') {
      return;
    }

    this.#widget?.open();
    this.#state = 'open';
    this.#log('Assistant opened');
    this.#notifyLifecycleStateChange();
  }

  close(): void {
    if (this.#state === 'closed' || this.#state === 'destroyed') {
      return;
    }

    this.stop();
    this.#widget?.close();
    this.#state = 'closed';
    this.#log('Assistant closed');
    this.#notifyLifecycleStateChange();
  }

  stop(): void {
    if (this.#state === 'destroyed') {
      return;
    }

    this.#formManager?.cancelActive();
    this.#actionExecutor?.cancelPending();
    this.#formFillEngine?.cancelPending();
    this.clearHighlight();
    this.setInteractionState('idle');
  }

  setInteractionState(state: AssistantInteractionState): void {
    this.#assertNotDestroyed('update interaction state on');

    if (this.#interactionState === state) {
      return;
    }

    this.#widget?.setInteractionState(state);
    this.#interactionState = state;
    for (const listener of [...this.#interactionStateListeners]) {
      listener(state);
    }
  }

  onInteractionStateChange(
    listener: (state: AssistantInteractionState) => void,
  ): () => void {
    this.#assertNotDestroyed('subscribe to interaction changes on');
    this.#interactionStateListeners.add(listener);

    const unsubscribe = (): void => {
      this.#interactionStateListeners.delete(listener);
    };
    this.#cleanups.add(unsubscribe);
    return unsubscribe;
  }

  onLifecycleStateChange(
    listener: (state: LifecycleState) => void,
  ): () => void {
    this.#assertNotDestroyed('subscribe to lifecycle changes on');
    this.#lifecycleStateListeners.add(listener);

    const unsubscribe = (): void => {
      this.#lifecycleStateListeners.delete(listener);
    };
    this.#cleanups.add(unsubscribe);
    return unsubscribe;
  }

  setMicrophoneMuted(muted: boolean): void {
    this.#assertNotDestroyed('change the microphone state on');
    this.#widget?.setMicrophoneMuted(muted);
    this.#setMicrophoneMuted(muted);
  }

  isMicrophoneMuted(): boolean {
    return this.#microphoneMuted;
  }

  setWaveformAmplitudes(amplitudes: readonly number[]): void {
    this.#assertNotDestroyed('update the waveform on');
    this.#widget?.setWaveformAmplitudes(amplitudes);
  }

  onMicrophoneMuteChange(listener: MicrophoneMuteListener): () => void {
    this.#assertNotDestroyed('subscribe to microphone changes on');
    this.#microphoneMuteListeners.add(listener);

    const unsubscribe = (): void => {
      this.#microphoneMuteListeners.delete(listener);
    };
    this.#cleanups.add(unsubscribe);
    return unsubscribe;
  }

  destroy(): void {
    if (this.#state === 'destroyed') {
      return;
    }

    this.#state = 'destroyed';

    try {
      this.#cleanups.dispose();
    } finally {
      this.#onDestroy(this);
      this.#log('SDK destroyed');
    }
  }

  #assertNotDestroyed(operation: string): void {
    if (this.#state === 'destroyed') {
      throw new Error(
        `Cannot ${operation} a destroyed AIJourney SDK instance. Initialize a new instance instead.`,
      );
    }
  }

  #requireScreenObserver(): ScreenObserver {
    if (!this.#screenObserver) {
      throw new Error('Screen observation requires a browser document.');
    }

    return this.#screenObserver;
  }

  #setMicrophoneMuted(muted: boolean): void {
    if (this.#microphoneMuted === muted) {
      return;
    }

    this.#microphoneMuted = muted;
    for (const listener of [...this.#microphoneMuteListeners]) {
      listener(muted);
    }
  }

  #notifyLifecycleStateChange(): void {
    for (const listener of [...this.#lifecycleStateListeners]) {
      listener(this.#state);
    }
  }
}
