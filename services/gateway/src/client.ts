export interface FetchJsonOptions {
  timeoutMs: number;
  retries: number;
  retryDelayMs?: number | undefined;
  fetchImpl?: typeof fetch | undefined;
  delayImpl?: ((ms: number) => Promise<void>) | undefined;
}

export class RequestTimeoutError extends Error {
  constructor(url: string) {
    super(`request to ${url} timed out`);
    this.name = 'RequestTimeoutError';
  }
}

export class HttpError extends Error {
  constructor(
    url: string,
    readonly status: number,
  ) {
    super(`request to ${url} failed with status ${status}`);
    this.name = 'HttpError';
  }
}

export function isRejectedRequest(error: unknown): boolean {
  return (
    error instanceof HttpError &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 408 &&
    error.status !== 429
  );
}

const defaultDelay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function postJson<T>(
  url: string,
  body: unknown,
  options: FetchJsonOptions,
): Promise<T> {
  const { timeoutMs, retries, retryDelayMs = 100 } = options;
  const fetchImpl = options.fetchImpl ?? fetch;
  const delayImpl = options.delayImpl ?? defaultDelay;

  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!res.ok) {
        throw new HttpError(url, res.status);
      }
      return (await res.json()) as T;
    } catch (error) {
      lastError = (error as { name?: string })?.name === 'AbortError' ? new RequestTimeoutError(url) : error;

      if (isRejectedRequest(lastError)) break;
      if (attempt < retries) {
        await delayImpl(retryDelayMs);
      }
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError;
}
