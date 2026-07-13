// Reddit "thing" IDs are branded template-literal types. Redis only ever
// gives us plain strings back, so these guards re-narrow them at the
// boundary instead of asserting with `as`.

export type PostId = `t3_${string}`;
export type CommentId = `t1_${string}`;

export function isPostId(id: string): id is PostId {
  return id.startsWith('t3_');
}

export function isCommentId(id: string): id is CommentId {
  return id.startsWith('t1_');
}
