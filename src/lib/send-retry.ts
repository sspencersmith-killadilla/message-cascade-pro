// Actions that need the server can hit a brief connection drop (server waking
// up, flaky wifi). Retry those quietly instead of showing "Failed to fetch".

const isNetworkError = (e: unknown) =>
  e instanceof TypeError || (e instanceof Error && /failed to fetch|networkerror|load failed|network request failed/i.test(e.message));

/** Runs a server action, retrying only when the connection itself failed. */
export async function withNetworkRetry<T>(run: () => Promise<T>, tries = 4, waitMs = 2000, onRetry?: () => void): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (e) {
      if (!isNetworkError(e)) throw e;
      if (attempt >= tries) throw new Error("Couldn't reach the server. Check your connection and try again.");
      onRetry?.();
      await new Promise((r) => setTimeout(r, waitMs * attempt));
    }
  }
}

export async function sendWithRetry(send: () => Promise<{ recipients: number }>): Promise<{ recipients: number | null }> {
  let retried = false;
  try {
    return await withNetworkRetry(send, 4, 2000, () => { retried = true; });
  } catch (e) {
    // An earlier attempt got through but its reply was lost.
    if (retried && e instanceof Error && /already sent/i.test(e.message)) return { recipients: null };
    throw e;
  }
}
