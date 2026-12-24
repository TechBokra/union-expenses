const PAGE = 1000;

/** The answer's data, or its error thrown. */
export function check<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

/**
 * Reads every row of a query. The API returns at most 1000 rows at a time without saying that it cut the rest,
 * which would make balances wrong in a building with a long history. The query must have a fixed order.
 */
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const all: T[] = [];
  for (;;) {
    const rows = check(await page(all.length, all.length + PAGE - 1)) ?? [];
    all.push(...rows);
    if (rows.length < PAGE) return all;
  }
}
