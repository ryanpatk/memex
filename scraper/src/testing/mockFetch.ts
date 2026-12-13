/** Tests only: a `fetch` that answers from a table by host, and remembers what it was asked. */
export type Answer = Response | Error | 'hang' | (() => Response | Promise<Response>);

export interface MockFetch {
  fetch: typeof fetch;
  calls: { url: string; init?: RequestInit }[];
  hosts: () => string[];
}

export function mockFetch(table: Record<string, Answer | undefined>): MockFetch {
  const calls: MockFetch['calls'] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    const answer = table[new URL(url).hostname];
    if (answer === undefined) return new Response('not found', { status: 404 });
    if (answer instanceof Error) throw answer;
    if (answer === 'hang') {
      return new Promise<Response>((_, reject) => {
        const signal = init?.signal;
        signal?.addEventListener('abort', () => reject(signal.reason ?? new Error('aborted')));
      });
    }
    return typeof answer === 'function' ? answer() : answer.clone();
  }) as typeof fetch;
  return { fetch: fetcher, calls, hosts: () => calls.map((call) => new URL(call.url).hostname) };
}

export const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export const htmlResponse = (html: string, status = 200): Response =>
  new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
