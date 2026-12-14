// Sending can hit a brief connection drop (server waking up, flaky wifi).
// Retry those quietly instead of showing "Failed to fetch".

const isNetworkError = (e: unknown) =>
  e instanceof TypeError || (e instanceof Error && /failed to fetch|networkerror|load failed|network request failed/i.test(e.message));

export async function sendWithRetry(send: () => Promise<{ recipients: number }>, tries = 4, waitMs = 2000): Promise<{ recipients: number | null }> {
  let retried = false;
  for (let attempt = 1; ; attempt++) {
    try {
      return await send();
    } catch (e) {
      // An earlier attempt got through but its reply was lost.
      if (retried && e instanceof Error && /already sent/i.test(e.message)) return { recipients: null };
      if (!isNetworkError(e)) throw e;
      if (attempt >= tries) throw new Error("Couldn't reach the server. Check your connection and press Send again.");
      retried = true;
      await new Promise((r) => setTimeout(r, waitMs * attempt));
    }
  }
}
