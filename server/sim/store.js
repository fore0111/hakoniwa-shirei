// 状態の保存・読み込み。data/world.json(最新状態)と data/events.jsonl(イベントの追記ログ)。
import fs from 'node:fs';
import path from 'node:path';

export class Store {
  constructor(dir) {
    this.dir = path.resolve(dir);
    this.worldPath = path.join(this.dir, 'world.json');
    this.eventsPath = path.join(this.dir, 'events.jsonl');
  }

  load() {
    try {
      return JSON.parse(fs.readFileSync(this.worldPath, 'utf8'));
    } catch {
      return null;
    }
  }

  save(snapshot) {
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = `${this.worldPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(snapshot));
    try {
      fs.renameSync(tmp, this.worldPath);
    } catch {
      fs.writeFileSync(this.worldPath, JSON.stringify(snapshot));
    }
  }

  appendEvents(events) {
    if (!events.length) return;
    fs.mkdirSync(this.dir, { recursive: true });
    fs.appendFileSync(this.eventsPath, events.map((e) => JSON.stringify(e)).join('\n') + '\n');
  }

  reset() {
    fs.mkdirSync(this.dir, { recursive: true });
    fs.rmSync(this.worldPath, { force: true });
    fs.writeFileSync(this.eventsPath, '');
  }
}
