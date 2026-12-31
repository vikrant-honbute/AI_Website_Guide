export type CleanupTask = () => void;

export class CleanupManager {
  readonly #tasks: CleanupTask[] = [];
  #disposed = false;

  add(task: CleanupTask): void {
    if (this.#disposed) {
      task();
      return;
    }

    this.#tasks.push(task);
  }

  dispose(): void {
    if (this.#disposed) {
      return;
    }

    this.#disposed = true;
    const tasks = this.#tasks.splice(0).reverse();
    const errors: unknown[] = [];

    for (const task of tasks) {
      try {
        task();
      } catch (error) {
        errors.push(error);
      }
    }

    if (errors.length > 0) {
      throw new AggregateError(errors, 'One or more SDK cleanup tasks failed.');
    }
  }
}
