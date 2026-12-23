const PAGE = 1000;

/**
 * Reads every row of a query. The API returns at most 1000 rows at a time without saying that it cut the rest,
 * which would make balances wrong in a building with a long history. The query must have a fixed order.
 */
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const all: T[] = [];
  for (;;) {
    const { data, error } = await page(all.length, all.length + PAGE - 1);
    if (error) throw new Error(error.message);
    all.push(...(data ?? []));
    if ((data?.length ?? 0) < PAGE) return all;
  }
}
