export type Block = { index: number; size: number; x: number; y: number; w: number; h: number };

// Bisect on the long axis, splitting as close as possible to half the bytes.
// Keep rounding out of the recursion so size shares stay accurate on resize.
export function treemap(items: readonly {size: number}[], width: number, height: number): Block[] {
  const blocks: Block[] = [];
  if (width <= 0 || height <= 0) return blocks;
  const values = items.map(({size}, index) => ({size, index})).filter(v => v.size > 0).sort((a,b) => b.size - a.size);
  const sum = values.reduce((n, v) => n + v.size, 0);
  if (!sum) return blocks;
  const budget = Math.min(96, Math.max(12, Math.floor(width * height / 1800)));
  const cutoff = values.findIndex((v, i) => i === budget || v.size / sum * width * height < 200);
  if (cutoff >= 0 && cutoff < values.length - 1) {
    const tail = values.splice(cutoff).reduce((n, v) => n + v.size, 0);
    values.push({index: -1, size: tail});
    values.sort((a, b) => b.size - a.size);
  }
  function split(lo: number, hi: number, total: number, x: number, y: number, w: number, h: number) {
    if (hi === lo + 1) {
      blocks.push({...values[lo], x, y, w, h});
      return;
    }
    let mid = lo + 1;
    let portion = values[lo].size;
    while (mid < hi - 1 && 2 * portion + values[mid].size <= total) portion += values[mid++].size;
    const share = portion / total;
    if (w >= h) {
      split(lo, mid, portion, x, y, w * share, h);
      split(mid, hi, total - portion, x + w * share, y, w * (1 - share), h);
    } else {
      split(lo, mid, portion, x, y, w, h * share);
      split(mid, hi, total - portion, x, y + h * share, w, h * (1 - share));
    }
  }
  split(0, values.length, sum, 0, 0, width, height);
  return blocks;
}

export function bytes(value: number) {
  const unit = Math.max(0, Math.min(6, Math.floor(Math.log2(value) / 10)));
  const amount = value / 1024 ** unit;
  return `${amount.toLocaleString('ja-JP', {maximumFractionDigits: unit === 0 ? 0 : 2})} ${['B','KiB','MiB','GiB','TiB','PiB','EiB'][unit]}`;
}

export function ratio(part: number, total: number) {
  return total ? Math.min(100, Math.max(0, part * 100 / total)) : 0;
}

// The volume reserve is a subset of OS-reported occupied space, never an
// inferred file. Keep a signed remainder instead of forcing the sum to fit.
export function account(drive:Volume, stats?:ProgressInfo) {
  const used = Math.max(0,drive.total-drive.free);
  // The entire OS breakdown comes from one snapshot, including after refresh.
  const comparable = drive.spaceScope === 'volume' || drive.spaceScope === 'reported';
  const reserved = drive.spaceInfo ? drive.reserved : 0;
  const pool = drive.spaceInfo ? drive.pool : 0;
  const files = stats?.allocated ?? 0;
  return {used, reserved, pool, files, delta:comparable ? used-reserved-pool-files : undefined};
}
