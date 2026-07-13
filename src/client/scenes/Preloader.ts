import { Scene } from 'phaser';

export class Preloader extends Scene {
  constructor() {
    super('Preloader');
  }

  init() {
    this.add.image(360, 640, 'background');

    //  A simple progress bar. This is the outline of the bar.
    this.add.rectangle(360, 640, 300, 32).setStrokeStyle(1, 0xffffff);

    //  This is the progress bar itself. It will increase in size from the left based on the % of progress.
    const bar = this.add.rectangle(360 - 146, 640, 4, 28, 0xffffff);

    //  Use the 'progress' event emitted by the LoaderPlugin to update the loading bar
    this.load.on('progress', (progress: number) => {
      bar.width = 4 + 292 * progress;
    });
  }

  create() {
    this.scene.start('Game');
  }
}
