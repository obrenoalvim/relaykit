export type CircuitState = 'closed' | 'open' | 'half-open';

export interface CircuitBreakerOptions {
  failureThreshold: number;
  resetTimeoutMs: number;
  now?: (() => number) | undefined;
  isFailure?: ((error: unknown) => boolean) | undefined;
}

export class CircuitOpenError extends Error {
  constructor(serviceName: string) {
    super(`circuit open for ${serviceName}`);
    this.name = 'CircuitOpenError';
  }
}

export class CircuitBreaker {
  private state: CircuitState = 'closed';
  private failures = 0;
  private nextAttemptAt = 0;
  private openings = 0;
  private probing = false;
  private readonly failureThreshold: number;
  private readonly resetTimeoutMs: number;
  private readonly now: () => number;
  private readonly isFailure: (error: unknown) => boolean;

  constructor(
    private readonly name: string,
    options: CircuitBreakerOptions,
  ) {
    this.failureThreshold = options.failureThreshold;
    this.resetTimeoutMs = options.resetTimeoutMs;
    this.now = options.now ?? Date.now;
    this.isFailure = options.isFailure ?? (() => true);
  }

  getState(): CircuitState {
    if (this.state === 'open' && this.now() >= this.nextAttemptAt) {
      return 'half-open';
    }
    return this.state;
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    const currentState = this.getState();
    const isProbe = currentState === 'half-open';
    if (currentState === 'open' || (isProbe && this.probing)) {
      throw new CircuitOpenError(this.name);
    }
    if (isProbe) {
      this.probing = true;
    }
    const openings = this.openings;

    try {
      const result = await fn();
      if (openings === this.openings) this.onSuccess();
      return result;
    } catch (error) {
      if (openings === this.openings) {
        if (this.isFailure(error)) this.onFailure(isProbe);
        else this.onSuccess();
      }
      throw error;
    } finally {
      if (isProbe) this.probing = false;
    }
  }

  private onSuccess(): void {
    this.failures = 0;
    this.state = 'closed';
  }

  private onFailure(isProbe: boolean): void {
    this.failures += 1;
    if (isProbe || this.failures >= this.failureThreshold) {
      this.state = 'open';
      this.openings += 1;
      this.nextAttemptAt = this.now() + this.resetTimeoutMs;
    }
  }
}
