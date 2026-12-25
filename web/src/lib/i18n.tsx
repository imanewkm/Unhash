import { createContext, Fragment, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { ErrorCode } from "@unhash/shared";

export type Lang = "en" | "fr";

const en = {
  nav: { label: "Main menu", blocks: "Blocks", transactions: "Transactions", events: "Events", contracts: "Contracts" },
  language: "Language",
  state: {
    connecting: "Connecting…",
    offline: "Not connected, trying again",
    sample: "Sample data",
    current: "Up to date",
    behind: (n: number) => `Catching up, ${n} ${n === 1 ? "block" : "blocks"} behind`,
    stopped: (when: string) => `Stopped updating: last checked ${when}`,
    waiting: "Waiting for the first block",
  },
  home: {
    title: "The blockchain, in plain words",
    intro: "See who did what, or look up a block, a transaction or an account.",
    latestPayment: "The latest payment",
    seePayment: "See this payment",
    latestBlocks: "The latest blocks",
    justHappened: "What just happened",
    lastBlocks: (n: number) => (n === 1 ? "In the last block" : `In the last ${n} blocks`),
    network: "This network",
    checked: (when: string) => `Checked ${when}.`,
    settled: (n: string) => `Everything up to block ${n} is permanent.`,
    allBlocks: "All blocks",
    allTransactions: "All transactions",
  },
  kinds: { move: "Payment", use: "Contract used", create: "Contract created", fail: "Failed", unknown: "Transaction" },
  counts: { move: "Payments", use: "Contracts used", create: "Contracts created", fail: "Failed" },
  flow: {
    sender: "Sender",
    receiver: "Receiver",
    account: "Account",
    contract: "Contract",
    newContract: "New contract",
    called: "Called",
    used: "Used",
    created: "Created",
    failed: "Failed",
  },
  tell: {
    move: "{from} sent {value} to {to}",
    call: "{from} called {to} without sending money",
    use: "{from} used {to}",
    pay: "{from} used {to} and sent it {value}",
    create: "{from} created {to}",
    moveFail: "{from} tried to send {value} to {to}, but it failed",
    callFail: "{from} tried to call {to}, but it failed",
    useFail: "{from} tried to use {to}, but it failed",
    payFail: "{from} tried to use {to} and send it {value}, but it failed",
    createFail: "{from} tried to create a contract, but it failed",
    aContract: "a contract",
  },
  search: {
    label: "Search for a block, a transaction or an address",
    button: "Search",
    title: "Search",
    help: "Type a block number like 12, or paste a transaction or an address that starts with 0x.",
    loading: "Searching…",
  },
  block: {
    title: (n: string) => `Block ${n}`,
    of: "Block",
    previous: "Previous block",
    next: "Next block",
    when: "Written",
    holds: "Contains",
    full: "Space used",
    fullHelp: "A block has limited room. Bigger operations take more of it.",
    who: "Written by",
    baseFee: "Minimum price per unit of work",
    inside: "Inside this block",
    parent: "Previous block's hash",
    none: "No block yet.",
  },
  tx: {
    title: "Transactions",
    status: "Result",
    ok: "It worked",
    failed: "It failed. Nothing else changed, but the fee was still paid.",
    when: "When",
    fee: "Fee paid",
    amount: "Amount",
    confirmations: "Can it still be undone?",
    settled: (n: number) => `No, it is settled: ${n} ${n === 1 ? "block" : "blocks"} deep.`,
    unsettled: (n: number) => `Unlikely, but not settled yet: ${n} ${n === 1 ? "block" : "blocks"} deep.`,
    depthUnknown: "Not known right now.",
    from: "From",
    to: "To",
    newContract: "New contract",
    events: "What the contract announced",
    noEvents: "No contract announced anything during this transaction.",
    none: "No transactions yet.",
    count: (n: number) => (n === 0 ? "No transactions" : n === 1 ? "1 transaction" : `${n} transactions`),
    details: "Details",
    position: "Position in the block",
  },
  tech: {
    title: "The codes behind it",
    hash: "Hash",
    gas: "Gas used, out of limit",
    gasPrice: "Gas price",
    nonce: "Nonce",
    type: "Type",
    input: "Input data",
  },
  event: {
    title: "Events",
    intro: "When a contract does something, it can announce it. These are the announcements, newest first.",
    ofContract: "What this contract announced",
    from: "From block",
    to: "To block",
    filter: "Filter",
    reset: "Clear",
    first: "first",
    last: "latest",
    none: "No events here.",
    unreadable: "Unreadable event",
    unreadableHelp: "This contract's description isn't registered, so the event can't be translated.",
    see: "Transaction",
  },
  address: {
    title: "Account",
    known: "This address is the contract",
    unknown: "Unhash made this nickname from the address, to make it easy to recognise. It isn't the owner's name, and another account can have the same one: only the address is certain.",
    copy: "Copy address",
    history: "History",
  },
  contract: {
    title: "Contracts",
    intro: "Contracts are small programs that live on the blockchain. These are the ones Unhash can read.",
    one: "Contract",
    since: "Since block",
    canRead: "Events it can announce",
    none: "No contract registered yet.",
    unnamed: "Unnamed contract",
    transactions: "Its transactions",
  },
  copy: "Copy",
  copied: "Copied",
  loading: "Loading…",
  more: "Show more",
  notFound: { title: "This page doesn't exist", back: "Back to the home page" },
  errorTitle: "This couldn't be loaded",
  errors: {
    INVALID_INPUT: "That doesn't look like a block number, a transaction or an address. Transactions and addresses start with 0x.",
    INVALID_NUMBER: "That isn't a valid block number.",
    INVALID_HASH: "That isn't a valid transaction. It should be 0x followed by 64 characters.",
    INVALID_ADDRESS: "That isn't a valid address. It should be 0x followed by 40 characters.",
    INVALID_CURSOR: "This list has changed. Reload the page.",
    INVALID_RANGE: "The first block must come before the last one.",
    NOT_FOUND: "Nothing with this reference was found on this network.",
    OUTSIDE_COVERAGE: "This block doesn't exist yet, or Unhash hasn't read it.",
    REFRESH_REQUIRED: "The latest blocks were rewritten. Reload the page.",
    RATE_LIMITED: "Too many searches. Try again in a minute.",
    PROVIDER_UNAVAILABLE: "The blockchain isn't answering. Try again soon.",
    INTERNAL: "Something went wrong on the server. Try again.",
  } satisfies Record<ErrorCode, string>,
  unreachable: "The Unhash server isn't answering. Check that it is running, then reload.",
  footer: "Unhash reads EVM test networks. The money shown here has no real value. Nicknames are made by Unhash from each account's address.",
};

export type Dict = typeof en;

const blocs = (n: number) => `${n} ${n < 2 ? "bloc" : "blocs"}`;

const fr: Dict = {
  nav: { label: "Menu principal", blocks: "Blocs", transactions: "Transactions", events: "Événements", contracts: "Contrats" },
  language: "Langue",
  state: {
    connecting: "Connexion…",
    offline: "Pas de connexion, nouvel essai",
    sample: "Données d'exemple",
    current: "À jour",
    behind: (n) => `Rattrapage, ${blocs(n)} de retard`,
    stopped: (when) => `Mises à jour arrêtées : vérifié ${when}`,
    waiting: "En attente du premier bloc",
  },
  home: {
    title: "La blockchain, en mots simples",
    intro: "Voyez qui a fait quoi, ou cherchez un bloc, une transaction ou un compte.",
    latestPayment: "Le dernier paiement",
    seePayment: "Voir ce paiement",
    latestBlocks: "Les derniers blocs",
    justHappened: "Ce qui vient de se passer",
    lastBlocks: (n) => (n === 1 ? "Dans le dernier bloc" : `Dans les ${n} derniers blocs`),
    network: "Ce réseau",
    checked: (when) => `Vérifié ${when}.`,
    settled: (n) => `Tout est définitif jusqu'au bloc ${n}.`,
    allBlocks: "Tous les blocs",
    allTransactions: "Toutes les transactions",
  },
  kinds: { move: "Paiement", use: "Contrat utilisé", create: "Contrat créé", fail: "Échec", unknown: "Transaction" },
  counts: { move: "Paiements", use: "Contrats utilisés", create: "Contrats créés", fail: "Échecs" },
  flow: {
    sender: "Expéditeur",
    receiver: "Destinataire",
    account: "Compte",
    contract: "Contrat",
    newContract: "Nouveau contrat",
    called: "Appel",
    used: "Utilisation",
    created: "Création",
    failed: "Échec",
  },
  tell: {
    move: "{from} a envoyé {value} à {to}",
    call: "{from} a appelé {to} sans envoyer d'argent",
    use: "{from} a utilisé {to}",
    pay: "{from} a utilisé {to} en envoyant {value}",
    create: "{from} a créé {to}",
    moveFail: "{from} a voulu envoyer {value} à {to}, sans succès",
    callFail: "{from} a voulu appeler {to}, sans succès",
    useFail: "{from} a voulu utiliser {to}, sans succès",
    payFail: "{from} a voulu utiliser {to} en envoyant {value}, sans succès",
    createFail: "{from} a voulu créer un contrat, sans succès",
    aContract: "un contrat",
  },
  search: {
    label: "Chercher un bloc, une transaction ou une adresse",
    button: "Chercher",
    title: "Recherche",
    help: "Écrivez un numéro de bloc comme 12, ou collez une transaction ou une adresse qui commence par 0x.",
    loading: "Recherche…",
  },
  block: {
    title: (n) => `Bloc ${n}`,
    of: "Bloc",
    previous: "Bloc précédent",
    next: "Bloc suivant",
    when: "Écrit",
    holds: "Contient",
    full: "Place utilisée",
    fullHelp: "Un bloc a une place limitée. Les grosses opérations en prennent plus.",
    who: "Écrit par",
    baseFee: "Prix minimum par unité de travail",
    inside: "Dans ce bloc",
    parent: "Hash du bloc précédent",
    none: "Aucun bloc pour l'instant.",
  },
  tx: {
    title: "Transactions",
    status: "Résultat",
    ok: "Réussie",
    failed: "Échouée. Rien d'autre n'a changé, mais les frais ont été payés.",
    when: "Quand",
    fee: "Frais payés",
    amount: "Montant",
    confirmations: "Peut-elle encore être annulée ?",
    settled: (n) => `Non, elle est définitive : ${blocs(n)} de profondeur.`,
    unsettled: (n) => `Peu probable, mais pas encore définitive : ${blocs(n)} de profondeur.`,
    depthUnknown: "Inconnu pour le moment.",
    from: "De",
    to: "À",
    newContract: "Nouveau contrat",
    events: "Ce que le contrat a annoncé",
    noEvents: "Aucun contrat n'a rien annoncé pendant cette transaction.",
    none: "Aucune transaction pour l'instant.",
    count: (n) => (n === 0 ? "Aucune transaction" : n === 1 ? "1 transaction" : `${n} transactions`),
    details: "Détails",
    position: "Position dans le bloc",
  },
  tech: {
    title: "Les codes derrière",
    hash: "Hash",
    gas: "Gas utilisé, sur la limite",
    gasPrice: "Prix du gas",
    nonce: "Nonce",
    type: "Type",
    input: "Données envoyées",
  },
  event: {
    title: "Événements",
    intro: "Quand un contrat fait quelque chose, il peut l'annoncer. Voici ces annonces, les plus récentes d'abord.",
    ofContract: "Ce que ce contrat a annoncé",
    from: "Du bloc",
    to: "Au bloc",
    filter: "Filtrer",
    reset: "Effacer",
    first: "premier",
    last: "dernier",
    none: "Aucun événement ici.",
    unreadable: "Événement illisible",
    unreadableHelp: "La description de ce contrat n'est pas enregistrée, l'événement ne peut donc pas être traduit.",
    see: "Transaction",
  },
  address: {
    title: "Compte",
    known: "Cette adresse est le contrat",
    unknown: "Unhash a créé ce surnom à partir de l'adresse, pour la reconnaître facilement. Ce n'est pas le nom du propriétaire, et un autre compte peut avoir le même : seule l'adresse est certaine.",
    copy: "Copier l'adresse",
    history: "Historique",
  },
  contract: {
    title: "Contrats",
    intro: "Les contrats sont de petits programmes qui vivent sur la blockchain. Voici ceux que Unhash sait lire.",
    one: "Contrat",
    since: "Depuis le bloc",
    canRead: "Événements qu'il peut annoncer",
    none: "Aucun contrat enregistré pour l'instant.",
    unnamed: "Contrat sans nom",
    transactions: "Ses transactions",
  },
  copy: "Copier",
  copied: "Copié",
  loading: "Chargement…",
  more: "Voir plus",
  notFound: { title: "Cette page n'existe pas", back: "Retour à l'accueil" },
  errorTitle: "Impossible de charger ces données",
  errors: {
    INVALID_INPUT: "Cela ne ressemble pas à un numéro de bloc, une transaction ou une adresse. Les transactions et les adresses commencent par 0x.",
    INVALID_NUMBER: "Ce n'est pas un numéro de bloc valide.",
    INVALID_HASH: "Ce n'est pas une transaction valide. Il faut 0x suivi de 64 caractères.",
    INVALID_ADDRESS: "Ce n'est pas une adresse valide. Il faut 0x suivi de 40 caractères.",
    INVALID_CURSOR: "Cette liste a changé. Rechargez la page.",
    INVALID_RANGE: "Le premier bloc doit venir avant le dernier.",
    NOT_FOUND: "Rien n'a été trouvé avec cette référence sur ce réseau.",
    OUTSIDE_COVERAGE: "Ce bloc n'existe pas encore, ou Unhash ne l'a pas lu.",
    REFRESH_REQUIRED: "Les derniers blocs ont été réécrits. Rechargez la page.",
    RATE_LIMITED: "Trop de recherches. Réessayez dans une minute.",
    PROVIDER_UNAVAILABLE: "La blockchain ne répond pas. Réessayez bientôt.",
    INTERNAL: "Une erreur est survenue sur le serveur. Réessayez.",
  },
  unreachable: "Le serveur Unhash ne répond pas. Vérifiez qu'il est lancé, puis rechargez.",
  footer: "Unhash lit des réseaux de test EVM. L'argent affiché ici n'a aucune valeur réelle. Unhash crée les surnoms à partir de l'adresse de chaque compte.",
};

export const dictionaries: Record<Lang, Dict> = { en, fr };

interface I18n {
  lang: Lang;
  t: Dict;
  setLang: (lang: Lang) => void;
}

const I18nContext = createContext<I18n>({ lang: "en", t: en, setLang: () => {} });
const KEY = "unhash-language";

function savedLang(): Lang {
  try {
    return localStorage.getItem(KEY) === "fr" ? "fr" : "en";
  } catch {
    return "en";
  }
}

export function I18nProvider({ children }: { children: ReactNode }): JSX.Element {
  const [lang, setLang] = useState<Lang>(savedLang);
  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      localStorage.setItem(KEY, lang);
    } catch {
      // Private browsing can refuse storage: the choice then lasts until the page closes.
    }
  }, [lang]);
  const value = useMemo(() => ({ lang, t: dictionaries[lang], setLang }), [lang]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  return useContext(I18nContext);
}

/** Puts elements (links, amounts) in the {places} of a sentence. */
export function fill(sentence: string, parts: Record<string, ReactNode>): ReactNode {
  return sentence.split(/\{(\w+)\}/).map((piece, i) => <Fragment key={i}>{i % 2 === 1 ? parts[piece] : piece}</Fragment>);
}

/** Sets the browser tab's title. */
export function useTitle(title: string): void {
  useEffect(() => {
    document.title = title === "" ? "Unhash" : `${title} | Unhash`;
  }, [title]);
}
