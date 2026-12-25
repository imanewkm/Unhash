import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { api, ApiClientError } from "../lib/api";
import { checksum } from "../lib/format";
import { useI18n, type Lang } from "../lib/i18n";
import { colours, initials, nickname } from "../lib/nickname";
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
  const mark = { good: "bg-[#7ddba3]", wait: "bg-transparent", bad: "bg-[#ff8a7a]" }[tone];
  return (
    <span
      data-testid="freshness"
      data-connection={live.state}
      data-head={live.indexedHead ?? ""}
      className="inline-flex items-center gap-2 text-sm text-pale"
    >
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full border-2 border-white ${mark}`} aria-hidden="true" />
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
      className={`min-h-11 min-w-11 cursor-pointer rounded text-sm ${lang === value ? "font-bold" : "text-pale hover:text-white"}`}
    >
      {label}
    </button>
  );
  return (
    <div role="group" aria-label={t.language} className="flex">
      {option("en", "EN", "English")}
      {option("fr", "FR", "Français")}
    </div>
  );
}

const WIDTH = "mx-auto w-full max-w-6xl px-5";

export function Layout({ children }: { children: ReactNode }): JSX.Element {
  const { t } = useI18n();
  const navClass = ({ isActive }: { isActive: boolean }) =>
    `border-b-2 py-2 ${isActive ? "border-sun font-semibold" : "border-transparent hover:border-pale"}`;
  return (
    <div className="flex min-h-screen flex-col">
      <header className="band">
        <div className={`${WIDTH} flex flex-wrap items-center gap-x-8 py-3`}>
          <Link to="/" className="flex items-center gap-2.5 py-1 text-xl font-bold tracking-tight">
            <svg aria-hidden="true" viewBox="0 0 48 48" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round">
              <path d="M17 6v36M31 6v36M12 17h31M5 31h31" />
            </svg>
            Unhash
          </Link>
          <div className="ml-auto flex items-center gap-3 md:order-last">
            <span className="max-sm:hidden">
              <Freshness />
            </span>
            <LanguageSwitch />
          </div>
          <nav className="flex flex-1 flex-wrap gap-x-6 max-md:basis-full max-sm:justify-between max-sm:gap-x-2 max-sm:text-base" aria-label={t.nav.label}>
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
        </div>
        <div className={`${WIDTH} pb-1 sm:hidden`}>
          <Freshness />
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t border-line">
        <p className={`${WIDTH} py-6 text-sm text-quiet`}>{t.footer}</p>
      </footer>
    </div>
  );
}

/** A page: its title on the blue band, then its content. `overlap` pulls the content up over the band. */
export function Page({ band, overlap = false, children }: { band: ReactNode; overlap?: boolean; children?: ReactNode }): JSX.Element {
  return (
    <>
      <div className="band">
        <div className={`${WIDTH} pt-7 sm:pt-10 ${overlap ? "pb-24" : "pb-9 sm:pb-12"}`}>{band}</div>
      </div>
      <div className={`${WIDTH} pb-14 ${overlap ? "-mt-14" : "pt-9"}`}>{children}</div>
    </>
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
      className="flex w-full max-w-2xl gap-2"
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
        className="field min-h-12 w-full min-w-0 border-transparent"
        autoComplete="off"
        spellCheck={false}
      />
      <button type="submit" className="btn btn-sun">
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
    <div role="alert" data-code={code} className="my-4 max-w-2xl rounded-lg border border-fail/40 bg-[#ffe9e6] px-4 py-3">
      <p className="font-bold">{t.errorTitle}</p>
      <p>{code === undefined ? t.unreachable : t.errors[code]}</p>
    </div>
  );
}

export function Empty({ label }: { label: string }): JSX.Element {
  return <p className="py-6 text-quiet">{label}</p>;
}

/** The name to show for an address: the contract's own, or a nickname. */
export function nameOf(address: string, names: ContractNames | undefined, unnamed: string): string {
  const key = address.toLowerCase();
  return names?.has(key) ? names.get(key) || unnamed : nickname(address);
}

/** Links to an account or a contract, by name. `exact` adds the end of the address, when two accounts share a nickname. */
export function Who({ address, names, exact = false }: { address: string; names?: ContractNames | undefined; exact?: boolean }): JSX.Element {
  const { t } = useI18n();
  const contract = names?.has(address.toLowerCase()) ?? false;
  return (
    <Link
      to={`/${contract ? "contracts" : "address"}/${address}`}
      className={`whitespace-nowrap font-semibold in-[h1]:font-bold hover:underline ${contract ? "text-link in-[.band]:text-sun" : ""}`}
      title={checksum(address)}
    >
      {nameOf(address, names, t.contract.unnamed)}
      {exact ? ` (…${address.slice(-4)})` : ""}
    </Link>
  );
}

export function Avatar({ address, large = false }: { address: string; large?: boolean }): JSX.Element {
  const [background, color] = colours(address);
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-full font-bold leading-none ${large ? "h-18 w-18 text-[1.75rem]" : "h-8 w-8 text-[0.8rem]"}`}
      style={{ background, color }}
    >
      {initials(nickname(address))}
    </span>
  );
}

export function CopyButton({ value, label }: { value: string; label?: string }): JSX.Element {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="cursor-pointer py-1 text-sm text-link underline underline-offset-3 in-[.band]:text-white"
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
      <span aria-live="polite">{copied ? t.copied : (label ?? t.copy)}</span>
    </button>
  );
}

/** A long code, shown whole, with a copy button. */
export function Reference({ value, testId }: { value: string; testId?: string }): JSX.Element {
  return (
    <span className="flex flex-wrap items-baseline gap-x-3">
      <span className="mono break-all" data-testid={testId}>
        {value}
      </span>
      <CopyButton value={value} />
    </span>
  );
}

/** Who took part, with the address one click away. */
export function Account({ address, names }: { address: string; names: ContractNames }): JSX.Element {
  const { t } = useI18n();
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {names.has(address.toLowerCase()) ? null : <Avatar address={address} />}
      <Who address={address} names={names} />
      <CopyButton value={address} label={t.address.copy} />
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
