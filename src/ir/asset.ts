// What `import play from './play.svg'` gives the app: only a reference. The build reads and checks the file.
export class SvgAsset {
  readonly path: string;
  constructor(path: string) {
    this.path = path;
  }
}
