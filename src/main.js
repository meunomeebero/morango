/* global Phaser */

// Logical game size: 360x640 (9:16). Will scale to fit while preserving aspect ratio.
const GAME_WIDTH = 360;
const GAME_HEIGHT = 640;

const ARM_FRAME_WIDTH = 66; // punch.png: 330x64, 5 columns => 66px per frame
const ARM_FRAME_HEIGHT = 64;

const ENEMY_FRAME_WIDTH = 64; // Murango-*.png: 256x64, 4 columns => 64px per frame
const ENEMY_FRAME_HEIGHT = 64;

class MainScene extends Phaser.Scene {
  constructor() {
    super('main');
    this.totalHits = 0;
    this.enemyStageIndex = 0; // 0..4 maps to Murango-1..5
    this.enemyKeyBase = 'Murango-';
    this.isHitting = false;
    this.isPaused = false;
  }

  preload() {
    // Pixel-art settings
    this.game.renderer.antialias = false;
    this.game.config.pixelArt = true;

    // Assets
    this.load.image('bg', 'assets/background.png'); // 64x129
    this.load.spritesheet('punch', 'assets/punch.png', {
      frameWidth: ARM_FRAME_WIDTH,
      frameHeight: ARM_FRAME_HEIGHT,
    });
    // HUD assets
    this.load.image('ui-exit', 'assets/x-button.png');
    this.load.image('ui-rank', 'assets/rank.png');

    // Enemy stages
    for (let i = 1; i <= 5; i += 1) {
      this.load.spritesheet(`${this.enemyKeyBase}${i}`, `assets/Murango-${i}.png`, {
        frameWidth: ENEMY_FRAME_WIDTH,
        frameHeight: ENEMY_FRAME_HEIGHT,
      });
    }

    // Audio
    this.load.audio('hit', 'assets/aah.mp3');
    this.load.audio('theme', 'assets/theme.mp3');
  }

  create() {
    // Expose scene globally for UI controls
    window.murangoScene = this;
    // Music (defer play until first interaction for mobile autoplay policies)
    this.theme = this.sound.add('theme', { loop: true, volume: 0.5 });
    this.sound.once(Phaser.Sound.Events.UNLOCKED, () => {
      if (!this.theme.isPlaying) this.theme.play();
    });
    this.input.once('pointerdown', () => {
      if (!this.theme.isPlaying) {
        try { this.theme.play(); } catch (e) { /* ignored */ }
      }
    });
    // We will play the hit SFX ad-hoc to avoid any persistent loop state

    // Background: scale 64x129 to 9:16 world with pixel perfect sizing
    const bg = this.add.image(GAME_WIDTH / 2, GAME_HEIGHT / 2, 'bg');
    const scaleX = GAME_WIDTH / 64;
    const scaleY = GAME_HEIGHT / 129;
    const scale = Math.max(scaleX, scaleY);
    bg.setScale(scale).setScrollFactor(0);

    // Enemy sprite (center)
    this.enemy = this.add.sprite(GAME_WIDTH / 2, GAME_HEIGHT * 0.55, `${this.enemyKeyBase}${this.enemyStageIndex + 1}`);
    this.enemy.setScale(5.4); // Increased by additional 20%

    // Single centered arm sprite
    this.arm = this.add.sprite(GAME_WIDTH * 0.5, GAME_HEIGHT * 0.78, 'punch');
    this.arm.setScale(3 * 1.3 * 1.5); // +30% then +50%

    // Animations
    // Arm idle: frames 0..3 loop
    this.anims.create({ key: 'arm-idle', frames: this.anims.generateFrameNumbers('punch', { start: 0, end: 3 }), frameRate: 6, repeat: -1 });
    // Arm punch (2 frames): quick wind-up (frame 3) into punch (frame 4)
    this.anims.create({ key: 'arm-punch', frames: [
      { key: 'punch', frame: 3 },
      { key: 'punch', frame: 4 },
    ], frameRate: 24, repeat: 0 });

    // Enemy idle for each stage
    for (let i = 1; i <= 5; i += 1) {
      this.anims.create({
        key: `enemy-idle-${i}`,
        frames: this.anims.generateFrameNumbers(`${this.enemyKeyBase}${i}`, { start: 0, end: 3 }),
        frameRate: 6,
        repeat: -1,
      });
      // Enemy hit reaction: we will use frames 2..3 as a quick 2-frame flash
      this.anims.create({
        key: `enemy-hit-${i}`,
        frames: this.anims.generateFrameNumbers(`${this.enemyKeyBase}${i}`, { start: 2, end: 3 }),
        frameRate: 24,
        repeat: 0,
      });
    }

    this.enemy.play(`enemy-idle-${this.enemyStageIndex + 1}`);
    this.arm.play('arm-idle');

    // Full-screen touch: tap anywhere to punch
    this.input.on('pointerdown', () => this.handlePunch());

    // In-canvas HUD (top-right)
    this.createHUD();

    // Score text: readable pixel font at top-left
    this.scoreText = this.add.text(8, 8, '0', {
      fontFamily: 'VT323, monospace',
      fontSize: '60px',
      color: '#ffffff',
      align: 'left',
      stroke: '#000000',
      strokeThickness: 3,
    }).setOrigin(0, 0).setScrollFactor(0);

    // Resize handling
    this.scale.on('resize', this.resize, this);
    this.resize({ width: this.scale.width, height: this.scale.height });
  }

  createHUD() {
    const margin = 8;
    const topY = margin;
    const rightX = GAME_WIDTH - margin;
    const buttonSize = 40; // Similar size to score text

    // Exit button
    this.btnExit = this.add.image(rightX, topY, 'ui-exit')
      .setOrigin(1, 0)
      .setDisplaySize(buttonSize, buttonSize)
      .setScrollFactor(0)
      .setInteractive({ useHandCursor: true });
    // Trophy (mobile)
    this.btnRank = this.add.image(rightX - (buttonSize + 8), topY, 'ui-rank')
      .setOrigin(1, 0)
      .setDisplaySize(buttonSize, buttonSize)
      .setScrollFactor(0)
      .setInteractive({ useHandCursor: true });

    // Prevent taps on HUD from triggering punches
    this.btnExit.on('pointerdown', (pointer, lx, ly, event) => { event && event.stopPropagation(); window.showSaveModal && window.showSaveModal(); });
    this.btnRank.on('pointerdown', (pointer, lx, ly, event) => { event && event.stopPropagation(); window.showRankingOverlay && window.showRankingOverlay(); });

    this.updateHUDVisibility();
  }

  updateHUDVisibility() {
    const isMobile = window.matchMedia && window.matchMedia('(max-width: 768px)').matches;
    if (this.btnRank) this.btnRank.setVisible(!!isMobile);
  }

  // Buttons removed

  handlePunch() {
    if (this.isPaused || this.isHitting) return;
    this.isHitting = true;

    // Animate arm
    const arm = this.arm;
    arm.play('arm-punch');

    // Slight forward motion to sell impact
    const originalY = arm.y;
    this.tweens.add({ targets: arm, y: originalY - 10, duration: 70, yoyo: true, onComplete: () => {
      arm.play('arm-idle');
    }});

    // Hit enemy
    this.applyHit();

    // Cooldown to prevent spam overlapping anims
    this.time.delayedCall(120, () => { this.isHitting = false; });
  }

  setPaused(paused) {
    this.isPaused = paused;
    // Optionally dim music when paused
    if (this.theme) {
      this.theme.setVolume(paused ? 0.25 : 0.5);
    }
  }

  applyHit() {
    this.totalHits += 1;
    
    // Forcefully stop ALL instances of hit sound
    this.sound.stopByKey('hit');
    
    // Play hit sound with explicit one-shot configuration
    // Using play() directly with config to ensure no persistent sound object
    this.sound.play('hit', { 
      volume: 0.7, 
      loop: false,
      delay: 0,
      seek: 0,
      rate: 1,
      detune: 0,
      mute: false
    });

    // Update score text
    this.scoreText.setText(String(this.totalHits));

    // White opacity flash on hit
    this.enemy.setTintFill(0xffffff);
    this.tweens.add({
      targets: this.enemy,
      alpha: { from: 1, to: 0.7 },
      duration: 80,
      yoyo: true,
      onComplete: () => {
        this.enemy.clearTint();
        this.enemy.setAlpha(1);
      }
    });

    // Play 2-frame hit reaction corresponding to current stage
    const stage = this.enemyStageIndex + 1;
    const idleKey = `enemy-idle-${stage}`;
    const hitKey = `enemy-hit-${stage}`;
    this.enemy.play(hitKey);
    this.enemy.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
      this.enemy.play(idleKey);
    });

    // Advance stage every 10 hits up to 5
    if (this.totalHits % 10 === 0 && this.enemyStageIndex < 4) {
      this.enemyStageIndex += 1;
      const newStage = this.enemyStageIndex + 1;
      this.enemy.setTexture(`${this.enemyKeyBase}${newStage}`);
      this.enemy.play(`enemy-idle-${newStage}`);
      // Approach effect: increase scale and lower Y slightly
      const newScale = this.enemy.scale * 1.12; // ~12% closer per stage
      const newY = Math.min(GAME_HEIGHT * 0.65, this.enemy.y + 14);
      this.tweens.add({ targets: this.enemy, scale: newScale, y: newY, duration: 140, ease: 'Quad.easeOut' });
    }
  }

  resize(gameSize) {
    const width = gameSize.width;
    const height = gameSize.height;
    if (!width || !height) return;
    // Re-evaluate HUD visibility on viewport changes
    this.updateHUDVisibility && this.updateHUDVisibility();
  }
}

const config = {
  type: Phaser.AUTO,
  parent: 'game',
  width: GAME_WIDTH,
  height: GAME_HEIGHT,
  backgroundColor: '#000000',
  pixelArt: true,
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  scene: [MainScene],
  audio: {
    disableWebAudio: false,
  },
};

new Phaser.Game(config);


