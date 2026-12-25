/**
 * A readable nickname for an address, always the same one. It is not an identity:
 * there are 4,096 names, so two accounts can share one, and the address stays the proof.
 * Names stay in English in every language, so that two people can talk about the same account.
 */
const FIRST = [
  "Able", "Agile", "Brave", "Breezy", "Bright", "Calm", "Candid", "Careful", "Cheerful", "Clever", "Cosy", "Curious",
  "Daring", "Eager", "Early", "Earnest", "Fair", "Famous", "Fancy", "Fearless", "Friendly", "Gentle", "Glad", "Graceful",
  "Grand", "Happy", "Hardy", "Helpful", "Honest", "Humble", "Jolly", "Joyful", "Keen", "Kind", "Lively", "Loyal",
  "Lucky", "Mellow", "Merry", "Mighty", "Modest", "Neat", "Nimble", "Noble", "Patient", "Plucky", "Polite", "Proud",
  "Quick", "Quiet", "Ready", "Sincere", "Smart", "Steady", "Sturdy", "Sunny", "Swift", "Tidy", "Trusty", "Upbeat",
  "Warm", "Wise", "Witty", "Zesty",
];
const SECOND = [
  "Badger", "Bear", "Beaver", "Bison", "Camel", "Cat", "Cheetah", "Cobra", "Crane", "Crow", "Deer", "Dolphin",
  "Dove", "Duck", "Eagle", "Egret", "Elk", "Falcon", "Finch", "Fox", "Frog", "Gazelle", "Gecko", "Goose",
  "Hare", "Hawk", "Hedgehog", "Heron", "Horse", "Ibex", "Ibis", "Jaguar", "Koala", "Lark", "Lemur", "Leopard",
  "Lion", "Llama", "Lynx", "Magpie", "Marten", "Mole", "Moose", "Newt", "Otter", "Owl", "Panda", "Parrot",
  "Penguin", "Pigeon", "Puffin", "Rabbit", "Raven", "Robin", "Seal", "Sparrow", "Stork", "Swan", "Tiger", "Toucan",
  "Turtle", "Walrus", "Wolf", "Wren",
];
const COLOURS = [
  ["#a9c8ff", "#123a94"],
  ["#a8e3c5", "#0b5137"],
  ["#ffd27a", "#744000"],
  ["#ffc2d8", "#8a1c51"],
  ["#d6c5ff", "#4a2a9c"],
  ["#a5e3ea", "#0a4f5a"],
  ["#ffc7b0", "#8a2f0b"],
  ["#d9e59a", "#465204"],
] as const;

/** FNV-1a with a final mix, so that close addresses get unrelated names. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

export function nickname(address: string): string {
  const h = hash(address.toLowerCase());
  return `${FIRST[h & 63] ?? ""} ${SECOND[(h >>> 6) & 63] ?? ""}`;
}

/** Background and text colour of an account's picture. */
export function colours(address: string): readonly [string, string] {
  return COLOURS[(hash(address.toLowerCase()) >>> 15) & 7] ?? COLOURS[0];
}

export function initials(name: string): string {
  return name.split(" ").map((word) => word.charAt(0)).join("").slice(0, 2).toUpperCase();
}
