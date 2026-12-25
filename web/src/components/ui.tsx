import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { api, ApiClientError } from "../lib/api";
import { checksum, shortHex } from "../lib/format";
import { useI18n, type Lang } from "../lib/i18n";
import { freshness, type ContractNames } from "../lib/story";
import { useLive } from "../lib/ws";

export function useStatus() {
  return useQuery({ queryKey: ["status"], queryFn: api.status, refetchInterval: 15_000 });
}

export function useContractNames(): ContractNames {
  const contracts = useQuery({ queryKey: ["contracts"], queryFn: api.contracts });
  return useMemo(() => new Map(contracts.data?.map((c) => [c.address.toLowerCase(), c.name])), [contracts.data]);
}

function Freshness(): JSX.Element {
  const { t, lang } = useI18n();
  const live = useLive();
  const status = useStatus();
  // dataUpdatedAt changes at every check, even when the answer is identical, so an open page notices a stop.
  const { tone, text } = freshness(live.state, status.data, t, lang, status.dataUpdatedAt);
  const mark = { good: "bg-ink", wait: "bg-white", bad: "bg-fail" }[tone];
  return (
    <span
      data-testid="freshness"
      data-connection={live.state}
      data-head={live.indexedHead ?? ""}
      className="inline-flex items-center gap-2 text-sm text-quiet"
    >
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full border-2 border-ink ${mark}`} aria-hidden="true" />
      {text}
    </span>
  );
}

function LanguageSwitch(): JSX.Element {
  const { lang, setLang, t } = useI18n();
  const option = (value: Lang, label: string, name: string) => (
    <button
      type="button"
      lang={value}
      aria-label={name}
      aria-pressed={lang === value}
      onClick={() => setLang(value)}
      className={`cursor-pointer rounded px-2 py-1 text-sm font-semibold ${lang === value ? "bg-ink text-white" : "hover:bg-wash"}`}
    >
      {label}
    </button>
  );
  return (
    <div role="group" aria-label={t.language} className="flex gap-1">
      {option("en", "EN", "English")}
      {option("fr", "FR", "Français")}
    </div>
  );
}

export function Layout({ children }: { children: ReactNode }): JSX.Element {
  const { t } = useI18n();
  const navClass = ({ isActive }: { isActive: boolean }) =>
    `border-b-3 py-1 font-semibold ${isActive ? "border-ink" : "border-transparent hover:border-line"}`;
  return (
    <div className="flex min-h-screen flex-col">
      <header className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-8 gap-y-3 px-5 py-4">
        <Link to="/" className="flex items-center gap-2.5 text-xl font-bold tracking-tight">
          <img src="/mark.svg" alt="" width="34" height="34" />
          Unhash
        </Link>
        <div className="flex items-center gap-4 max-md:ml-auto md:order-last">
          <span className="max-sm:hidden">
            <Freshness />
          </span>
          <LanguageSwitch />
        </div>
        <nav className="flex flex-1 flex-wrap gap-x-6 gap-y-1 max-md:basis-full max-sm:justify-between max-sm:gap-x-2 max-sm:text-[0.95rem]" aria-label={t.nav.label}>
          <NavLink to="/blocks" className={navClass}>
            {t.nav.blocks}
          </NavLink>
          <NavLink to="/transactions" className={navClass}>
            {t.nav.transactions}
          </NavLink>
          <NavLink to="/events" className={navClass}>
            {t.nav.events}
          </NavLink>
          <NavLink to="/contracts" className={navClass}>
            {t.nav.contracts}
          </NavLink>
        </nav>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-5 pb-16 pt-6 sm:pt-10">{children}</main>
      <footer className="mx-auto w-full max-w-6xl px-5 text-sm text-quiet">
        <div className="border-t border-line py-5">
        <div className="mb-2 sm:hidden">
          <Freshness />
        </div>
        {t.footer}
        </div>
      </footer>
    </div>
  );
}

export function SearchBar({ initial = "" }: { initial?: string }): JSX.Element {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [value, setValue] = useState(initial);
  useEffect(() => setValue(initial), [initial]);
  return (
    <form
      role="search"
      className="flex w-full max-w-2xl flex-wrap gap-2 sm:flex-nowrap"
      onSubmit={(event) => {
        event.preventDefault();
        void navigate(`/search?q=${encodeURIComponent(value.trim())}`);
      }}
    >
      <input
        type="search"
        name="q"
        aria-label={t.search.label}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder={t.search.placeholder}
        className="field w-full"
        autoComplete="off"
        spellCheck={false}
      />
      <button type="submit" className="btn btn-main max-sm:w-full">
        {t.search.button}
      </button>
    </form>
  );
}

export function MoreButton({ onClick, loading }: { onClick: () => void; loading: boolean }): JSX.Element {
  const { t } = useI18n();
  return (
    <button type="button" onClick={onClick} disabled={loading} className="btn mt-6">
      {loading ? t.loading : t.more}
    </button>
  );
}

export function Loading({ label }: { label?: string }): JSX.Element {
  const { t } = useI18n();
  return (
    <p role="status" className="py-6 text-quiet">
      {label ?? t.loading}
    </p>
  );
}

export function ErrorState({ error }: { error: unknown }): JSX.Element {
  const { t } = useI18n();
  const code = error instanceof ApiClientError ? error.code : undefined;
  return (
    <div role="alert" data-code={code} className="my-4 max-w-2xl border-l-6 border-fail bg-wash px-4 py-3">
      <p className="font-bold">{t.errorTitle}</p>
      <p>{code === undefined ? t.unreachable : t.errors[code]}</p>
    </div>
  );
}

export function Empty({ label }: { label: string }): JSX.Element {
  return <p className="py-6 text-quiet">{label}</p>;
}

/** An address, or the contract's name when we know it. */
export function Who({ address, names }: { address: string; names?: ContractNames | undefined }): JSX.Element {
  const name = names?.get(address.toLowerCase());
  return (
    <Link
      to={name === undefined ? `/address/${address}` : `/contracts/${address}`}
      className={`link ${name ? "" : "mono"} whitespace-nowrap`}
      title={checksum(address)}
    >
      {name || shortHex(address)}
    </Link>
  );
}

/** A long reference, shown whole, with a copy button. */
export function Reference({ value, to, testId }: { value: string; to?: string; testId?: string }): JSX.Element {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <span className="flex flex-wrap items-baseline gap-x-3">
      <span className="mono break-all" data-testid={testId}>
        {to === undefined ? value : <Link to={to} className="link">{value}</Link>}
      </span>
      <button
        type="button"
        className="link cursor-pointer text-sm"
        onClick={() => {
          navigator.clipboard?.writeText(value).then(
            () => {
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            },
            () => {},
          );
        }}
      >
        <span aria-live="polite">{copied ? t.copied : t.copy}</span>
      </button>
    </span>
  );
}

export function Facts({ children }: { children: ReactNode }): JSX.Element {
  return <dl className="divide-y divide-line border-y border-line">{children}</dl>;
}

export function Fact({ label, help, children, testId }: { label: string; help?: string; children: ReactNode; testId?: string }): JSX.Element {
  return (
    <div className="grid gap-x-6 py-3 sm:grid-cols-[15rem_1fr]">
      <dt className="text-quiet">{label}</dt>
      <dd className="min-w-0" data-testid={testId}>
        {children}
        {help !== undefined ? <p className="text-sm text-quiet">{help}</p> : null}
      </dd>
    </div>
  );
}
