/**
 * Tests only. Workers have `HTMLRewriter` built in; Node does not. This puts
 * the same parser (lol-html, as `html-rewriter-wasm`) behind the same small
 * surface the scraper uses: `.on()`, `.transform(response)`.
 */
import { HTMLRewriter as WasmRewriter } from 'html-rewriter-wasm';

type Handlers = Record<string, unknown>;

class NodeHTMLRewriter {
  private readonly rules: [string, Handlers][] = [];

  on(selector: string, handlers: Handlers): this {
    this.rules.push([selector, handlers]);
    return this;
  }

  transform(response: Response): Response {
    const rules = this.rules;
    const source = response.body?.getReader();
    let out: Uint8Array[] = [];
    let rewriter: WasmRewriter | null = new WasmRewriter((chunk: Uint8Array) => {
      if (chunk.length) out.push(chunk.slice());
    });
    for (const [selector, handlers] of rules) rewriter.on(selector, handlers as never);
    const free = () => {
      rewriter?.free();
      rewriter = null;
    };
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          for (;;) {
            const next = source ? await source.read() : { done: true as const, value: undefined };
            if (next.done) {
              await rewriter?.end();
              for (const chunk of out) controller.enqueue(chunk);
              out = [];
              free();
              controller.close();
              return;
            }
            await rewriter?.write(next.value);
            if (out.length) {
              for (const chunk of out) controller.enqueue(chunk);
              out = [];
              return;
            }
          }
        } catch (error) {
          free();
          await source?.cancel().catch(() => undefined);
          controller.error(error);
        }
      },
      async cancel() {
        free();
        await source?.cancel().catch(() => undefined);
      },
    });
    const transformed = new Response(body, { status: response.status, headers: response.headers });
    Object.defineProperty(transformed, 'url', { value: response.url });
    return transformed;
  }
}

export function installHTMLRewriter(): void {
  (globalThis as { HTMLRewriter?: unknown }).HTMLRewriter ??= NodeHTMLRewriter;
}
