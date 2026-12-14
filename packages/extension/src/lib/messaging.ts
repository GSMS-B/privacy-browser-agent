import { browser } from 'wxt/browser';

const DEFAULT_TIMEOUT_MS = 5000;

export interface SchemaParser<T> {
  parse: (input: unknown) => T;
}

/**
 * Sends a typed runtime message with an explicit timeout and validates the
 * response using a schema or parser from @privacy-agent/core.
 */
export async function sendTypedRequest<TRequest, TResponse>(
  request: TRequest,
  parser: SchemaParser<TResponse>,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<TResponse> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Extension message timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  try {
    const raw = await Promise.race([browser.runtime.sendMessage(request), timeoutPromise]);
    return parser.parse(raw);
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
    }
  }
}
