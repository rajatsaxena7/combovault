import { reddit, redis } from '@devvit/web/server';

const MAIN_POST_ID_KEY = 'tower:mainPostId';

export const createPost = async () => {
  const post = await reddit.submitCustomPost({
    title: 'Stackwatch — help build the community tower',
  });
  await redis.set(MAIN_POST_ID_KEY, post.id);
  return post;
};

/** The single persistent post the whole game lives on. Scheduler jobs run
 * without a request-bound context.postId, so they look this up instead. */
export async function getMainPostId(): Promise<string | undefined> {
  return redis.get(MAIN_POST_ID_KEY);
}

export async function setMainPostId(postId: string): Promise<void> {
  await redis.set(MAIN_POST_ID_KEY, postId);
}
