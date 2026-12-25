import { InfiniteQueryObserver, QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it } from "vitest";
import { ApiClientError } from "./api";
import { loadMore } from "./pagination";

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
afterEach(() => client.clear());

async function setup(fetchPage: (page: number) => Promise<number>) {
  const observer = new InfiniteQueryObserver(client, {
    queryKey: ["blocks"],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => fetchPage(pageParam),
    getNextPageParam: (last: number) => last + 1,
  });
  const unsubscribe = observer.subscribe(() => {});
  await observer.refetch();
  return { observer, unsubscribe };
}

describe("loadMore", () => {
  it("keeps the click when the list reloads during the request", async () => {
    const { observer, unsubscribe } = await setup(async (page) => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return page;
    });
    const click = loadMore(observer.getCurrentResult());
    void client.invalidateQueries();
    await click;
    expect(observer.getCurrentResult().data?.pages).toEqual([0, 1]);
    unsubscribe();
  });

  it("reloads the list when it is out of date", async () => {
    let firstPageLoads = 0;
    const { observer, unsubscribe } = await setup(async (page) => {
      if (page > 0) throw new ApiClientError(409, { code: "REFRESH_REQUIRED", message: "reorg" });
      firstPageLoads += 1;
      return page;
    });
    const loadsBefore = firstPageLoads;
    await loadMore(observer.getCurrentResult());
    expect(firstPageLoads).toBe(loadsBefore + 1);
    expect(observer.getCurrentResult().isError).toBe(false);
    unsubscribe();
  });
});
