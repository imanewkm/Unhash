import { useQuery } from "@tanstack/react-query";
import { Navigate, useSearchParams } from "react-router-dom";
import { ErrorState, Loading, Page, SearchBar } from "../components/ui";
import { api } from "../lib/api";
import { useI18n, useTitle } from "../lib/i18n";

const PAGE = { block: "block", transaction: "tx", address: "address" } as const;

/** Goes straight to what was found; stays here only to explain a failed search. */
export function SearchPage(): JSX.Element {
  const { t } = useI18n();
  useTitle(t.search.title);
  const [params] = useSearchParams();
  const q = params.get("q")?.trim() ?? "";
  const query = useQuery({ queryKey: ["search", q], queryFn: () => api.search(q), enabled: q !== "", retry: false });

  if (query.data !== undefined) return <Navigate to={`/${PAGE[query.data.kind]}/${query.data.target}`} replace />;
  return (
    <Page
      band={
        <>
          <h1 className="mb-6">{t.search.title}</h1>
          <SearchBar initial={q} />
          <p className="mt-3 max-w-2xl text-pale">{t.search.help}</p>
        </>
      }
    >
      {query.isLoading ? <Loading label={t.search.loading} /> : null}
      {query.isError ? <ErrorState error={query.error} /> : null}
    </Page>
  );
}
