// สวิตช์หูโทรศัพท์: แผง USB ส่งสัญญาณมาเหมือนปุ่มคีย์บอร์ด 1 ปุ่ม
//
// liftOn = 'down' : ยกหูแล้วปุ่มถูกกดค้าง (ต่อสวิตช์ที่ขา COM + NC)
// liftOn = 'up'   : ยกหูแล้วปุ่มถูกปล่อย (หูวางทับปุ่มแป้นตัวเลข หรือขา COM + NO)

const LIFT_DELAY = 60;   // กันสัญญาณสั่นตอนยก
const HANG_DELAY = 350;  // กันหูขยับนิดเดียวแล้วตัดจบ
const STALE_PRESS = 1000;

const keyOf = (event) => event.code || event.key;

export class HookSwitch {
  constructor({ onLift, onHang }) {
    this.onLift = onLift;
    this.onHang = onHang;
    this.config = null;
    this.lifted = false;
    this.timer = 0;
    this.lastDown = 0;
    this.learning = null;
    window.addEventListener('keydown', (e) => this.handle(e, true));
    window.addEventListener('keyup', (e) => this.handle(e, false));
  }

  // ตั้งสวิตช์: วางหูให้เข้าที่ก่อนเรียก แล้วสัญญาณแรกที่มาคือการยกหู
  learn() {
    return new Promise((resolve) => { this.learning = resolve; });
  }

  cancelLearn() {
    this.learning = null;
  }

  handle(event, isDown) {
    if (this.learning) {
      event.preventDefault();
      if (event.repeat) return; // ปุ่มที่ถูกทับค้างอยู่ ยังไม่ใช่การยก
      const config = { key: keyOf(event), liftOn: isDown ? 'down' : 'up' };
      const done = this.learning;
      this.learning = null;
      this.config = config;
      this.lifted = true;
      this.lastDown = performance.now();
      done(config);
      return;
    }
    if (!this.config || keyOf(event) !== this.config.key) return;
    if (event.target.closest?.('input, textarea, select')) return;
    event.preventDefault();

    const now = performance.now();
    const gap = now - this.lastDown;
    if (isDown) this.lastDown = now;
    if (event.repeat) return;

    const wantsLift = isDown === (this.config.liftOn === 'down');
    // ถ้าสัญญาณวางหูหายไป (เช่น สลับแอป) การกดครั้งใหม่แปลว่าวางแล้วยกอีกครั้ง
    if (wantsLift && this.lifted && isDown && gap > STALE_PRESS) {
      this.commit(false);
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.commit(wantsLift), wantsLift ? LIFT_DELAY : HANG_DELAY);
  }

  commit(lifted) {
    if (lifted === this.lifted) return;
    this.lifted = lifted;
    if (lifted) this.onLift(); else this.onHang();
  }

  reset() {
    clearTimeout(this.timer);
    this.lifted = false;
  }
}
