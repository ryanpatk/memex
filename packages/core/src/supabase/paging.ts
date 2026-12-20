// Reading every row past PostgREST's row cap (Supabase's API returns at most
// `max_rows` rows per request, 1,000 by default). Without paging a list
// silently stops at the cap: the app would show 1,000 links when there are
// 1,400, and every count built from the list would be wrong with it.
//
// At 20,000+ rows one page after another is ~24 round trips in a row, so
// once the first page has said how many rows there are, the rest are asked
// for together (a few at a time) and put back in page order.

/** Rows asked for per request; the server may return fewer (its own cap). */
export const PAGE_SIZE = 1000

/** Pages in flight at once after the first, unless a caller says otherwise. */
export const PAGE_CONCURRENCY = 5

interface PageResult<T> {
  data: T[] | null
  error: unknown
  count?: number | null
}

/** How far a read has got: rows in so far, and the total once the first page has said. */
export interface PageProgress {
  loaded: number
  total: number | null
}

export interface SelectAllPagesOptions {
  /** Pages in flight at once after the first (default PAGE_CONCURRENCY; 1 reads one after another). */
  concurrency?: number
  /** Called after the first page and again as each later page arrives (in any order). */
  onProgress?: (progress: PageProgress) => void
}

/**
 * Every row of a query. `page(from, to)` builds the query for rows
 * `from`…`to` (inclusive, `.range(from, to)`), with an order that ends in a
 * unique column so pages never overlap. The first page asks for the exact
 * count. With a count, the remaining pages are read in parallel, at most
 * `concurrency` at a time, and joined in page order. Without one (an old
 * server), pages are read one after another until a short or empty page.
 *
 * Pages step by the number of rows the first page actually returned, so it
 * works whatever the server's cap is (a cap of 300 reads 300 a page). An
 * error from any page rejects the whole read and no new pages are started.
 */
export async function selectAllPages<T>(
  page: (from: number, to: number, withCount: boolean) => PromiseLike<PageResult<T>>,
  options: SelectAllPagesOptions = {},
): Promise<T[]> {
  const concurrency = Math.max(1, Math.floor(options.concurrency ?? PAGE_CONCURRENCY))
  const report = options.onProgress

  const first = await page(0, PAGE_SIZE - 1, true)
  if (first.error) throw first.error
  const firstRows = first.data ?? []
  const total = typeof first.count === 'number' ? first.count : null
  report?.({ loaded: firstRows.length, total })
  if (firstRows.length === 0) return []
  if (total !== null && firstRows.length >= total) return firstRows

  // No count: the old way, one page after another until a short one
  if (total === null) {
    if (firstRows.length < PAGE_SIZE) return firstRows
    const rows = [...firstRows]
    for (;;) {
      const from = rows.length
      const { data, error } = await page(from, from + PAGE_SIZE - 1, false)
      if (error) throw error
      const got = data ?? []
      for (const row of got) rows.push(row)
      report?.({ loaded: rows.length, total: null })
      if (got.length < PAGE_SIZE) break
    }
    return rows
  }

  // With a count: the server's page is what the first request returned
  const step = firstRows.length
  const pageCount = Math.ceil(total / step)
  const pages: T[][] = new Array(pageCount)
  pages[0] = firstRows
  let loaded = firstRows.length
  let next = 1
  let failed = false

  const worker = async () => {
    while (!failed && next < pageCount) {
      const index = next
      next += 1
      const from = index * step
      const { data, error } = await page(from, from + step - 1, false)
      if (error) {
        failed = true
        throw error
      }
      pages[index] = data ?? []
      loaded += pages[index].length
      report?.({ loaded, total })
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, pageCount - 1) }, worker))

  // Stops at the count, as reading one page after another did: a row added
  // while reading is the next delta's (linkSync.ts)
  const rows: T[] = []
  for (const got of pages) for (const row of got) rows.push(row)
  return rows
}
