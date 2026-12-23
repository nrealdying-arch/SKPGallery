/* กติกาเลือกรูปต่ออัลบั้ม ใช้ร่วมกันทั้งหน้าเว็บและ scripts/curate-photos.mjs
   ไม่เกิน 50 รูป: แสดงทั้งหมด   เกิน 50 รูป: คัดเหลือ 30 ถึง 50 รูปตามขนาดอัลบั้ม กระจายทั้งอัลบั้ม */
(function (root) {
  const MIN = 20, MAX = 50;

  /** 51 รูป -> 30, 200 -> 39, 1,000 ขึ้นไป -> 50 */
  function target(total) {
    if (total <= MAX) return total;
    return Math.round(30 + (MAX - 30) * Math.min(1, Math.log(total / MAX) / Math.log(20)));
  }

  /**
   * ids       รหัสรูปเรียงตามลำดับไฟล์ (ใกล้เคียงลำดับเวลา)
   * rejected  Set ของรูปที่ตกเกณฑ์คุณภาพ
   * score     ฟังก์ชันให้คะแนน
   * blocked   Set ของรูปที่ห้ามแสดงไม่ว่ากรณีใด (รอคนตรวจ)
   * แบ่งอัลบั้มเป็นช่วงเท่าๆ กัน แล้วเลือกรูปที่ดีที่สุดช่วงละหนึ่งรูป
   */
  function pick(ids, rejected, score, blocked = new Set()) {
    const allowed = ids.filter(id => !blocked.has(id));
    const good = allowed.filter(id => !rejected.has(id));
    const by = (a, b) => score(b) - score(a);
    if (allowed.length <= MAX) {
      // ตัดรูปที่ตกเกณฑ์ได้ แต่ไม่ให้เหลือต่ำกว่า 20 รูป
      const need = Math.min(MIN, allowed.length) - good.length;
      const back = need > 0 ? allowed.filter(id => rejected.has(id)).sort(by).slice(0, need) : [];
      const keep = new Set([...good, ...back]);
      return ids.filter(id => keep.has(id));
    }
    const n = target(ids.length);
    const keep = new Set();
    for (let i = 0; i < n; i++) {
      const part = allowed.slice(Math.floor(i * allowed.length / n), Math.floor((i + 1) * allowed.length / n)).filter(id => !rejected.has(id));
      if (part.length) keep.add(part.reduce((best, id) => (score(id) > score(best) ? id : best)));
    }
    // ช่วงที่ไม่มีรูปผ่านเกณฑ์: เติมจากรูปดีที่เหลือ
    for (const id of good.slice().sort(by)) { if (keep.size >= n) break; keep.add(id); }
    return ids.filter(id => keep.has(id));
  }

  root.SkpSelect = { MIN, MAX, target, pick };
})(typeof window === 'undefined' ? globalThis : window);
