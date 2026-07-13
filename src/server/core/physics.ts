import Matter from 'matter-js';
import {
  DESIGN_WIDTH,
  BLOCK_HEIGHT,
  PLATFORM_HALF_WIDTH,
  GROUND_Y,
  GROUND_THICKNESS,
  widthForBlockType,
  type Block,
  type BlockColor,
  type BlockType,
  type TowerDifficulty,
} from '../../shared/tower';

const { Engine, Bodies, Composite } = Matter;

const SETTLE_STEPS = 180;
const STEP_MS = 1000 / 60;

// Mod-configurable via the "Tower Difficulty" install setting. Each tier
// controls how much tilt/shift a block can have after settling before the
// stack is declared toppled, plus extra horizontal tolerance for where the
// new block itself can land. "normal" is deliberately forgiving - a block
// that's merely a bit off-center should wobble, not instantly end the tower.
const DIFFICULTY_CONFIG: Record<
  TowerDifficulty,
  { toppleAngleDegrees: number; toppleShiftPx: number; extraTolerancePx: number }
> = {
  relaxed: { toppleAngleDegrees: 45, toppleShiftPx: 110, extraTolerancePx: 60 },
  normal: { toppleAngleDegrees: 38, toppleShiftPx: 85, extraTolerancePx: 30 },
  strict: { toppleAngleDegrees: 26, toppleShiftPx: 50, extraTolerancePx: 0 },
};

export type DropInput = {
  x: number;
  color: BlockColor;
  type: BlockType;
  message?: string;
  author: string;
};

export type SimulationResult = {
  blocks: Block[];
  toppled: boolean;
};

function degreesToRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

function radiansToDegrees(rad: number): number {
  return (rad * 180) / Math.PI;
}

/** Recreates the tower's already-settled blocks as dynamic bodies at their
 * stored resting positions, drops the new block on top of them, and steps
 * physics forward until things settle. The server is the sole physics
 * authority - the client never simulates, it only renders whatever this
 * function returns. */
export function simulateDrop(
  existingBlocks: Block[],
  drop: DropInput,
  difficulty: TowerDifficulty = 'normal'
): SimulationResult {
  const { toppleAngleDegrees, toppleShiftPx, extraTolerancePx } = DIFFICULTY_CONFIG[difficulty];
  const engine = Engine.create();

  const ground = Bodies.rectangle(
    DESIGN_WIDTH / 2,
    GROUND_Y + GROUND_THICKNESS / 2,
    PLATFORM_HALF_WIDTH * 2,
    GROUND_THICKNESS,
    { isStatic: true }
  );
  Composite.add(engine.world, ground);

  const bodyOptions = { friction: 0.8, frictionStatic: 1, restitution: 0.02 };

  const existingBodies = existingBlocks.map((block) =>
    Bodies.rectangle(block.x, block.y, widthForBlockType(block.type), BLOCK_HEIGHT, {
      ...bodyOptions,
      angle: degreesToRadians(block.angle),
    })
  );
  existingBodies.forEach((body) => Composite.add(engine.world, body));

  const topY = existingBlocks.length > 0 ? Math.min(...existingBlocks.map((b) => b.y)) : GROUND_Y;
  const dropStartY = topY - 220;
  const newBlockWidth = widthForBlockType(drop.type);
  const newBody = Bodies.rectangle(drop.x, dropStartY, newBlockWidth, BLOCK_HEIGHT, bodyOptions);
  Composite.add(engine.world, newBody);

  for (let i = 0; i < SETTLE_STEPS; i++) {
    Engine.update(engine, STEP_MS);
  }

  const center = DESIGN_WIDTH / 2;
  let toppled = false;

  // Any block resting at or below the ground surface has either missed the
  // platform entirely (fell through the gap beyond its edge) or fallen off
  // the stack - the most reliable single "something fell" signal.
  const hasFallen = (y: number) => y >= GROUND_Y;

  existingBlocks.forEach((original, i) => {
    const settled = existingBodies[i]!;
    if (Math.abs(settled.position.x - original.x) > toppleShiftPx) toppled = true;
    if (Math.abs(radiansToDegrees(settled.angle)) > toppleAngleDegrees) toppled = true;
    if (hasFallen(settled.position.y)) toppled = true;
  });
  if (Math.abs(radiansToDegrees(newBody.angle)) > toppleAngleDegrees) toppled = true;
  if (Math.abs(newBody.position.x - center) > PLATFORM_HALF_WIDTH + newBlockWidth + extraTolerancePx) {
    toppled = true;
  }
  if (hasFallen(newBody.position.y)) toppled = true;

  const blocks: Block[] = [
    ...existingBlocks.map((original, i) => {
      const settled = existingBodies[i]!;
      return {
        ...original,
        x: settled.position.x,
        y: settled.position.y,
        angle: radiansToDegrees(settled.angle),
      };
    }),
    {
      x: newBody.position.x,
      y: newBody.position.y,
      angle: radiansToDegrees(newBody.angle),
      color: drop.color,
      type: drop.type,
      message: drop.message,
      author: drop.author,
    },
  ];

  return { blocks, toppled };
}
