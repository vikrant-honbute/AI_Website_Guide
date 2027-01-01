import type { FieldClassification } from '../types/privacy';
import type {
  PermittedScreenAction,
  ResolvedScreenContextLimits,
  ScreenClickEffect,
  ScreenContext,
  ScreenContextElement,
  ScreenElementVisibility,
} from '../types/screenContext';
import {
  classifyFieldMetadata,
  isFormFieldElement,
  readHostFieldClassification,
  type FieldMetadata,
} from '../privacy/FieldClassifier';
import { ElementRegistry } from './ElementRegistry';

const CANDIDATE_SELECTOR = [
  'button',
  'a[href]',
  'input',
  'select',
  'textarea',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'form',
  'dialog',
  '[data-ai-journey-actions]',
  '[role="button"]',
  '[role="link"]',
  '[role="textbox"]',
  '[role="combobox"]',
  '[role="listbox"]',
  '[role="option"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="heading"]',
  '[role="form"]',
  '[role="dialog"]',
  '[aria-controls]',
].join(',');
const PUBLIC_SCOPE_SELECTOR = '[data-ai-journey-scope="public"]';
const PRIVATE_SELECTOR = [
  '[data-ai-journey-scope="private"]',
  '[data-ai-journey-private]',
  '[data-ai-journey-sensitive]',
  '[data-ai-journey-exclude]',
].join(',');
const PERMITTED_ACTIONS = new Set<PermittedScreenAction>([
  'activate',
  'focus',
  'select',
  'toggle',
  'fill',
]);
const CLICK_EFFECTS = new Set<ScreenClickEffect>([
  'read-only',
  'accordion',
  'navigation',
]);
interface ReadTextResult {
  text?: string;
  truncated: boolean;
}

interface VisibilityResult {
  visibility: ScreenElementVisibility;
  inViewport: boolean;
}

export class ScreenContextExtractor {
  readonly #document: Document;
  readonly #limits: ResolvedScreenContextLimits;
  readonly #registry: ElementRegistry;
  #truncated = false;

  constructor(document: Document, limits: ResolvedScreenContextLimits) {
    this.#document = document;
    this.#limits = limits;
    this.#registry = new ElementRegistry(
      document,
      (element) =>
        this.#isApproved(element) && !this.#isRestrictedField(element),
    );
  }

  extract(): ScreenContext {
    this.#truncated = false;
    const pageTitle = this.#readPageTitle();
    const approvedElements: Element[] = [];

    for (const element of this.#document.querySelectorAll(CANDIDATE_SELECTOR)) {
      if (!this.#isApproved(element) || this.#isRestrictedField(element)) {
        continue;
      }

      if (approvedElements.length >= this.#limits.maxElements) {
        this.#truncated = true;
        break;
      }

      approvedElements.push(element);
    }

    this.#registry.reconcile(approvedElements);
    const elements: ScreenContextElement[] = [];

    for (const element of approvedElements) {
      const id = this.#registry.getId(element);
      if (!id) {
        continue;
      }

      elements.push(this.#createElementContext(element, id));
    }

    return {
      version: 1,
      screenRev: 0,
      page: pageTitle === undefined ? {} : { title: pageTitle },
      elements,
      truncated: this.#truncated,
    };
  }

  resolveTarget(
    id: string,
  ): { element: Element; context: ScreenContextElement } | undefined {
    const element = this.#registry.resolve(id);
    if (!element) {
      return undefined;
    }

    if (
      !element.matches(CANDIDATE_SELECTOR) ||
      !this.#isApproved(element) ||
      this.#isRestrictedField(element)
    ) {
      this.#registry.unregister(id);
      return undefined;
    }

    return { element, context: this.#createElementContext(element, id) };
  }

  isObservationRelevant(node: Node): boolean {
    const element = this.#elementFromNode(node);
    if (!element) {
      return false;
    }

    return (
      this.#isPageMetadata(element) ||
      (this.#isApprovedMetadata(element) &&
        element.closest(PUBLIC_SCOPE_SELECTOR) !== null)
    );
  }

  isWithinPublicScope(element: Element): boolean {
    return element.closest(PUBLIC_SCOPE_SELECTOR) !== null;
  }

  isPrivacyBoundary(element: Element): boolean {
    return element.matches(PRIVATE_SELECTOR);
  }

  isExcludedFromContext(node: Node): boolean {
    const element = this.#elementFromNode(node);
    return element ? element.closest(PRIVATE_SELECTOR) !== null : false;
  }

  containsApprovedScope(node: Node): boolean {
    const element = this.#elementFromNode(node);
    if (!element) {
      return false;
    }

    if (
      element.matches(PUBLIC_SCOPE_SELECTOR) &&
      this.#isApprovedMetadata(element)
    ) {
      return true;
    }

    return Array.from(element.querySelectorAll(PUBLIC_SCOPE_SELECTOR)).some(
      (scope) => this.#isApprovedMetadata(scope),
    );
  }

  containsPrivacyBoundary(node: Node): boolean {
    const element = this.#elementFromNode(node);
    return (
      element !== undefined &&
      (this.isPrivacyBoundary(element) ||
        element.querySelector(PRIVATE_SELECTOR) !== null)
    );
  }

  containsPageMetadata(node: Node): boolean {
    const element = this.#elementFromNode(node);
    if (!element) {
      return false;
    }

    return (
      this.#isPageMetadata(element) ||
      Array.from(
        element.querySelectorAll('meta[name="ai-journey-page-title"]'),
      ).some((metadata) => this.#isPageMetadata(metadata))
    );
  }

  isPageMetadata(element: Element): boolean {
    return this.#isPageMetadata(element);
  }

  clear(): void {
    this.#registry.clear();
  }

  #elementFromNode(node: Node): Element | undefined {
    if (node.nodeType === 1) {
      return node as Element;
    }
    return node.parentElement ?? undefined;
  }

  #isPageMetadata(element: Element): boolean {
    return (
      element.localName === 'meta' &&
      element.getAttribute('name') === 'ai-journey-page-title' &&
      this.#isApprovedMetadata(element)
    );
  }

  #readPageTitle(): string | undefined {
    const metadata = this.#document.querySelector<HTMLMetaElement>(
      'meta[name="ai-journey-page-title"]',
    );
    if (!metadata || !this.#isApprovedMetadata(metadata)) {
      return undefined;
    }

    return this.#readAttribute(metadata, 'content');
  }

  #createElementContext(element: Element, id: string): ScreenContextElement {
    const visibility = this.#getVisibility(element);
    const context: ScreenContextElement = {
      id,
      role: this.#getRole(element),
      visibility: visibility.visibility,
      inViewport: visibility.inViewport,
      enabled: this.#isEnabled(element),
      required:
        element.hasAttribute('required') ||
        element.getAttribute('aria-required') === 'true',
      readOnly:
        element.hasAttribute('readonly') ||
        element.getAttribute('aria-readonly') === 'true',
      permittedActions: this.#getPermittedActions(element),
    };
    const expanded = element.getAttribute('aria-expanded');
    if (expanded !== null) {
      context.expanded = expanded === 'true';
    }

    const clickEffect = element.getAttribute('data-ai-journey-click-effect');
    if (
      clickEffect !== null &&
      CLICK_EFFECTS.has(clickEffect as ScreenClickEffect)
    ) {
      context.clickEffect = clickEffect as ScreenClickEffect;
    }

    const text: ReadTextResult = this.#shouldReadElementText(element)
      ? this.#readApprovedText(element)
      : { truncated: false };
    const label = this.#resolveLabel(element, text.text);
    if (label !== undefined) {
      context.label = label;
    }

    if (
      this.#isHeading(element) ||
      element.hasAttribute('data-ai-journey-text')
    ) {
      const approvedText = element.hasAttribute('data-ai-journey-text')
        ? this.#readAttribute(element, 'data-ai-journey-text')
        : text.text;
      if (approvedText !== undefined) {
        context.text = approvedText;
      }
    }

    const options = this.#getOptions(element);
    if (options.labels.length > 0) {
      context.options = options.labels;
    }
    if (options.disabledLabels.length > 0) {
      context.disabledOptions = options.disabledLabels;
    }

    const fieldClassification = this.#getFieldClassification(element);
    if (
      fieldClassification === 'PUBLIC' ||
      fieldClassification === 'CONSENT_REQUIRED'
    ) {
      context.fieldClassification = fieldClassification;
    }

    return context;
  }

  #resolveLabel(element: Element, fallbackText?: string): string | undefined {
    const hostLabel = this.#readAttribute(element, 'data-ai-journey-label');
    if (hostLabel !== undefined) {
      return hostLabel;
    }

    const labelledBy = element.getAttribute('aria-labelledby');
    if (labelledBy) {
      const labels = labelledBy
        .split(/\s+/)
        .map((id) => this.#document.getElementById(id))
        .filter(
          (label): label is HTMLElement =>
            label !== null &&
            this.#isApproved(label) &&
            !this.#isRestrictedField(label),
        )
        .map((label) => this.#readApprovedText(label).text)
        .filter((text): text is string => text !== undefined);
      const combinedLabel = this.#limitText(labels.join(' '));
      if (combinedLabel !== undefined) {
        return combinedLabel;
      }
    }

    const ariaLabel = this.#readAttribute(element, 'aria-label');
    if (ariaLabel !== undefined) {
      return ariaLabel;
    }

    const associatedLabels = this.#getAssociatedLabels(element)
      .filter(
        (label) =>
          this.#isApproved(label) && !this.#hasPrivateDescendant(label),
      )
      .map((label) => this.#readApprovedText(label).text)
      .filter((text): text is string => text !== undefined);
    const associatedLabel = this.#limitText(associatedLabels.join(' '));
    if (associatedLabel !== undefined) {
      return associatedLabel;
    }

    const placeholder = this.#readAttribute(element, 'placeholder');
    if (placeholder !== undefined) {
      return placeholder;
    }

    return fallbackText;
  }

  #getAssociatedLabels(element: Element): HTMLLabelElement[] {
    if (!('labels' in element)) {
      return [];
    }

    const labels = (
      element as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    ).labels;
    return labels ? Array.from(labels) : [];
  }

  #getOptions(element: Element): {
    labels: string[];
    disabledLabels: string[];
  } {
    const optionElements = this.#getOptionElements(element);
    const labels: string[] = [];
    const disabledLabels: string[] = [];

    for (const option of optionElements) {
      if (!this.#isApproved(option) || this.#isRestrictedField(option)) {
        continue;
      }

      if (labels.length >= this.#limits.maxOptionsPerElement) {
        this.#truncated = true;
        break;
      }

      const text = this.#readApprovedText(option).text;
      if (text !== undefined) {
        labels.push(text);
        if (
          option.getAttribute('aria-disabled') === 'true' ||
          option.matches(':disabled')
        ) {
          disabledLabels.push(text);
        }
      }
    }

    return { labels, disabledLabels };
  }

  #getOptionElements(element: Element): Element[] {
    if (element.localName === 'select') {
      return Array.from((element as HTMLSelectElement).options);
    }

    const controlledIds = element.getAttribute('aria-controls');
    if (!controlledIds) {
      if (element.getAttribute('role') === 'listbox') {
        return Array.from(element.querySelectorAll('[role="option"]'));
      }
      return [];
    }

    const options: Element[] = [];
    for (const id of controlledIds.split(/\s+/)) {
      const controlled = this.#document.getElementById(id);
      if (!controlled || !this.#isApproved(controlled)) {
        continue;
      }

      if (controlled.getAttribute('role') === 'option') {
        options.push(controlled);
      } else {
        options.push(
          ...Array.from(controlled.querySelectorAll('[role="option"]')),
        );
      }
    }

    return options;
  }

  #getVisibility(element: Element): VisibilityResult {
    if (!element.isConnected || element.hasAttribute('hidden')) {
      return { visibility: 'hidden', inViewport: false };
    }

    for (
      let ancestor: Element | null = element;
      ancestor;
      ancestor = ancestor.parentElement
    ) {
      if (ancestor.hasAttribute('hidden')) {
        return { visibility: 'hidden', inViewport: false };
      }

      const style = this.#document.defaultView?.getComputedStyle(ancestor);
      if (
        style?.display === 'none' ||
        style?.visibility === 'hidden' ||
        style?.visibility === 'collapse' ||
        (style?.opacity !== '' && Number(style?.opacity) === 0)
      ) {
        return { visibility: 'hidden', inViewport: false };
      }
    }

    if (
      typeof element.checkVisibility === 'function' &&
      !element.checkVisibility()
    ) {
      return { visibility: 'hidden', inViewport: false };
    }

    const rect = element.getBoundingClientRect();
    if (
      element.getClientRects().length === 0 ||
      rect.width <= 0 ||
      rect.height <= 0
    ) {
      return { visibility: 'hidden', inViewport: false };
    }

    const view = this.#document.defaultView;
    const viewportWidth =
      view?.innerWidth ?? this.#document.documentElement.clientWidth;
    const viewportHeight =
      view?.innerHeight ?? this.#document.documentElement.clientHeight;
    const left = Math.max(rect.left, 0);
    const top = Math.max(rect.top, 0);
    const right = Math.min(rect.right, viewportWidth);
    const bottom = Math.min(rect.bottom, viewportHeight);
    const inViewport = right > left && bottom > top;

    if (!inViewport) {
      return { visibility: 'offscreen', inViewport };
    }

    const hit = this.#document.elementFromPoint?.(
      left + (right - left) / 2,
      top + (bottom - top) / 2,
    );
    if (hit && hit !== element && !element.contains(hit)) {
      return { visibility: 'obstructed', inViewport };
    }

    return { visibility: 'visible', inViewport };
  }

  #isEnabled(element: Element): boolean {
    return (
      element.getAttribute('aria-disabled') !== 'true' &&
      !element.matches(':disabled')
    );
  }

  #getRole(element: Element): string {
    const explicitRole = element.getAttribute('role')?.trim();
    if (explicitRole) {
      return explicitRole;
    }

    switch (element.localName) {
      case 'a':
        return 'link';
      case 'button':
        return 'button';
      case 'form':
        return 'form';
      case 'dialog':
        return 'dialog';
      case 'select':
        return (element as HTMLSelectElement).multiple ? 'listbox' : 'combobox';
      case 'textarea':
        return 'textbox';
      case 'input':
        return this.#getInputRole(element as HTMLInputElement);
      default:
        return /^h[1-6]$/.test(element.localName) ? 'heading' : 'generic';
    }
  }

  #getInputRole(element: HTMLInputElement): string {
    switch (element.type.toLowerCase()) {
      case 'checkbox':
        return 'checkbox';
      case 'radio':
        return 'radio';
      case 'button':
      case 'submit':
      case 'reset':
        return 'button';
      case 'range':
        return 'slider';
      default:
        return 'textbox';
    }
  }

  #getPermittedActions(element: Element): PermittedScreenAction[] {
    const declaredActions = element.getAttribute('data-ai-journey-actions');
    if (!declaredActions) {
      return [];
    }

    return declaredActions
      .split(/\s+/)
      .filter((action): action is PermittedScreenAction =>
        PERMITTED_ACTIONS.has(action as PermittedScreenAction),
      );
  }

  #isRestrictedField(element: Element): boolean {
    return this.#getFieldClassification(element) === 'RESTRICTED';
  }

  #getFieldClassification(element: Element): FieldClassification | undefined {
    if (!isFormFieldElement(element)) {
      return undefined;
    }
    if (element.hasAttribute('data-ai-journey-sensitive')) {
      return 'RESTRICTED';
    }

    return classifyFieldMetadata(
      this.#toFieldMetadata(element),
      readHostFieldClassification(element),
    );
  }

  #toFieldMetadata(element: Element): FieldMetadata {
    const type =
      element.localName === 'input'
        ? (element as HTMLInputElement).type.toLowerCase()
        : '';
    const labels = this.#getAssociatedLabels(element)
      .filter((label) => this.#isApproved(label))
      .map((label) => this.#readApprovedText(label, false).text ?? '');
    const name = element.getAttribute('name');
    const id = element.getAttribute('id');
    const autocomplete = element.getAttribute('autocomplete');
    const ariaLabel = element.getAttribute('aria-label');
    const hostLabel = element.getAttribute('data-ai-journey-label');
    const placeholder = element.getAttribute('placeholder');
    return {
      type,
      role: this.#getRole(element),
      labels,
      ...(name === null ? {} : { name }),
      ...(id === null ? {} : { id }),
      ...(autocomplete === null ? {} : { autocomplete }),
      ...(ariaLabel === null ? {} : { ariaLabel }),
      ...(hostLabel === null ? {} : { hostLabel }),
      ...(placeholder === null ? {} : { placeholder }),
    };
  }

  #isHeading(element: Element): boolean {
    return (
      /^h[1-6]$/.test(element.localName) ||
      element.getAttribute('role') === 'heading'
    );
  }

  #shouldReadElementText(element: Element): boolean {
    if (
      ['input', 'select', 'textarea', 'form', 'dialog'].includes(
        element.localName,
      )
    ) {
      return false;
    }

    const role = element.getAttribute('role')?.trim().toLowerCase();
    return (
      role !== 'listbox' &&
      role !== 'combobox' &&
      role !== 'textbox' &&
      role !== 'checkbox' &&
      role !== 'radio' &&
      role !== 'slider' &&
      role !== 'switch' &&
      role !== 'spinbutton'
    );
  }

  #isApproved(element: Element): boolean {
    return (
      this.#isApprovedMetadata(element) &&
      element.closest(PUBLIC_SCOPE_SELECTOR) !== null
    );
  }

  #isApprovedMetadata(element: Element): boolean {
    return element.closest(PRIVATE_SELECTOR) === null;
  }

  #hasPrivateDescendant(element: Element): boolean {
    return element.querySelector(PRIVATE_SELECTOR) !== null;
  }

  #readAttribute(element: Element, name: string): string | undefined {
    const value = element.getAttribute(name);
    if (value === null) {
      return undefined;
    }

    return this.#limitText(value);
  }

  #readApprovedText(element: Element, trackTruncation = true): ReadTextResult {
    const treeWalker = this.#document.createTreeWalker(element, 4);
    let collected = '';
    let wasTruncated = false;
    let node = treeWalker.nextNode();

    while (node) {
      const parent = node.parentElement;
      if (parent && !this.#shouldSkipText(parent, element)) {
        const remaining = this.#limits.maxTextLength + 1 - collected.length;
        const value = node.nodeValue ?? '';
        if (value.length > remaining) {
          wasTruncated = true;
        }
        collected += value.slice(0, Math.max(remaining, 0));
        if (wasTruncated || collected.length > this.#limits.maxTextLength) {
          wasTruncated = true;
          break;
        }
      }
      node = treeWalker.nextNode();
    }

    const text = collected.replace(/\s+/g, ' ').trim();
    if (text.length > this.#limits.maxTextLength) {
      wasTruncated = true;
    }
    if (wasTruncated && trackTruncation) {
      this.#truncated = true;
    }

    const limited = text.slice(0, this.#limits.maxTextLength).trim();
    return {
      ...(limited.length > 0 ? { text: limited } : {}),
      truncated: wasTruncated,
    };
  }

  #shouldSkipText(parent: Element, root: Element): boolean {
    if (
      parent.closest(PRIVATE_SELECTOR) !== null ||
      parent.closest('[aria-hidden="true"],[hidden]') !== null ||
      parent.closest('script,style,noscript,template,svg') !== null
    ) {
      return true;
    }

    if (parent !== root && isFormFieldElement(parent)) {
      return true;
    }

    return false;
  }

  #limitText(value: string): string | undefined {
    const sanitized = Array.from(value, (character) => {
      const code = character.charCodeAt(0);
      return code < 32 || code === 127 ? ' ' : character;
    }).join('');
    const normalized = sanitized.replace(/\s+/g, ' ').trim();
    if (normalized.length === 0) {
      return undefined;
    }

    if (normalized.length > this.#limits.maxTextLength) {
      this.#truncated = true;
      return normalized.slice(0, this.#limits.maxTextLength).trim();
    }

    return normalized;
  }
}
