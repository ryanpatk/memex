/**
 * Measurement only (scripts/measure-extract.mjs): never deployed. A Worker
 * that takes a page's HTML in the request body and runs the scraper's real
 * page read over it `n` times, so the workerd process's CPU can be read from
 * outside and divided.
 *
 *   POST /?cap=<chars>&scan=<bytes>&n=<times>&mode=read|noop
 */
import { pageExcerpt, readPage, TEXT_CAP, TEXT_SCAN_BYTES } from '../src/page';

const CHUNK = 16 * 1024;

/** The bytes as a stream of network-sized chunks, as a fetched page arrives. */
const asPage = (bytes: Uint8Array): Response => {
  let at = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (at >= bytes.length) {
        controller.close();
        return;
      }
      controller.enqueue(bytes.subarray(at, at + CHUNK));
      at += CHUNK;
    },
  });
  return new Response(body, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
};

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const options = {
      textCap: Number(url.searchParams.get('cap') ?? TEXT_CAP),
      textScanBytes: Number(url.searchParams.get('scan') ?? TEXT_SCAN_BYTES),
    };
    const times = Math.max(1, Number(url.searchParams.get('n') ?? '1'));
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (url.searchParams.get('mode') === 'noop') return Response.json({ bytes: bytes.length });
    let last = await readPage(asPage(bytes), options);
    for (let i = 1; i < times; i += 1) last = await readPage(asPage(bytes), options);
    const excerpt = pageExcerpt(last.text);
    return Response.json({
      bytes: bytes.length,
      bytesRead: last.bytesRead,
      chars: last.text.length,
      capTripped: last.capTripped,
      textBytes: last.textBytes,
      textFrom: last.textFrom,
      excerpt,
      hasDescription: Boolean(last.jsonLdDescription || last.meta.get('og:description') || last.meta.get('twitter:description') || last.meta.get('description')),
    });
  },
};
