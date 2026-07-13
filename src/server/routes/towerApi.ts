import { Hono } from 'hono';
import { context, reddit, settings } from '@devvit/web/server';
import {
  DESIGN_WIDTH,
  BLOCK_WIDTH,
  MAX_MESSAGE_LENGTH,
  MILESTONE_THRESHOLDS,
  isBlockColor,
  isTowerDifficulty,
  getBuilderTitle,
  type Block,
  type ContributorInfo,
  type DropResponse,
  type HallOfFameResponse,
  type LeaderboardResponse,
  type MyStatsResponse,
  type TowerDifficulty,
  type TowerState,
} from '../../shared/tower';
import { simulateDrop } from '../core/physics';
import { getMainPostId, setMainPostId } from '../core/post';
import { isPostId, type PostId } from '../core/ids';
import {
  getCurrentTower,
  saveCurrentTower,
  getSeasonStats,
  saveSeasonStats,
  getUserLastDropDate,
  recordUserDrop,
  getLeaderboard,
  getHallOfFame,
  addHallOfFameEntry,
  newTower,
  toClientState,
  rollBlockType,
  getUserStats,
} from '../core/tower';

export const towerApi = new Hono();

// TEMP: lets a single test account drop repeatedly to exercise the full
// build/topple loop while manually testing on a low-traffic subreddit.
// Set back to false before real judging so the one-block-per-day rule holds.
const ALLOW_UNLIMITED_TESTING_DROPS = true;

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

async function getDifficulty(): Promise<TowerDifficulty> {
  const raw = await settings.get('towerDifficulty');
  return isTowerDifficulty(raw) ? raw : 'normal';
}

/** The single persistent post the game lives on. Self-heals if the stored
 * ID is missing/invalid by adopting whichever post this request came from. */
async function resolvePostId(): Promise<PostId | undefined> {
  const rawPostId = await getMainPostId();
  if (rawPostId && isPostId(rawPostId)) return rawPostId;
  if (context.postId) {
    await setMainPostId(context.postId);
    return context.postId;
  }
  return undefined;
}

function crossedMilestone(before: number, after: number): number | undefined {
  return MILESTONE_THRESHOLDS.find((threshold) => before < threshold && after >= threshold);
}

async function getContributors(blocks: Block[], extraUsername?: string): Promise<ContributorInfo[]> {
  const usernames = [...new Set([...blocks.map((b) => b.author), ...(extraUsername ? [extraUsername] : [])])];
  return Promise.all(
    usernames.map(async (username) => {
      try {
        const avatarUrl = await reddit.getSnoovatarUrl(username);
        return { username, avatarUrl };
      } catch (error) {
        console.error(`Failed to fetch snoovatar for u/${username}`, error);
        return { username };
      }
    })
  );
}

towerApi.get('/state', async (c) => {
  const tower = await getCurrentTower();
  const season = await getSeasonStats();
  const userId = context.userId;
  const date = todayUtc();
  const lastDropDate = userId ? await getUserLastDropDate(userId) : undefined;
  const hasDroppedToday = lastDropDate === date && !ALLOW_UNLIMITED_TESTING_DROPS;
  const nextBlockType = userId ? rollBlockType(userId, date) : 'normal';
  const difficulty = await getDifficulty();

  const state: TowerState = toClientState(tower, season, hasDroppedToday, nextBlockType, difficulty);
  return c.json(state, 200);
});

towerApi.post('/drop', async (c) => {
  const userId = context.userId;
  const username = context.username;
  if (!userId || !username) {
    return c.json({ status: 'error', message: 'Must be logged in to play' }, 401);
  }

  const date = todayUtc();
  const lastDropDate = await getUserLastDropDate(userId);
  if (lastDropDate === date && !ALLOW_UNLIMITED_TESTING_DROPS) {
    return c.json({ status: 'error', message: 'You already placed a block today' }, 400);
  }

  const body = await c.req.json<{ x?: unknown; color?: unknown; message?: unknown }>();
  const x = typeof body.x === 'number' ? body.x : DESIGN_WIDTH / 2;
  const clampedX = Math.min(DESIGN_WIDTH - BLOCK_WIDTH / 2, Math.max(BLOCK_WIDTH / 2, x));
  const color = body.color;
  if (!isBlockColor(color)) {
    return c.json({ status: 'error', message: 'Invalid color' }, 400);
  }
  const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
  const message = rawMessage.slice(0, MAX_MESSAGE_LENGTH) || undefined;

  // Re-derive independently rather than trusting a client-supplied type, so
  // a player can't just claim "golden" for the bonus credit.
  const blockType = rollBlockType(userId, date);
  const difficulty = await getDifficulty();

  const tower = await getCurrentTower();
  const heightBeforeDrop = tower.blocks.length;
  const result = simulateDrop(
    tower.blocks,
    { x: clampedX, color, type: blockType, message, author: username },
    difficulty
  );

  const season = await getSeasonStats();
  let responseMessage: string;

  if (result.toppled) {
    const endedAt = new Date().toISOString();
    const contributors = await getContributors(tower.blocks, username);
    await addHallOfFameEntry({
      startedAt: tower.startedAt,
      endedAt,
      height: heightBeforeDrop,
      toppledBy: username,
      blocks: tower.blocks,
      contributors,
    });

    const newRecord = heightBeforeDrop > season.recordHeight;
    await saveSeasonStats({
      recordHeight: newRecord ? heightBeforeDrop : season.recordHeight,
      recordDate: newRecord ? endedAt : season.recordDate,
      totalTowersBuilt: season.totalTowersBuilt + 1,
    });

    await saveCurrentTower(newTower());
    responseMessage = `The tower fell! It stood ${heightBeforeDrop} blocks tall.`;

    const postId = await resolvePostId();
    if (postId) {
      try {
        await reddit.submitComment({
          id: postId,
          text: `**The tower fell!** u/${username}'s block brought it down after reaching **${heightBeforeDrop} blocks** tall. A new tower begins now.`,
        });
      } catch (error) {
        console.error('Failed to post collapse comment', error);
      }
    }
  } else {
    const newHeight = result.blocks.length;
    const newRecord = newHeight > season.recordHeight;
    await saveCurrentTower({ blocks: result.blocks, startedAt: tower.startedAt });
    if (newRecord) {
      await saveSeasonStats({
        recordHeight: newHeight,
        recordDate: new Date().toISOString(),
        totalTowersBuilt: season.totalTowersBuilt,
      });
    }
    const specialPrefix = blockType === 'golden' ? '✨ Golden block! Double credit! ' : '';
    responseMessage = specialPrefix + (newRecord ? `New record! ${newHeight} blocks and counting.` : 'Block placed!');

    // Fresh comments push the post back up in the subreddit feed, which is
    // the main lever for getting new players to see the game at all - so
    // milestones are worth celebrating publicly, not just in the UI.
    const milestone = crossedMilestone(heightBeforeDrop, newHeight);
    if (milestone !== undefined) {
      const postId = await resolvePostId();
      if (postId) {
        try {
          await reddit.submitComment({
            id: postId,
            text: `🎉 **The tower just reached ${milestone} blocks!** u/${username} placed the milestone block. Keep it going!`,
          });
        } catch (error) {
          console.error('Failed to post milestone comment', error);
        }
      }
    }
  }

  const isGolden = blockType === 'golden';
  const creditAmount = isGolden && !result.toppled ? 2 : 1;
  await recordUserDrop(userId, username, date, creditAmount, isGolden);

  const finalTower = await getCurrentTower();
  const finalSeason = await getSeasonStats();
  const response: DropResponse = {
    type: 'dropResult',
    toppled: result.toppled,
    towerState: toClientState(
      finalTower,
      finalSeason,
      !ALLOW_UNLIMITED_TESTING_DROPS,
      rollBlockType(userId, date),
      difficulty
    ),
    message: responseMessage,
  };
  return c.json(response, 200);
});

towerApi.get('/my-stats', async (c) => {
  const userId = context.userId;
  if (!userId) {
    return c.json({ status: 'error', message: 'Must be logged in' }, 401);
  }
  const stats = await getUserStats(userId);
  const response: MyStatsResponse = {
    type: 'myStats',
    totalBlocksPlaced: stats.totalBlocksPlaced,
    goldenBlocksPlaced: stats.goldenBlocksPlaced,
    title: getBuilderTitle(stats.totalBlocksPlaced),
  };
  return c.json(response, 200);
});

towerApi.get('/leaderboard', async (c) => {
  const entries = await getLeaderboard(10);
  const response: LeaderboardResponse = { type: 'leaderboard', entries };
  return c.json(response, 200);
});

towerApi.get('/hall-of-fame', async (c) => {
  const entries = await getHallOfFame(10);
  const response: HallOfFameResponse = { type: 'hallOfFame', entries };
  return c.json(response, 200);
});
