import * as Phaser from 'phaser';
import { Scene, GameObjects } from 'phaser';
import { showForm, showToast } from '@devvit/web/client';
import { fetchTowerState, dropBlock, fetchLeaderboard, fetchHallOfFame, fetchMyStats } from '../towerClient';
import {
  DESIGN_WIDTH,
  DESIGN_HEIGHT,
  BLOCK_WIDTH,
  BLOCK_HEIGHT,
  PLATFORM_HALF_WIDTH,
  GROUND_Y,
  GROUND_THICKNESS,
  MAX_MESSAGE_LENGTH,
  BLOCK_COLOR_PALETTE,
  isBlockColor,
  widthForBlockType,
  getMilestoneTier,
  DIFFICULTY_LABELS,
  MILESTONE_THRESHOLDS,
  type TowerState,
  type Block,
  type BlockColor,
  type BlockType,
  type HallOfFameEntry,
  type ContributorInfo,
  type MyStatsResponse,
} from '../../shared/tower';

const CENTER_X = DESIGN_WIDTH / 2;
const POLL_INTERVAL_MS = 15000;
const INDICATOR_LEFT = CENTER_X - PLATFORM_HALF_WIDTH - 40;
const INDICATOR_RIGHT = CENTER_X + PLATFORM_HALF_WIDTH + 40;

const COLOR_LABELS: Record<BlockColor, string> = {
  '#e6553f': 'Red',
  '#f2a341': 'Orange',
  '#f2d94e': 'Yellow',
  '#5fb85e': 'Green',
  '#4ea8de': 'Blue',
  '#7c6fe0': 'Purple',
  '#e06fa8': 'Pink',
  '#a5a5a5': 'Gray',
};

function hexToNumber(hex: string): number {
  return parseInt(hex.replace('#', ''), 16);
}

export class Game extends Scene {
  private towerState: TowerState | null = null;
  private blockSprites: GameObjects.Rectangle[] = [];
  private pendingColor: BlockColor | null = null;
  private pendingMessage: string | undefined = undefined;
  private pendingType: BlockType = 'normal';
  private isDropInFlight = false;
  private milestoneObjects: GameObjects.GameObject[] = [];
  private milestoneTier = -1;
  private fireworkTimer: Phaser.Time.TimerEvent | undefined = undefined;

  private statsText!: GameObjects.Text;
  private urgencyText!: GameObjects.Text;
  private leaderboardText!: GameObjects.Text;
  private actionButton!: GameObjects.Text;
  private hintText!: GameObjects.Text;
  private infoBubble!: GameObjects.Text;
  private modalOverlay!: GameObjects.Rectangle;
  private modalTitleText!: GameObjects.Text;
  private modalCloseButton!: GameObjects.Text;
  private hallOfFameEntries: HallOfFameEntry[] = [];
  private hallOfFameListObjects: GameObjects.GameObject[] = [];
  private hallOfFameDetailObjects: GameObjects.GameObject[] = [];
  private myStatsObjects: GameObjects.GameObject[] = [];
  private loadedAvatarUsernames = new Set<string>();

  private indicator: GameObjects.Rectangle | undefined = undefined;
  private indicatorTween: Phaser.Tweens.Tween | undefined = undefined;

  constructor() {
    super('Game');
  }

  init(): void {
    this.towerState = null;
    this.blockSprites = [];
    this.pendingColor = null;
    this.pendingMessage = undefined;
    this.isDropInFlight = false;
  }

  create(): void {
    this.cameras.main.setBackgroundColor(0x1c2541);

    this.add
      .rectangle(CENTER_X, GROUND_Y + GROUND_THICKNESS / 2, PLATFORM_HALF_WIDTH * 2, GROUND_THICKNESS, 0x3a4a6b)
      .setStrokeStyle(2, 0x0d1321);

    this.add
      .text(CENTER_X, 40, 'STACKWATCH', {
        fontFamily: 'Arial Black',
        fontSize: 40,
        color: '#ffd700',
        stroke: '#000000',
        strokeThickness: 7,
      })
      .setOrigin(0.5)
      .setScrollFactor(0);

    this.statsText = this.add
      .text(CENTER_X, 90, '', {
        fontFamily: 'Arial',
        fontSize: 18,
        color: '#ffffff',
        align: 'center',
      })
      .setOrigin(0.5)
      .setScrollFactor(0);

    this.urgencyText = this.add
      .text(CENTER_X, 128, '', {
        fontFamily: 'Arial Black',
        fontSize: 15,
        color: '#ff9944',
        align: 'center',
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setVisible(false);

    this.add
      .text(DESIGN_WIDTH - 20, 130, '🏆 Top Builders', {
        fontFamily: 'Arial Black',
        fontSize: 15,
        color: '#ffd700',
      })
      .setOrigin(1, 0)
      .setScrollFactor(0);
    this.leaderboardText = this.add
      .text(DESIGN_WIDTH - 20, 155, 'Loading…', {
        fontFamily: 'Arial',
        fontSize: 13,
        color: '#dddddd',
        align: 'right',
        lineSpacing: 5,
      })
      .setOrigin(1, 0)
      .setScrollFactor(0);

    const hallOfFameButton = this.add
      .text(DESIGN_WIDTH - 20, 260, '🏛 Hall of Fame', {
        fontFamily: 'Arial',
        fontSize: 13,
        color: '#8888ff',
      })
      .setOrigin(1, 0)
      .setScrollFactor(0)
      .setInteractive({ useHandCursor: true })
      .on('pointerover', () => hallOfFameButton.setColor('#aaaaff'))
      .on('pointerout', () => hallOfFameButton.setColor('#8888ff'))
      .on('pointerdown', () => void this.toggleHallOfFame());

    const myStatsButton = this.add
      .text(DESIGN_WIDTH - 20, 285, '📊 My Stats', {
        fontFamily: 'Arial',
        fontSize: 13,
        color: '#8888ff',
      })
      .setOrigin(1, 0)
      .setScrollFactor(0)
      .setInteractive({ useHandCursor: true })
      .on('pointerover', () => myStatsButton.setColor('#aaaaff'))
      .on('pointerout', () => myStatsButton.setColor('#8888ff'))
      .on('pointerdown', () => void this.toggleMyStats());

    const overlayTop = DESIGN_HEIGHT / 2 - 280;
    this.modalOverlay = this.add
      .rectangle(CENTER_X, DESIGN_HEIGHT / 2, DESIGN_WIDTH - 60, 560, 0x000000, 0.92)
      .setStrokeStyle(2, 0xffd700)
      .setScrollFactor(0)
      .setDepth(100)
      .setVisible(false);

    this.modalTitleText = this.add
      .text(CENTER_X, overlayTop + 30, 'Hall of Fame', {
        fontFamily: 'Arial Black',
        fontSize: 20,
        color: '#ffd700',
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(101)
      .setVisible(false);

    this.modalCloseButton = this.add
      .text(CENTER_X + 300, overlayTop + 20, '✕', {
        fontFamily: 'Arial Black',
        fontSize: 22,
        color: '#ffffff',
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(101)
      .setVisible(false)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => this.hideModal());

    this.actionButton = this.add
      .text(CENTER_X, DESIGN_HEIGHT - 160, 'Place Today’s Block', {
        fontFamily: 'Arial Black',
        fontSize: 24,
        color: '#000000',
        backgroundColor: '#ffd700',
        padding: { x: 22, y: 12 },
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setInteractive({ useHandCursor: true })
      .on('pointerover', () => this.actionButton.setStyle({ backgroundColor: '#ffe680' }))
      .on('pointerout', () => this.actionButton.setStyle({ backgroundColor: '#ffd700' }))
      .on('pointerdown', () => void this.openCustomizeForm());

    this.hintText = this.add
      .text(CENTER_X, DESIGN_HEIGHT - 110, '', {
        fontFamily: 'Arial',
        fontSize: 15,
        color: '#aaaaaa',
        align: 'center',
        wordWrap: { width: 640 },
      })
      .setOrigin(0.5)
      .setScrollFactor(0);

    this.infoBubble = this.add
      .text(0, 0, '', {
        fontFamily: 'Arial',
        fontSize: 13,
        color: '#ffffff',
        backgroundColor: '#000000cc',
        padding: { x: 8, y: 5 },
        align: 'center',
        wordWrap: { width: 220 },
      })
      .setOrigin(0.5, 1)
      .setVisible(false)
      .setDepth(100);

    this.time.addEvent({ delay: POLL_INTERVAL_MS, loop: true, callback: () => void this.loadState() });
    this.time.addEvent({ delay: POLL_INTERVAL_MS, loop: true, callback: () => void this.loadLeaderboard() });

    void this.loadState();
    void this.loadLeaderboard();
  }

  private async toggleHallOfFame(): Promise<void> {
    if (this.modalOverlay.visible) {
      this.hideModal();
      return;
    }
    try {
      const board = await fetchHallOfFame();
      this.hallOfFameEntries = board.entries;
      this.modalOverlay.setVisible(true);
      this.modalCloseButton.setVisible(true);
      this.showHallOfFameList();
    } catch (error) {
      console.error('Failed to load hall of fame', error);
    }
  }

  private hideModal(): void {
    this.modalOverlay.setVisible(false);
    this.modalTitleText.setVisible(false);
    this.modalCloseButton.setVisible(false);
    this.clearHallOfFameListObjects();
    this.clearHallOfFameDetailObjects();
    this.clearMyStatsObjects();
  }

  private async toggleMyStats(): Promise<void> {
    if (this.modalOverlay.visible) {
      this.hideModal();
      return;
    }
    try {
      const stats = await fetchMyStats();
      this.modalOverlay.setVisible(true);
      this.modalCloseButton.setVisible(true);
      this.showMyStats(stats);
    } catch (error) {
      console.error('Failed to load my stats', error);
    }
  }

  private showMyStats(stats: MyStatsResponse): void {
    this.clearHallOfFameListObjects();
    this.clearHallOfFameDetailObjects();
    this.clearMyStatsObjects();
    this.modalTitleText.setText('My Stats').setVisible(true);

    const centerY = DESIGN_HEIGHT / 2;
    const titleBadge = this.add
      .text(CENTER_X, centerY - 140, stats.title, {
        fontFamily: 'Arial Black',
        fontSize: 26,
        color: '#ffd700',
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(101);

    const totalText = this.add
      .text(CENTER_X, centerY - 60, `${stats.totalBlocksPlaced}`, {
        fontFamily: 'Arial Black',
        fontSize: 48,
        color: '#ffffff',
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(101);
    const totalLabel = this.add
      .text(CENTER_X, centerY - 10, 'blocks placed lifetime', {
        fontFamily: 'Arial',
        fontSize: 14,
        color: '#aaaaaa',
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(101);

    const goldenText = this.add
      .text(CENTER_X, centerY + 60, `✨ ${stats.goldenBlocksPlaced} golden block${stats.goldenBlocksPlaced === 1 ? '' : 's'} placed`, {
        fontFamily: 'Arial',
        fontSize: 16,
        color: '#ffd700',
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(101);

    this.myStatsObjects = [titleBadge, totalText, totalLabel, goldenText];
  }

  private clearMyStatsObjects(): void {
    this.myStatsObjects.forEach((obj) => obj.destroy());
    this.myStatsObjects = [];
  }

  private clearHallOfFameListObjects(): void {
    this.hallOfFameListObjects.forEach((obj) => obj.destroy());
    this.hallOfFameListObjects = [];
  }

  private clearHallOfFameDetailObjects(): void {
    this.hallOfFameDetailObjects.forEach((obj) => obj.destroy());
    this.hallOfFameDetailObjects = [];
  }

  private showHallOfFameList(): void {
    this.clearHallOfFameDetailObjects();
    this.clearHallOfFameListObjects();
    this.modalTitleText.setText('Hall of Fame').setVisible(true);

    const overlayTop = DESIGN_HEIGHT / 2 - 280;
    if (this.hallOfFameEntries.length === 0) {
      const empty = this.add
        .text(CENTER_X, DESIGN_HEIGHT / 2, 'No towers have fallen yet.', {
          fontFamily: 'Arial',
          fontSize: 15,
          color: '#cccccc',
        })
        .setOrigin(0.5)
        .setScrollFactor(0)
        .setDepth(101);
      this.hallOfFameListObjects.push(empty);
      return;
    }

    this.hallOfFameEntries.forEach((entry, i) => {
      const y = overlayTop + 80 + i * 44;
      const row = this.add
        .rectangle(CENTER_X, y, DESIGN_WIDTH - 100, 36, 0x2a2050, 0.6)
        .setScrollFactor(0)
        .setDepth(101)
        .setInteractive({ useHandCursor: true })
        .on('pointerover', () => row.setFillStyle(0x3a3070, 0.8))
        .on('pointerout', () => row.setFillStyle(0x2a2050, 0.6))
        .on('pointerdown', () => this.showHallOfFameDetail(entry));

      const label = this.add
        .text(
          CENTER_X,
          y,
          `${entry.height} blocks — fell ${new Date(entry.endedAt).toLocaleDateString()}` +
            (entry.toppledBy ? ` (u/${entry.toppledBy})` : ''),
          { fontFamily: 'Arial', fontSize: 14, color: '#ffffff' }
        )
        .setOrigin(0.5)
        .setScrollFactor(0)
        .setDepth(102);

      this.hallOfFameListObjects.push(row, label);
    });
  }

  private showHallOfFameDetail(entry: HallOfFameEntry): void {
    this.clearHallOfFameListObjects();
    this.clearHallOfFameDetailObjects();
    this.modalTitleText.setText(`${entry.height} blocks tall`).setVisible(true);

    const overlayTop = DESIGN_HEIGHT / 2 - 280;
    const overlayBottom = DESIGN_HEIGHT / 2 + 280;

    const backButton = this.add
      .text(CENTER_X - 300, overlayTop + 20, '← Back', {
        fontFamily: 'Arial',
        fontSize: 15,
        color: '#8888ff',
      })
      .setOrigin(0, 0.5)
      .setScrollFactor(0)
      .setDepth(101)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => this.showHallOfFameList());

    const subtitle = this.add
      .text(
        CENTER_X,
        overlayTop + 60,
        `Stood ${Math.max(1, Math.round((new Date(entry.endedAt).getTime() - new Date(entry.startedAt).getTime()) / 86400000))} day(s) — fell ${new Date(entry.endedAt).toLocaleDateString()}${entry.toppledBy ? ` (toppled by u/${entry.toppledBy})` : ''}`,
        { fontFamily: 'Arial', fontSize: 12, color: '#aaaaaa', wordWrap: { width: DESIGN_WIDTH - 140 } }
      )
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(101);

    const previewBoxX = CENTER_X - 300;
    const previewBoxY = overlayTop + 90;
    const previewBoxW = 220;
    const previewBoxH = overlayBottom - overlayTop - 140;
    const miniTowerObjects = this.renderMiniTower(entry.blocks, previewBoxX, previewBoxY, previewBoxW, previewBoxH);

    const contribTitle = this.add
      .text(CENTER_X - 60, overlayTop + 90, 'Builders', {
        fontFamily: 'Arial Black',
        fontSize: 14,
        color: '#ffd700',
      })
      .setScrollFactor(0)
      .setDepth(101);

    const contributorObjects: GameObjects.GameObject[] = [];
    const shown = entry.contributors.slice(0, 8);
    shown.forEach((contributor, i) => {
      contributorObjects.push(
        ...this.createContributorRow(CENTER_X - 60, overlayTop + 125 + i * 40, contributor)
      );
    });
    if (entry.contributors.length > shown.length) {
      contributorObjects.push(
        this.add
          .text(CENTER_X - 60, overlayTop + 125 + shown.length * 40, `+${entry.contributors.length - shown.length} more`, {
            fontFamily: 'Arial',
            fontSize: 12,
            color: '#888888',
          })
          .setScrollFactor(0)
          .setDepth(101)
      );
    }

    this.hallOfFameDetailObjects = [backButton, subtitle, contribTitle, ...miniTowerObjects, ...contributorObjects];
  }

  private renderMiniTower(blocks: Block[], boxX: number, boxY: number, boxW: number, boxH: number): GameObjects.GameObject[] {
    const objects: GameObjects.GameObject[] = [];
    const frame = this.add
      .rectangle(boxX + boxW / 2, boxY + boxH / 2, boxW, boxH, 0x0d1321)
      .setStrokeStyle(1, 0x444466)
      .setScrollFactor(0)
      .setDepth(101);
    objects.push(frame);

    if (blocks.length === 0) return objects;

    const minY = Math.min(...blocks.map((b) => b.y));
    const span = Math.max(1, GROUND_Y - minY + BLOCK_HEIGHT * 2);
    const scale = Math.min(boxW / (PLATFORM_HALF_WIDTH * 2 + BLOCK_WIDTH), boxH / span);
    const baseY = boxY + boxH - 10;

    blocks.forEach((block) => {
      const px = boxX + boxW / 2 + (block.x - CENTER_X) * scale;
      const py = baseY - (GROUND_Y - block.y) * scale;
      const rect = this.add
        .rectangle(px, py, widthForBlockType(block.type) * scale, BLOCK_HEIGHT * scale, hexToNumber(block.color))
        .setStrokeStyle(1, block.type === 'golden' ? 0xffd700 : 0x000000, block.type === 'golden' ? 1 : 0.4)
        .setAngle(block.angle)
        .setScrollFactor(0)
        .setDepth(102);
      objects.push(rect);
    });

    return objects;
  }

  private createContributorRow(x: number, y: number, contributor: ContributorInfo): GameObjects.GameObject[] {
    const objects: GameObjects.GameObject[] = [];
    const avatarSize = 28;

    const placeholder = this.add
      .circle(x + avatarSize / 2, y + avatarSize / 2, avatarSize / 2, 0x555577)
      .setScrollFactor(0)
      .setDepth(102);
    objects.push(placeholder);

    const nameText = this.add
      .text(x + avatarSize + 10, y + avatarSize / 2, `u/${contributor.username}`, {
        fontFamily: 'Arial',
        fontSize: 13,
        color: '#ffffff',
      })
      .setOrigin(0, 0.5)
      .setScrollFactor(0)
      .setDepth(102);
    objects.push(nameText);

    if (contributor.avatarUrl) {
      this.loadAvatar(contributor.username, contributor.avatarUrl, (key) => {
        if (!key || !placeholder.active) return;
        const image = this.add
          .image(x + avatarSize / 2, y + avatarSize / 2, key)
          .setDisplaySize(avatarSize, avatarSize)
          .setScrollFactor(0)
          .setDepth(103);
        this.hallOfFameDetailObjects.push(image);
      });
    }

    return objects;
  }

  private loadAvatar(username: string, url: string, onReady: (key: string | null) => void): void {
    const key = `avatar-${username}`;
    if (this.textures.exists(key)) {
      onReady(key);
      return;
    }
    if (this.loadedAvatarUsernames.has(username)) {
      // Already queued - the original request's callback will populate the texture.
      this.load.once(`filecomplete-image-${key}`, () => onReady(key));
      return;
    }
    this.loadedAvatarUsernames.add(username);
    this.load.crossOrigin = 'anonymous';
    this.load.image(key, url);
    this.load.once(`filecomplete-image-${key}`, () => onReady(key));
    this.load.once('loaderror', () => onReady(null));
    if (!this.load.isLoading()) this.load.start();
  }

  private async loadState(): Promise<void> {
    try {
      const state = await fetchTowerState();
      this.towerState = state;
      this.renderTower(true);
    } catch (error) {
      console.error('Failed to load tower state', error);
      this.statsText.setText('Failed to load the tower.');
    }
  }

  private async loadLeaderboard(): Promise<void> {
    try {
      const board = await fetchLeaderboard();
      this.leaderboardText.setText(
        board.entries.length
          ? board.entries
              .slice(0, 5)
              .map((entry, i) => `${i + 1}. u/${entry.username} — ${entry.totalBlocksPlaced}`)
              .join('\n')
          : 'No builders yet.'
      );
    } catch (error) {
      console.error('Failed to load leaderboard', error);
    }
  }

  private renderTower(animateCamera: boolean): void {
    const state = this.towerState;
    if (!state) return;

    this.blockSprites.forEach((sprite) => sprite.destroy());
    this.blockSprites = state.blocks.map((block) => this.createBlockSprite(block));
    this.updateMilestoneDecorations(state.heightCount);

    const recordLine =
      state.recordHeight > 0 ? `Record: ${state.recordHeight} blocks` : 'Record: —';
    this.statsText.setText(
      `Height: ${state.heightCount}  •  ${recordLine}  •  Standing ${state.streakDays} day${
        state.streakDays === 1 ? '' : 's'
      }\nDifficulty: ${DIFFICULTY_LABELS[state.difficulty]}`
    );
    this.updateUrgencyText(state.heightCount, state.recordHeight);

    if (state.hasDroppedToday) {
      this.actionButton.setVisible(false);
      this.hintText.setText("You've placed today's block. Come back tomorrow for the next one!");
    } else {
      this.actionButton.setVisible(true);
      if (state.nextBlockType === 'golden') {
        this.actionButton.setText('✨ Place Golden Block');
        this.hintText.setText("Today's block is GOLDEN — land it safely for double credit!");
      } else if (state.nextBlockType === 'steady') {
        this.actionButton.setText('📏 Place Steady Block');
        this.hintText.setText("Today's block is extra wide — an easier balance today.");
      } else {
        this.actionButton.setText("Place Today's Block");
        this.hintText.setText('One block per day. Aim carefully — the whole tower is at stake.');
      }
    }

    this.updateCameraFollow(animateCamera);
  }

  private createBlockSprite(block: Block): GameObjects.Rectangle {
    const width = widthForBlockType(block.type);
    const strokeColor = block.type === 'golden' ? 0xffd700 : 0x000000;
    const strokeWidth = block.type === 'golden' ? 4 : 2;
    const strokeAlpha = block.type === 'golden' ? 1 : 0.35;
    const sprite = this.add
      .rectangle(block.x, block.y, width, BLOCK_HEIGHT, hexToNumber(block.color))
      .setStrokeStyle(strokeWidth, strokeColor, strokeAlpha)
      .setAngle(block.angle)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => this.showInfoBubble(block));
    return sprite;
  }

  private showInfoBubble(block: Block): void {
    const typeTag = block.type === 'golden' ? ' ✨' : block.type === 'steady' ? ' 📏' : '';
    const label = (block.message ? `u/${block.author}: ${block.message}` : `u/${block.author}`) + typeTag;
    this.infoBubble.setText(label);
    this.infoBubble.setPosition(block.x, block.y - BLOCK_HEIGHT);
    this.infoBubble.setVisible(true);
    this.time.delayedCall(3000, () => this.infoBubble.setVisible(false));
  }

  private updateUrgencyText(height: number, recordHeight: number): void {
    const blocksToRecord = recordHeight > 0 && height < recordHeight ? recordHeight - height : undefined;
    const nextMilestone = MILESTONE_THRESHOLDS.find((t) => t > height);
    const blocksToMilestone = nextMilestone !== undefined ? nextMilestone - height : undefined;

    const URGENCY_THRESHOLD = 3;
    if (blocksToRecord !== undefined && blocksToRecord <= URGENCY_THRESHOLD) {
      this.urgencyText.setText(
        `🔥 ${blocksToRecord} more block${blocksToRecord === 1 ? '' : 's'} ties the all-time record!`
      );
      this.urgencyText.setVisible(true);
    } else if (blocksToMilestone !== undefined && blocksToMilestone <= URGENCY_THRESHOLD) {
      this.urgencyText.setText(
        `🔥 ${blocksToMilestone} more block${blocksToMilestone === 1 ? '' : 's'} unlocks the next milestone!`
      );
      this.urgencyText.setVisible(true);
    } else {
      this.urgencyText.setVisible(false);
    }
  }

  private updateMilestoneDecorations(height: number): void {
    const tier = getMilestoneTier(height);
    if (tier === this.milestoneTier) return;
    this.milestoneTier = tier;

    this.milestoneObjects.forEach((obj) => obj.destroy());
    this.milestoneObjects = [];
    this.fireworkTimer?.remove();
    this.fireworkTimer = undefined;

    const topY = this.currentTopY();

    if (tier >= 1) {
      // A little flag planted at the peak.
      const poleX = CENTER_X + PLATFORM_HALF_WIDTH * 0.4;
      const pole = this.add
        .rectangle(poleX, topY - 30, 3, 50, 0x8a6d3b)
        .setOrigin(0.5, 1);
      const flag = this.add
        .triangle(poleX + 1.5, topY - 78, 0, 0, 26, 8, 0, 16, 0xff4444)
        .setOrigin(0, 0.5);
      this.milestoneObjects.push(pole, flag);
    }

    if (tier >= 2) {
      // A little crowd gathered at the base to watch.
      for (let i = 0; i < 6; i++) {
        const x = CENTER_X - PLATFORM_HALF_WIDTH - 30 + i * 20 + (i % 2 === 0 ? -60 : 60);
        const dot = this.add.circle(x, GROUND_Y + GROUND_THICKNESS + 12, 6, 0xffffff, 0.85);
        this.tweens.add({
          targets: dot,
          y: dot.y - 4,
          duration: 500 + i * 60,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut',
        });
        this.milestoneObjects.push(dot);
      }
    }

    if (tier >= 3) {
      // A warm glow around the platform for a long-standing tower.
      const glow = this.add
        .rectangle(CENTER_X, GROUND_Y + GROUND_THICKNESS / 2, PLATFORM_HALF_WIDTH * 2.6, GROUND_THICKNESS * 2.2, 0xffd700, 0.25)
        .setDepth(-1);
      this.tweens.add({
        targets: glow,
        alpha: { from: 0.15, to: 0.4 },
        duration: 1400,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
      this.milestoneObjects.push(glow);
    }

    if (tier >= 4) {
      // Ambient fireworks for a truly towering achievement.
      this.fireworkTimer = this.time.addEvent({
        delay: 4000,
        loop: true,
        callback: () => {
          const x = CENTER_X + Phaser.Math.FloatBetween(-PLATFORM_HALF_WIDTH, PLATFORM_HALF_WIDTH);
          const y = this.currentTopY() - Phaser.Math.FloatBetween(60, 160);
          this.sparkleAt(x, y);
        },
      });
    }
  }

  private currentTopY(): number {
    const blocks = this.towerState?.blocks ?? [];
    return blocks.length > 0 ? Math.min(...blocks.map((b) => b.y)) : GROUND_Y;
  }

  private updateCameraFollow(animated: boolean): void {
    const targetY = this.currentTopY() + 260;
    if (animated) {
      this.cameras.main.pan(CENTER_X, targetY, 600, 'Sine.easeInOut');
    } else {
      this.cameras.main.centerOn(CENTER_X, targetY);
    }
  }

  private async openCustomizeForm(): Promise<void> {
    const result = await showForm({
      title: "Customize today's block",
      description: 'Pick a color and (optionally) leave a short message on your block.',
      acceptLabel: 'Continue',
      fields: [
        {
          type: 'select',
          name: 'color',
          label: 'Block color',
          required: true,
          options: BLOCK_COLOR_PALETTE.map((color) => ({ label: COLOR_LABELS[color], value: color })),
        },
        {
          type: 'string',
          name: 'message',
          label: `Message (optional, up to ${MAX_MESSAGE_LENGTH} characters)`,
          required: false,
        },
      ],
    });

    if (result.action === 'CANCELED') return;

    const color = result.values.color[0];
    if (!color || !isBlockColor(color)) {
      showToast('Something went wrong with your selection.');
      return;
    }

    this.pendingColor = color;
    this.pendingMessage = result.values.message?.slice(0, MAX_MESSAGE_LENGTH);
    this.pendingType = this.towerState?.nextBlockType ?? 'normal';
    this.startIndicator();
  }

  private startIndicator(): void {
    this.actionButton.setVisible(false);
    this.hintText.setText(
      this.pendingType === 'golden'
        ? '✨ Golden block! Tap to drop it carefully.'
        : this.pendingType === 'steady'
          ? '📏 Steady block — tap to drop it.'
          : 'Tap the swinging block to drop it!'
    );

    const y = this.currentTopY() - 150;
    const indicatorWidth = widthForBlockType(this.pendingType);
    const indicator = this.add
      .rectangle(CENTER_X, y, indicatorWidth, BLOCK_HEIGHT, hexToNumber(this.pendingColor ?? '#e6553f'))
      .setStrokeStyle(2, this.pendingType === 'golden' ? 0xffd700 : 0xffffff)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => void this.performDrop());
    this.indicator = indicator;

    this.indicatorTween = this.tweens.add({
      targets: indicator,
      x: { from: INDICATOR_LEFT, to: INDICATOR_RIGHT },
      duration: 1300,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    this.cameras.main.pan(CENTER_X, y + 260, 500, 'Sine.easeInOut');
  }

  private cleanupIndicator(): void {
    this.indicatorTween?.stop();
    this.indicator?.destroy();
    this.indicator = undefined;
    this.indicatorTween = undefined;
  }

  private async performDrop(): Promise<void> {
    if (this.isDropInFlight || !this.indicator || !this.pendingColor) return;
    this.isDropInFlight = true;

    const dropX = this.indicator.x;
    this.indicatorTween?.pause();
    this.hintText.setText('Dropping…');

    try {
      const response = await dropBlock({
        x: dropX,
        color: this.pendingColor,
        ...(this.pendingMessage !== undefined ? { message: this.pendingMessage } : {}),
      });

      if (response.toppled) {
        this.animateCollapse(response.message);
      } else {
        const placedBlock = response.towerState.blocks[response.towerState.blocks.length - 1];
        this.cleanupIndicator();
        this.towerState = response.towerState;
        this.renderTower(true);
        showToast(response.message);
        if (placedBlock?.type === 'golden') {
          this.sparkleAt(placedBlock.x, placedBlock.y);
        }
      }
    } catch (error) {
      console.error('Drop failed', error);
      showToast('Something went wrong. Try again.');
      this.indicatorTween?.resume();
    } finally {
      this.isDropInFlight = false;
      this.pendingColor = null;
      this.pendingMessage = undefined;
      this.pendingType = 'normal';
    }
  }

  private sparkleAt(x: number, y: number): void {
    for (let i = 0; i < 20; i++) {
      const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
      const speed = Phaser.Math.FloatBetween(40, 140);
      const particle = this.add.star(x, y, 5, 3, 6, 0xffd700);
      this.tweens.add({
        targets: particle,
        x: x + Math.cos(angle) * speed,
        y: y + Math.sin(angle) * speed,
        alpha: 0,
        scale: 0.3,
        duration: Phaser.Math.Between(500, 900),
        ease: 'Cubic.easeOut',
        onComplete: () => particle.destroy(),
      });
    }
  }

  private animateCollapse(message: string): void {
    this.cleanupIndicator();
    this.cameras.main.shake(400, 0.02);

    const flash = this.add
      .rectangle(CENTER_X, DESIGN_HEIGHT / 2, DESIGN_WIDTH * 2, DESIGN_HEIGHT * 2, 0xff4444)
      .setScrollFactor(0)
      .setAlpha(0.5)
      .setDepth(90);
    this.tweens.add({ targets: flash, alpha: 0, duration: 700, onComplete: () => flash.destroy() });

    this.blockSprites.forEach((sprite) => {
      this.tweens.add({
        targets: sprite,
        x: sprite.x + Phaser.Math.FloatBetween(-200, 200),
        y: sprite.y + Phaser.Math.FloatBetween(100, 400),
        angle: sprite.angle + Phaser.Math.FloatBetween(-180, 180),
        alpha: 0,
        duration: 900,
        ease: 'Cubic.easeIn',
        onComplete: () => sprite.destroy(),
      });
    });
    this.blockSprites = [];

    this.hintText.setText(message);
    this.actionButton.setVisible(false);

    this.time.delayedCall(1200, () => {
      this.cameras.main.pan(CENTER_X, GROUND_Y - 100, 800, 'Sine.easeInOut');
      void this.loadState();
    });
  }
}
