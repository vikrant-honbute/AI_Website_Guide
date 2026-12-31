export type ElementAuthorization = (element: Element) => boolean;

export class ElementRegistry {
  readonly #document: Document;
  readonly #isAuthorized: ElementAuthorization;
  readonly #elementIds = new WeakMap<Element, string>();
  readonly #elementsById = new Map<string, Element>();
  #nextId = 1;

  constructor(document: Document, isAuthorized: ElementAuthorization) {
    this.#document = document;
    this.#isAuthorized = isAuthorized;
  }

  register(element: Element): string | undefined {
    if (!this.#isValid(element)) {
      const existingId = this.#elementIds.get(element);
      if (existingId) {
        this.unregister(existingId);
      }
      return undefined;
    }

    const existingId = this.#elementIds.get(element);
    if (existingId && this.#elementsById.get(existingId) === element) {
      return existingId;
    }

    const id = `e${this.#nextId}`;
    this.#nextId += 1;
    this.#elementIds.set(element, id);
    this.#elementsById.set(id, element);
    return id;
  }

  getId(element: Element): string | undefined {
    const id = this.#elementIds.get(element);
    if (!id) {
      return undefined;
    }

    if (this.#elementsById.get(id) !== element || !this.#isValid(element)) {
      this.unregister(id);
      return undefined;
    }

    return id;
  }

  resolve(id: string): Element | undefined {
    const element = this.#elementsById.get(id);
    if (!element) {
      return undefined;
    }

    if (!this.#isValid(element)) {
      this.unregister(id);
      return undefined;
    }

    return element;
  }

  unregister(id: string): void {
    const element = this.#elementsById.get(id);
    if (!element) {
      return;
    }

    this.#elementsById.delete(id);
    if (this.#elementIds.get(element) === id) {
      this.#elementIds.delete(element);
    }
  }

  reconcile(elements: Iterable<Element>): void {
    const currentElements = new Set<Element>();

    for (const element of elements) {
      if (this.register(element)) {
        currentElements.add(element);
      }
    }

    for (const [id, element] of this.#elementsById) {
      if (!currentElements.has(element) || !this.#isValid(element)) {
        this.unregister(id);
      }
    }
  }

  clear(): void {
    for (const [id, element] of this.#elementsById) {
      if (this.#elementIds.get(element) === id) {
        this.#elementIds.delete(element);
      }
    }
    this.#elementsById.clear();
  }

  #isValid(element: Element): boolean {
    return (
      element.ownerDocument === this.#document &&
      element.isConnected &&
      this.#isAuthorized(element)
    );
  }
}
