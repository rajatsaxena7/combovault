// Shared between client and server: types + constants for Stackwatch, the
// communal stacking tower.

// Shared coordinate space: both the server's physics resolution and the
// client's rendering use this same design-resolution width, so an x
// position means the same thing on both sides.
export const DESIGN_WIDTH = 720;
export const DESIGN_HEIGHT = 1280;

export const BLOCK_WIDTH = 100;
export const BLOCK_HEIGHT = 32;

// The tower topples if a block settles outside this horizontal band
// (centered on DESIGN_WIDTH / 2) or falls back down near the ground.
export const PLATFORM_HALF_WIDTH = 140;

// Shared between the server's physics simulation and the client's ground
// rendering, so both agree on where "the ground" is.
export const GROUND_Y = 1200;
export const GROUND_THICKNESS = 40;

export const MAX_MESSAGE_LENGTH = 60;

export const BLOCK_COLOR_PALETTE = [
  '#e6553f',
  '#f2a341',
  '#f2d94e',
  '#5fb85e',
  '#4ea8de',
  '#7c6fe0',
  '#e06fa8',
  '#a5a5a5',
] as const;
export type BlockColor = (typeof BLOCK_COLOR_PALETTE)[number];

export function isBlockColor(value: unknown): value is BlockColor {
  return typeof value === 'string' && BLOCK_COLOR_PALETTE.some((c) => c === value);
}

// Occasional special blocks, shown to the player before they drop so it
// feels like a daily surprise rather than a hidden mechanic.
export const BLOCK_TYPES = ['normal', 'steady', 'golden'] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];

// "steady" blocks are wider and easier to balance; "golden" blocks are
// normal-sized but worth double leaderboard credit if they land safely.
export const STEADY_WIDTH_MULTIPLIER = 1.6;

export function widthForBlockType(type: BlockType): number {
  return type === 'steady' ? BLOCK_WIDTH * STEADY_WIDTH_MULTIPLIER : BLOCK_WIDTH;
}

export function isBlockType(value: unknown): value is BlockType {
  return typeof value === 'string' && BLOCK_TYPES.some((t) => t === value);
}

// Cosmetic-only decoration tiers unlocked as the shared tower gets taller.
export const MILESTONE_THRESHOLDS = [10, 25, 50, 100] as const;

export function getMilestoneTier(height: number): number {
  let tier = 0;
  for (const threshold of MILESTONE_THRESHOLDS) {
    if (height >= threshold) tier++;
  }
  return tier;
}

// Mod-configurable via the app's install settings (see devvit.json). Governs
// how forgiving the physics simulation is when a block lands off-center.
export const TOWER_DIFFICULTIES = ['relaxed', 'normal', 'strict'] as const;
export type TowerDifficulty = (typeof TOWER_DIFFICULTIES)[number];

export function isTowerDifficulty(value: unknown): value is TowerDifficulty {
  return typeof value === 'string' && TOWER_DIFFICULTIES.some((d) => d === value);
}

export const DIFFICULTY_LABELS: Record<TowerDifficulty, string> = {
  relaxed: 'Relaxed',
  normal: 'Normal',
  strict: 'Strict',
};

export type Block = {
  x: number;
  y: number;
  angle: number; // degrees
  color: BlockColor;
  type: BlockType;
  message?: string;
  author: string;
};

export type TowerState = {
  type: 'towerState';
  blocks: Block[];
  heightCount: number;
  startedAt: string;
  recordHeight: number;
  recordDate?: string;
  streakDays: number;
  totalTowersBuilt: number;
  hasDroppedToday: boolean;
  // What type of block the requesting user would drop right now, so the UI
  // can build anticipation before they commit to it.
  nextBlockType: BlockType;
  difficulty: TowerDifficulty;
};

export type DropRequest = {
  x: number;
  color: BlockColor;
  message?: string;
};

export type DropResponse = {
  type: 'dropResult';
  toppled: boolean;
  towerState: TowerState;
  message: string;
};

export type ContributorInfo = {
  username: string;
  avatarUrl?: string;
};

export type HallOfFameEntry = {
  startedAt: string;
  endedAt: string;
  height: number;
  toppledBy?: string;
  // A snapshot of the tower at its peak (just before the collapsing drop),
  // so the Hall of Fame can render what it actually looked like.
  blocks: Block[];
  contributors: ContributorInfo[];
};

export type HallOfFameResponse = {
  type: 'hallOfFame';
  entries: HallOfFameEntry[];
};

export type LeaderboardEntry = {
  username: string;
  totalBlocksPlaced: number;
};

export type LeaderboardResponse = {
  type: 'leaderboard';
  entries: LeaderboardEntry[];
};

const BUILDER_TITLES: readonly { threshold: number; title: string }[] = [
  { threshold: 50, title: 'Master Builder' },
  { threshold: 20, title: 'Architect' },
  { threshold: 5, title: 'Builder' },
  { threshold: 1, title: 'Apprentice' },
];

export function getBuilderTitle(totalBlocksPlaced: number): string {
  const match = BUILDER_TITLES.find((tier) => totalBlocksPlaced >= tier.threshold);
  return match ? match.title : 'Newcomer';
}

export type MyStatsResponse = {
  type: 'myStats';
  totalBlocksPlaced: number;
  goldenBlocksPlaced: number;
  title: string;
};
