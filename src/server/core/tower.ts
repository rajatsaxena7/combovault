import { redis } from '@devvit/web/server';
import type {
  Block,
  BlockType,
  HallOfFameEntry,
  LeaderboardEntry,
  TowerDifficulty,
  TowerState,
} from '../../shared/tower';

const CURRENT_KEY = 'tower:current';
const SEASON_KEY = 'tower:season';
const userKey = (userId: string) => `tower:user:${userId}`;
const LEADERBOARD_KEY = 'tower:leaderboard';
const HALL_OF_FAME_KEY = 'tower:hallOfFame';

export type StoredTower = {
  blocks: Block[];
  startedAt: string;
};

/** A brand new, empty tower - used on first-ever boot and after a collapse. */
export function newTower(): StoredTower {
  return { blocks: [], startedAt: new Date().toISOString() };
}

export async function getCurrentTower(): Promise<StoredTower> {
  const raw = await redis.get(CURRENT_KEY);
  return raw ? (JSON.parse(raw) as StoredTower) : newTower();
}

export async function saveCurrentTower(tower: StoredTower): Promise<void> {
  await redis.set(CURRENT_KEY, JSON.stringify(tower));
}

export type SeasonStats = {
  recordHeight: number;
  recordDate?: string;
  totalTowersBuilt: number;
};

export async function getSeasonStats(): Promise<SeasonStats> {
  const raw = await redis.hGetAll(SEASON_KEY);
  return {
    recordHeight: Number(raw.recordHeight ?? 0),
    recordDate: raw.recordDate || undefined,
    totalTowersBuilt: Number(raw.totalTowersBuilt ?? 0),
  };
}

export async function saveSeasonStats(stats: SeasonStats): Promise<void> {
  await redis.hSet(SEASON_KEY, {
    recordHeight: String(stats.recordHeight),
    recordDate: stats.recordDate ?? '',
    totalTowersBuilt: String(stats.totalTowersBuilt),
  });
}

export async function getUserLastDropDate(userId: string): Promise<string | undefined> {
  const raw = await redis.hGet(userKey(userId), 'lastDropDate');
  return raw || undefined;
}

/** Deterministic per (user, day) roll, seeded so the same user checking
 * state multiple times on the same day sees a consistent answer, and the
 * server can independently re-derive the same result at drop time. */
export function rollBlockType(userId: string, date: string): BlockType {
  const seed = `${userId}:${date}`;
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  const roll = (hash % 1000) / 1000;
  if (roll < 0.1) return 'golden';
  if (roll < 0.3) return 'steady';
  return 'normal';
}

export async function recordUserDrop(
  userId: string,
  username: string,
  date: string,
  creditAmount: number,
  isGolden: boolean
): Promise<void> {
  await redis.hSet(userKey(userId), { lastDropDate: date });
  const total = await redis.hIncrBy(userKey(userId), 'totalBlocksPlaced', creditAmount);
  if (isGolden) {
    await redis.hIncrBy(userKey(userId), 'goldenBlocksPlaced', 1);
  }
  await redis.zAdd(LEADERBOARD_KEY, { member: username, score: total });
}

export async function getUserStats(
  userId: string
): Promise<{ totalBlocksPlaced: number; goldenBlocksPlaced: number }> {
  const raw = await redis.hGetAll(userKey(userId));
  return {
    totalBlocksPlaced: Number(raw.totalBlocksPlaced ?? 0),
    goldenBlocksPlaced: Number(raw.goldenBlocksPlaced ?? 0),
  };
}

export async function getLeaderboard(limit = 10): Promise<LeaderboardEntry[]> {
  const entries = await redis.zRange(LEADERBOARD_KEY, 0, limit - 1, { by: 'rank', reverse: true });
  return entries.map((e) => ({ username: e.member, totalBlocksPlaced: e.score }));
}

export async function addHallOfFameEntry(entry: HallOfFameEntry): Promise<void> {
  await redis.hSet(HALL_OF_FAME_KEY, { [entry.endedAt]: JSON.stringify(entry) });
}

export async function getHallOfFame(limit = 10): Promise<HallOfFameEntry[]> {
  const raw = await redis.hGetAll(HALL_OF_FAME_KEY);
  const entries = Object.values(raw).map((v) => JSON.parse(v) as HallOfFameEntry);
  entries.sort((a, b) => new Date(b.endedAt).getTime() - new Date(a.endedAt).getTime());
  return entries.slice(0, limit);
}

export function toClientState(
  stored: StoredTower,
  season: SeasonStats,
  hasDroppedToday: boolean,
  nextBlockType: BlockType,
  difficulty: TowerDifficulty
): TowerState {
  const ageMs = Date.now() - new Date(stored.startedAt).getTime();
  const streakDays = Math.max(0, Math.floor(ageMs / (1000 * 60 * 60 * 24)));

  return {
    type: 'towerState',
    blocks: stored.blocks,
    heightCount: stored.blocks.length,
    startedAt: stored.startedAt,
    recordHeight: season.recordHeight,
    difficulty,
    recordDate: season.recordDate,
    streakDays,
    totalTowersBuilt: season.totalTowersBuilt,
    hasDroppedToday,
    nextBlockType,
  };
}

