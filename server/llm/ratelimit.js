// RPM 制限付きの FIFO キュー。直近 windowMs の間に開始できる呼び出しは rpm 回まで。
export class RateLimiter {
  constructor({
    rpm = 20,
    windowMs = 60000,
    concurrency = 2,
    minGapMs = 0,
    now = () => Date.now(),
    sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  } = {}) {
    this.rpm = Math.max(1, rpm);
    this.windowMs = windowMs;
    this.concurrency = Math.max(1, concurrency);
    this.minGapMs = minGapMs; // 連続する呼び出しの最小間隔(バースト抑制)
    this.lastStart = -Infinity;
    this.now = now;
    this.sleep = sleep;
    this.queue = [];
    this.starts = [];
    this.active = 0;
    this.blockedUntil = 0;
    this.pumping = false;
  }

  get length() {
    return this.queue.length;
  }

  schedule(fn) {
    return new Promise((resolve, reject) => {
      this.queue.push({ fn, resolve, reject });
      this._pump();
    });
  }

  // 429 などで一定時間、全リクエストを止める。
  penalize(ms) {
    this.blockedUntil = Math.max(this.blockedUntil, this.now() + Math.max(0, ms));
  }

  async _pump() {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.queue.length > 0) {
        if (this.active >= this.concurrency) break;
        const t = this.now();
        this.starts = this.starts.filter((s) => t - s < this.windowMs);
        let wait = 0;
        if (this.blockedUntil > t) wait = this.blockedUntil - t;
        if (this.starts.length >= this.rpm) wait = Math.max(wait, this.starts[0] + this.windowMs - t);
        if (this.minGapMs > 0 && this.lastStart + this.minGapMs > t) {
          wait = Math.max(wait, this.lastStart + this.minGapMs - t);
        }
        if (wait > 0) {
          await this.sleep(wait);
          continue;
        }
        const job = this.queue.shift();
        this.lastStart = this.now();
        this.starts.push(this.lastStart);
        this.active++;
        Promise.resolve()
          .then(job.fn)
          .then(job.resolve, job.reject)
          .finally(() => {
            this.active--;
            this._pump();
          });
      }
    } finally {
      this.pumping = false;
    }
  }
}
