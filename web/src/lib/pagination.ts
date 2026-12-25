import { ApiClientError } from "./api";

export function isRefreshRequired(error: unknown): boolean {
  return error instanceof ApiClientError && error.code === "REFRESH_REQUIRED";
}

interface PageResult {
  data: { pages: unknown[] } | undefined;
  error: unknown;
  hasNextPage: boolean;
}

interface PagedQuery {
  data: { pages: unknown[] } | undefined;
  fetchNextPage: () => Promise<PageResult>;
  refetch: () => Promise<unknown>;
}

const MAX_ATTEMPTS = 3;

/**
 * Loads the next page. If the latest blocks were rewritten, reloads the list instead.
 * If another reload cancelled the request, tries again so the click isn't lost.
 */
export async function loadMore(query: PagedQuery): Promise<void> {
  const before = query.data?.pages.length ?? 0;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const { data, error, hasNextPage } = await query.fetchNextPage();
    if (isRefreshRequired(error)) {
      await query.refetch();
      return;
    }
    if (error !== null || !hasNextPage || (data?.pages.length ?? 0) > before) return;
  }
}
