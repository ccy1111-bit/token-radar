// Token Radar's model, radar-2.
//
// The model scores pre-token protocols from the snapshot's own figures only: TVL, seven-day
// growth, how long the protocol has run with no token, how many chains it runs on, and where
// its TVL sits inside its own category. No protocol name is special-cased anywhere.
//
// implied value = round(
//   tvl_usd * base_multiple
//   * (1 + clamp(change_7d, growth_floor, growth_cap) / 100 * growth_weight)
//   * (maturity_floor + min(age_days, maturity_days) / maturity_days * maturity_range)
//   * (chain_base + chain_step * min(chains, 3))
//   * (category_base + category_step * category_percentile)
// )
//
// A protocol is pre-token when it has no market cap, no CoinGecko id and no symbol. The
// watchlist is every pre-token protocol at or above the snapshot's TVL floor; the early radar
// adds every other pre-token protocol below that floor, by TVL. Protocols whose token already
// trades are set aside with their market caps shown, never ranked.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  gecko_id: string | null;
  symbol: string | null;
  listed_at: string | null;
}

export interface Snapshot {
  as_of: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface ModelConstants {
  base_multiple: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  chain_base: number;
  chain_step: number;
  category_base: number;
  category_step: number;
}

export const MODEL_VERSION = 'radar-2';
export const EARLY_ROWS = 1000;
export const LIVE_ROWS = 24;

export const MODEL: ModelConstants = {
  base_multiple: 0.25,
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
  chain_base: 0.95,
  chain_step: 0.05,
  category_base: 0.9,
  category_step: 0.2,
};

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  implied_value_usd: number;
  farm_steps: string[];
  model: {
    base_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    chain_multiplier: number;
    category_multiplier: number;
    category_rank: number;
    category_size: number;
    chain_count: number;
    age_days: number | null;
  };
}

export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  implied_value_usd: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  chain_multiplier: number;
  category_multiplier: number;
  category_rank: number;
  category_size: number;
  chain_count: number;
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
}

export interface RadarData {
  as_of: string;
  floor_usd: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  model_version: string;
  model: ModelConstants;
  rows: RadarRow[];
  live: LiveRow[];
}

function finite(n: unknown, fallback: number): number {
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/** Days from `listed_at` to the snapshot date, or null when the listing date is unknown. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (!listedAt) return null;
  const listed = Date.parse(listedAt);
  const as = Date.parse(asOf);
  if (!Number.isFinite(listed) || !Number.isFinite(as)) return null;
  return Math.max(0, Math.floor((as - listed) / 86_400_000));
}

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Record<string, unknown>;
  const protocols = (raw.protocols as Record<string, unknown>[]).map((p) => ({
    slug: String(p.slug),
    name: String(p.name),
    category: p.category === null || p.category === undefined ? null : String(p.category),
    chains: Array.isArray(p.chains) ? (p.chains as unknown[]).map((c) => String(c)) : [],
    tvl_usd: finite(p.tvl_usd, 0),
    change_7d: p.change_7d === null || p.change_7d === undefined ? null : finite(p.change_7d, 0),
    mcap_usd: p.mcap_usd === null || p.mcap_usd === undefined ? null : finite(p.mcap_usd, 0),
    gecko_id: p.gecko_id === null || p.gecko_id === undefined ? null : String(p.gecko_id),
    symbol: p.symbol === null || p.symbol === undefined ? null : String(p.symbol),
    listed_at: p.listed_at === null || p.listed_at === undefined ? null : String(p.listed_at),
  }));
  return {
    as_of: String(raw.as_of),
    floor_usd: finite(raw.floor_usd, 0),
    protocols,
    watchlist: Array.isArray(raw.watchlist) ? (raw.watchlist as unknown[]).map((w) => String(w)) : [],
  };
}

/** A protocol is pre-token when it has no market cap, no CoinGecko id and no symbol. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

const VERSIONED_NAME = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Rankable means pre-token, not a centralised exchange, and not a versioned name. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED_NAME.test(p.name);
}

/** More chains means more surface for a launch: 0.95 for one chain, up to 1.10 for three or more. */
export function chainFactor(protocol: SnapshotProtocol, model: ModelConstants): number {
  return model.chain_base + model.chain_step * Math.min(protocol.chains.length, 3);
}

/** Where a protocol's TVL sits inside its own category: 0.90 at the bottom, 1.10 at the top. */
export function categoryFactor(rank: number, size: number, model: ModelConstants): number {
  const pct = size > 1 ? (size - rank) / (size - 1) : 0.5;
  return model.category_base + model.category_step * pct;
}

export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
  catRank = 1,
  catSize = 1,
): { implied: number; growthPct: number; growthMult: number; maturityMult: number; chainMult: number; catMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const chainMult = chainFactor(protocol, model);
  const catMult = categoryFactor(catRank, catSize, model);
  const base = protocol.tvl_usd * model.base_multiple;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult * chainMult * catMult));
  return { implied, growthPct, growthMult, maturityMult, chainMult, catMult, age };
}

/** Rank of each protocol by TVL inside its own category (1 = largest in category). */
export function categoryRanks(protocols: SnapshotProtocol[]): Map<string, { rank: number; size: number }> {
  const byCat = new Map<string, SnapshotProtocol[]>();
  for (const p of protocols) {
    const key = p.category ?? 'Other';
    const arr = byCat.get(key) ?? [];
    arr.push(p);
    byCat.set(key, arr);
  }
  const out = new Map<string, { rank: number; size: number }>();
  for (const arr of byCat.values()) {
    const sorted = [...arr].sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));
    sorted.forEach((p, i) => out.set(p.slug, { rank: i + 1, size: sorted.length }));
  }
  return out;
}

/** The board: every watchlist slug, plus every rankable pre-token protocol below the floor. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p && isRankable(p)) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => isRankable(p) && p.tvl_usd < snapshot.floor_usd && !chosen.has(p.slug))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const catRanks = categoryRanks([...chosen.values()]);
  const scored = [...chosen.values()].map((p) => {
    const cr = catRanks.get(p.slug) ?? { rank: 1, size: 1 };
    const { implied, growthPct, growthMult, maturityMult, chainMult, catMult, age } = impliedValue(p, snapshot.as_of, model, cr.rank, cr.size);
    return { p, implied, growthPct, growthMult, maturityMult, chainMult, catMult, catRank: cr.rank, catSize: cr.size, age };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : 1));

  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    age_days: s.age,
    implied_value_usd: s.implied,
    farm_steps: farmSteps(s.p, s.age).map((step) => {
      const text = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
      return text.length > 600 ? `${text.slice(0, 596)}...` : text;
    }),
    model: {
      base_multiple: model.base_multiple,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      chain_multiplier: round4(s.chainMult),
      category_multiplier: round4(s.catMult),
      category_rank: s.catRank,
      category_size: s.catSize,
      chain_count: s.p.chains.length,
      age_days: s.age,
    },
  }));
}

/** The live-token protocols, set aside from the ranking, largest market cap first. */
export function buildLive(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p))
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || (a.slug < b.slug ? -1 : 1))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      mcap_usd: p.mcap_usd,
    }));
}

export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = buildLive(snapshot);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    floor_usd: snapshot.floor_usd,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.length - snapshot.watchlist.length,
    live_size: live.length,
    model_version: MODEL_VERSION,
    model,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    chain_multiplier: row.model.chain_multiplier,
    category_multiplier: row.model.category_multiplier,
    category_rank: row.model.category_rank,
    category_size: row.model.category_size,
    chain_count: row.model.chain_count,
  };
}

/** The gate's own shape check, run before anything is written: null means the board passes. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, the gate takes 100 to 4000`;
  const seen = new Set<string>();
  for (const [i, row] of board.entries()) {
    if (row.rank !== i + 1) return `row ${row.slug} carries rank ${row.rank}, expected ${i + 1}`;
    if (i > 0 && board[i - 1]!.implied_value_usd < row.implied_value_usd) return `board is not sorted by implied value at rank ${row.rank}`;
    if (row.implied_value_usd <= 0 || row.implied_value_usd > 100_000_000_000_000) return `row ${row.slug} has an implied value outside the gate`;
    if (seen.has(row.slug)) return `row ${row.slug} appears twice`;
    seen.add(row.slug);
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `row ${row.slug} holds ${row.farm_steps.length} farm steps, the gate takes 3 to 12`;
    for (const step of row.farm_steps) {
      if (step.trim().length < 20 || step.trim().length > 600) return `row ${row.slug} has a farm step outside 20 to 600 characters`;
    }
  }
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist slug ${slug} is missing from the board`;
  }
  if (board.length >= 2 && board.every((row) => row.implied_value_usd === board[0]!.implied_value_usd)) {
    return 'every row carries the same implied value, so the board ranks nothing';
  }
  return null;
}

/** The dashboard's data file: `window.RADAR = {...};` with no network behind it. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}

export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5e9) return 250;
  if (p.tvl_usd >= 1e9) return 150;
  if (p.tvl_usd >= 1e8) return 100;
  return 50;
}

function holdDaysFor(age: number | null): number {
  if (age === null || age === undefined) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The main position to take, by category. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The weekly qualifying action, by category. */
function weeklyActionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Each week, top up or rebalance the ${name} supply position on ${chain} by a small amount.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Each week, add or remove a small amount of liquidity in the ${name} pool on ${chain}.`;
  if (c.includes('bridge')) return `Each week, bridge a small amount through ${name} to ${chain} and use it in the app.`;
  if (c.includes('staking') || c.includes('restak')) return `Each week, check the ${name} staking receipt on ${chain} and restake any rewards.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Each week, adjust the ${name} hedge on ${chain} by a small amount.`;
  if (c.includes('prediction')) return `Each week, settle one market position on ${name} and open the next.`;
  if (c.includes('curator') || c.includes('allocator')) return `Each week, review the ${name} vault allocation on ${chain} and rebalance if it drifted.`;
  if (c.includes('stable')) return `Each week, mint or redeem a small amount of the ${name} stable asset on ${chain}.`;
  if (c.includes('rwa')) return `Each week, check the ${name} yield asset balance on ${chain} and compound it.`;
  if (c.includes('insurance')) return `Each week, check the ${name} cover on ${chain} is still active.`;
  return `Each week, make one qualifying action on ${name} on ${chain}, such as a deposit, a swap or a vote.`;
}

/** The points or rewards check, by category. */
function pointsActionFor(p: SnapshotProtocol, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Before you withdraw, open the ${name} points page for ${chain} lending and claim only from the link it publishes.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Before you withdraw, open the ${name} LP points page on ${chain} and claim only from the link it publishes.`;
  if (c.includes('bridge')) return `Before you withdraw, open the ${name} volume page for ${chain} and claim only from the link it publishes.`;
  if (c.includes('staking') || c.includes('restak')) return `Before you withdraw, open the ${name} staking rewards page on ${chain} and claim only from the link it publishes.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Before you withdraw, open the ${name} trading rewards page on ${chain} and claim only from the link it publishes.`;
  if (c.includes('prediction')) return `Before you withdraw, open the ${name} markets page on ${chain} and claim only from the link it publishes.`;
  if (c.includes('curator') || c.includes('allocator')) return `Before you withdraw, open the ${name} vault rewards page on ${chain} and claim only from the link it publishes.`;
  if (c.includes('stable')) return `Before you withdraw, open the ${name} stable rewards page on ${chain} and claim only from the link it publishes.`;
  if (c.includes('rwa')) return `Before you withdraw, open the ${name} yield page on ${chain} and claim only from the link it publishes.`;
  if (c.includes('insurance')) return `Before you withdraw, open the ${name} cover page on ${chain} and claim only from the link it publishes.`;
  return `Before you withdraw, open the ${name} points or rewards page and claim only from the link it publishes.`;
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time. Every step names
 * the protocol, its main chain, its category action and its own capital and hold, so two
 * protocols in different categories or on different chains never share a plan word for word.
 * The plan is derived from the protocol's own record (category, chains, TVL, age), never
 * from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  const weekly = weeklyActionFor(p, capital, chain);
  const points = pointsActionFor(p, chain);
  const gas = capital >= 150 ? 8 : capital >= 100 ? 6 : 4;
  return [
    {
      text: `Open a fresh wallet for ${p.name} on ${chain}, fund it with $${capital} of USDC plus native gas for ${chain}, and keep its seed phrase offline.`,
      cost: `about $${gas} of gas for the first transaction`,
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${gas} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: weekly,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the ${p.name} position on ${chain} for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: points,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the ${chain} wallet, the dates and every ${p.name} transaction in a farm log, then unwind by reversing the position on ${p.name} and checking the ${chain} explorer.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}
