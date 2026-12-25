/*
 * KovaNano — Biểu đồ SVG (không thư viện): cột theo ngày, đường bậc thang tồn kho, hình bồn.
 * Quy ước: cột ≤ 24px, đầu cột bo 4px, lưới mảnh nét liền, đường tham chiếu nét đứt có nhãn,
 * tooltip khi rê chuột/focus bàn phím; luôn có bảng số liệu tương ứng trên trang.
 */
(function () {
  'use strict';
  const KN = window.KN;
  const C = window.KNCalc;
  const fmt = KN.fmt;
  const { esc, raw } = KN.ui;
  let seq = 0;

  const observers = new WeakMap();
  function autoResize(el, draw) {
    if (typeof ResizeObserver === 'undefined') return;
    if (observers.has(el)) observers.get(el).disconnect();
    let lastW = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (!el.isConnected) { ro.disconnect(); return; }
      const w = el.clientWidth;
      if (Math.abs(w - lastW) > 2) { lastW = w; draw(); }
    });
    ro.observe(el);
    observers.set(el, ro);
  }

  const r1 = (v) => Math.round(v * 10) / 10;

  /** Đường viền cột: đầu dữ liệu bo 4px, chân cột vuông tại đường gốc. */
  function barPath(x, y0, w, y1) {
    const h = Math.abs(y1 - y0);
    const r = Math.min(4, w / 2, h);
    if (y1 <= y0) return `M${r1(x)},${r1(y0)}V${r1(y1 + r)}Q${r1(x)},${r1(y1)} ${r1(x + r)},${r1(y1)}H${r1(x + w - r)}Q${r1(x + w)},${r1(y1)} ${r1(x + w)},${r1(y1 + r)}V${r1(y0)}Z`;
    return `M${r1(x)},${r1(y0)}V${r1(y1 - r)}Q${r1(x)},${r1(y1)} ${r1(x + r)},${r1(y1)}H${r1(x + w - r)}Q${r1(x + w)},${r1(y1)} ${r1(x + w)},${r1(y1 - r)}V${r1(y0)}Z`;
  }

  function axisInfo(minV, maxV, count) {
    const t = C.niceTicks(minV, maxV, count);
    const span = Math.max(Math.abs(t.lo), Math.abs(t.hi));
    const labels = t.ticks.map((v) => fmt.axis(v, span, t.step));
    const left = 14 + Math.max(...labels.map((s) => s.length)) * 6.6;
    return { t, labels, left };
  }

  /**
   * Biểu đồ cột theo ngày.
   * opts: { data: [{ label, value, partial?, tipTitle?, tip?: [{value,label}], aria? }], unit, height,
   *         refLine?: { value, label }, ariaLabel, emptyText, onClick? }
   */
  function barChart(el, opts) {
    const draw = () => {
      if (!el.isConnected) return;
      const data = opts.data || [];
      const W = Math.max(280, el.clientWidth || 600);
      const H = opts.height || 220;
      if (!data.length) {
        el.innerHTML = `<div class="chart-empty" style="height:${H}px">${esc(opts.emptyText || 'Chưa có dữ liệu')}</div>`;
        return;
      }
      const vals = data.map((d) => d.value || 0);
      const ref = opts.refLine && Number.isFinite(opts.refLine.value) ? opts.refLine : null;
      const maxV = Math.max(0, ...vals, ref ? ref.value : 0);
      const minV = Math.min(0, ...vals);
      const { t, labels, left } = axisInfo(minV, maxV > minV ? maxV : minV + 1, 4);
      const m = { t: 24, r: 14, b: 28, l: left };
      const iw = W - m.l - m.r;
      const ih = H - m.t - m.b;
      const y = (v) => m.t + ih - ((v - t.lo) / (t.hi - t.lo)) * ih;
      const n = data.length;
      const band = iw / n;
      const bw = Math.max(2, Math.min(24, band * 0.62));
      const y0 = y(0);
      let s = '';
      t.ticks.forEach((v, i) => {
        const yy = Math.round(y(v)) + 0.5;
        if (v !== 0) s += `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${yy}" y2="${yy}"/>`;
        s += `<text class="tick" x="${m.l - 8}" y="${yy + 4}" text-anchor="end">${esc(labels[i])}</text>`;
      });
      data.forEach((d, i) => {
        const cx = m.l + band * i + band / 2;
        const yv = y(d.value || 0);
        if (Math.abs(yv - y0) >= 0.5) s += `<path class="bar${d.partial ? ' partial' : ''}" data-i="${i}" d="${barPath(cx - bw / 2, y0, bw, yv)}"/>`;
      });
      s += `<line class="axis" x1="${m.l}" x2="${W - m.r}" y1="${Math.round(y0) + 0.5}" y2="${Math.round(y0) + 0.5}"/>`;
      const every = Math.max(1, Math.ceil(44 / band));
      data.forEach((d, i) => {
        if ((n - 1 - i) % every !== 0) return;
        s += `<text class="tick" x="${r1(m.l + band * i + band / 2)}" y="${H - 9}" text-anchor="middle">${esc(d.label)}</text>`;
      });
      if (ref) {
        // Đường tham chiếu không gắn nhãn tại chỗ (tránh đè lên cột); chú giải đặt ở lề trên.
        const yy = r1(y(ref.value));
        s += `<line class="ref" x1="${m.l}" x2="${W - m.r}" y1="${yy}" y2="${yy}"/>`;
        s += `<line class="ref-key" x1="${m.l}" x2="${m.l + 22}" y1="9" y2="9"/>`;
        s += `<text class="legend-text" x="${m.l + 28}" y="13">${esc(ref.label)}</text>`;
      }
      data.forEach((d, i) => {
        const aria = d.aria || `${d.tipTitle || d.label}: ${fmt.n(d.value)} ${opts.unit || ''}`;
        s += `<rect class="hit" data-i="${i}" x="${r1(m.l + band * i)}" y="${m.t}" width="${r1(band)}" height="${ih}" tabindex="0" role="img" aria-label="${esc(aria)}"/>`;
      });
      el.innerHTML = `<svg class="viz" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="group" aria-label="${esc(opts.ariaLabel || '')}">${s}</svg>`;

      const svg = el.firstElementChild;
      const bars = new Map([...svg.querySelectorAll('.bar')].map((b) => [+b.dataset.i, b]));
      const show = (i, cx, cy) => {
        bars.forEach((b, k) => b.classList.toggle('dim', k !== i));
        const d = data[i];
        KN.ui.showTip(d.tipTitle || d.label, d.tip || [{ value: `${fmt.n(d.value)} ${opts.unit || ''}`, label: '' }], cx, cy);
      };
      const hide = () => { bars.forEach((b) => b.classList.remove('dim')); KN.ui.hideTip(); };
      svg.querySelectorAll('.hit').forEach((h) => {
        const i = +h.dataset.i;
        h.addEventListener('pointermove', (e) => show(i, e.clientX, e.clientY));
        h.addEventListener('pointerleave', hide);
        h.addEventListener('focus', () => { const r = h.getBoundingClientRect(); show(i, r.left + r.width / 2, r.top + 24); });
        h.addEventListener('blur', hide);
        if (opts.onClick) {
          h.style.cursor = 'pointer';
          h.addEventListener('click', () => opts.onClick(data[i]));
          h.addEventListener('keydown', (e) => { if (e.key === 'Enter') opts.onClick(data[i]); });
        }
      });
    };
    draw();
    autoResize(el, draw);
  }

  /**
   * Biểu đồ đường bậc thang (tồn kho theo thời gian).
   * opts: { points: [{ t, v, title?, tip?: [{value,label}] }], x0, x1, yMax, unit, height,
   *         refLines?: [{ value, label }], ariaLabel, emptyText, valueTip?(v) }
   */
  function lineChart(el, opts) {
    const draw = () => {
      if (!el.isConnected) return;
      const W = Math.max(280, el.clientWidth || 600);
      const H = opts.height || 220;
      const pts = opts.points || [];
      const x0 = opts.x0, x1 = opts.x1;
      let carry = null;
      const vis = [];
      for (const p of pts) {
        if (p.t < x0) carry = p;
        else if (p.t <= x1) vis.push(p);
      }
      const series = carry ? [{ ...carry, t: x0, carried: true }, ...vis] : vis;
      if (!series.length || !(x1 > x0)) {
        el.innerHTML = `<div class="chart-empty" style="height:${H}px">${esc(opts.emptyText || 'Chưa có dữ liệu')}</div>`;
        return;
      }
      const refs = (opts.refLines || []).filter((r) => Number.isFinite(r.value));
      const maxV = Math.max(opts.yMax || 0, ...series.map((p) => p.v), ...refs.map((r) => r.value), 1);
      const { t, labels, left } = axisInfo(0, maxV, 4);
      const m = { t: 16, r: 14, b: 28, l: left };
      const iw = W - m.l - m.r;
      const ih = H - m.t - m.b;
      const X = (ms) => m.l + ((ms - x0) / (x1 - x0)) * iw;
      const Y = (v) => m.t + ih - ((Math.max(t.lo, v) - t.lo) / (t.hi - t.lo)) * ih;
      let s = '';
      t.ticks.forEach((v, i) => {
        const yy = Math.round(Y(v)) + 0.5;
        s += `<line class="${v === 0 ? 'axis' : 'grid'}" x1="${m.l}" x2="${W - m.r}" y1="${yy}" y2="${yy}"/>`;
        s += `<text class="tick" x="${m.l - 8}" y="${yy + 4}" text-anchor="end">${esc(labels[i])}</text>`;
      });
      // Nhãn ngày trên trục X
      const days = (x1 - x0) / 864e5;
      const step = days <= 8 ? 1 : days <= 16 ? 2 : days <= 45 ? 7 : days <= 120 ? 14 : 30;
      let k = C.localKey(x0);
      if (C.dayStartMs(k, 0) < x0) k = C.addDays(k, 1);
      if (step === 7) while (C.keyWeekday(k) !== 1) k = C.addDays(k, 1);
      for (let g = 0; C.dayStartMs(k, 0) <= x1 && g < 400; g++) {
        const xx = r1(X(C.dayStartMs(k, 0)));
        if (xx > m.l + 12 && xx < W - m.r - 12) s += `<text class="tick" x="${xx}" y="${H - 9}" text-anchor="middle">${fmt.dayShort(k)}</text>`;
        k = C.addDays(k, step);
      }
      // Đường tồn kho (bậc thang)
      let d = `M${r1(X(series[0].t))},${r1(Y(series[0].v))}`;
      for (let i = 1; i < series.length; i++) d += `H${r1(X(series[i].t))}V${r1(Y(series[i].v))}`;
      d += `H${r1(X(x1))}`;
      s += `<path class="area" d="${d}V${r1(Y(0))}H${r1(X(series[0].t))}Z"/>`;
      // Đường tham chiếu: nét đứt + tên & số ở cuối
      const placed = [];
      refs.sort((a, b) => b.value - a.value).forEach((r) => {
        const yy = r1(Y(r.value));
        s += `<line class="ref" x1="${m.l}" x2="${W - m.r}" y1="${yy}" y2="${yy}"/>`;
        let ly = yy - 6;
        if (placed.some((p) => Math.abs(p - ly) < 13)) ly = yy + 14;
        placed.push(ly);
        s += `<text class="ref-label" x="${W - m.r}" y="${ly}" text-anchor="end">${esc(r.label)}</text>`;
      });
      s += `<path class="line" d="${d}"/>`;
      const last = series[series.length - 1];
      s += `<circle class="end-dot" cx="${r1(X(x1))}" cy="${r1(Y(last.v))}" r="4"/>`;
      s += `<line class="crosshair" x1="0" x2="0" y1="${m.t}" y2="${m.t + ih}" visibility="hidden"/>`;
      s += `<circle class="hover-dot" r="4" cx="0" cy="0" visibility="hidden"/>`;
      s += `<rect class="overlay" x="${m.l}" y="${m.t}" width="${iw}" height="${ih}" tabindex="0" aria-label="${esc(opts.ariaLabel || 'Biểu đồ')} — dùng phím mũi tên trái/phải để xem từng thời điểm"/>`;
      el.innerHTML = `<svg class="viz" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="group" aria-label="${esc(opts.ariaLabel || '')}">${s}</svg>`;

      const svg = el.firstElementChild;
      const ch = svg.querySelector('.crosshair');
      const dot = svg.querySelector('.hover-dot');
      const ov = svg.querySelector('.overlay');
      const real = series.filter((p) => !p.carried);
      let cur = -1;
      const showAt = (i, cx, cy) => {
        if (i < 0 || i >= real.length) return;
        cur = i;
        const p = real[i];
        const xx = r1(X(p.t));
        ch.setAttribute('x1', xx); ch.setAttribute('x2', xx); ch.setAttribute('visibility', 'visible');
        dot.setAttribute('cx', xx); dot.setAttribute('cy', r1(Y(p.v))); dot.setAttribute('visibility', 'visible');
        const rows = [{ value: `${fmt.n(p.v)} ${opts.unit || ''}`, label: opts.valueLabel || 'tồn sau giao dịch' }, ...(p.tip || [])];
        if (cx == null) { const r = svg.getBoundingClientRect(); cx = r.left + xx; cy = r.top + Y(p.v); }
        KN.ui.showTip(p.title || fmt.dt(p.t), rows, cx, cy);
      };
      const hide = () => { ch.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); KN.ui.hideTip(); };
      const nearest = (ms) => {
        let lo = 0, hi = real.length - 1;
        if (hi < 0) return -1;
        while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (real[mid].t <= ms) lo = mid; else hi = mid; }
        return Math.abs(real[lo].t - ms) <= Math.abs(real[hi].t - ms) ? lo : hi;
      };
      ov.addEventListener('pointermove', (e) => {
        const r = svg.getBoundingClientRect();
        const ms = x0 + ((e.clientX - r.left - m.l) / iw) * (x1 - x0);
        showAt(nearest(ms), e.clientX, e.clientY);
      });
      ov.addEventListener('pointerleave', hide);
      ov.addEventListener('focus', () => showAt(real.length - 1));
      ov.addEventListener('blur', hide);
      ov.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowLeft') { e.preventDefault(); showAt(Math.max(0, cur - 1)); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); showAt(Math.min(real.length - 1, cur + 1)); }
        else if (e.key === 'Escape') hide();
      });
    };
    draw();
    autoResize(el, draw);
  }

  /*
   * Hình bồn sáng, phẳng: thân thép sáng có bóng trụ, mái côn, đáy côn có chân đỡ, bồn nằm ngang trên giá đỡ,
   * bồn IBC trong khung thép. Chất lỏng vẽ ngay trong thân theo đúng chiều cao chất lỏng tính từ hình học bồn
   * (đáy côn, đầu elip… đều đúng), tô màu theo trạng thái (luôn có nhãn trạng thái đi kèm ở nơi hiển thị).
   * Hình lớn có vạch ngưỡng ngang thân và nhãn bên phải. Tỷ lệ thân bồn theo kích thước thật.
   * m: chỉ số từ store.metrics() (hoặc đối tượng giả cùng dạng);
   * o: { w, h, size: 'sm' | 'lg', marks: false để ẩn vạch ngưỡng, code: true để in số bồn lên thân }
   */
  const STEEL_H = [[0, '#c5ccd5'], [0.14, '#e2e6eb'], [0.36, '#f8f9fb'], [0.5, '#ffffff'], [0.68, '#eef1f4'], [0.88, '#d5dae1'], [1, '#c2c9d2']];
  const STEEL_V = [[0, '#ffffff'], [0.45, '#eef1f4'], [0.85, '#dadfe5'], [1, '#c9cfd7']];
  // Bóng trụ phủ lên chất lỏng (độ mờ trong cột thứ ba)
  const SHADE_H = [[0, '#000', 0.16], [0.2, '#fff', 0.06], [0.4, '#fff', 0.3], [0.58, '#fff', 0.06], [0.86, '#000', 0.05], [1, '#000', 0.2]];
  const SHADE_V = [[0, '#fff', 0.3], [0.3, '#fff', 0.08], [0.7, '#000', 0.02], [1, '#000', 0.18]];
  // cls: tiền tố lớp cho từng điểm dừng (sh0…, sv0…) để CSS đổi màu thép theo giao diện sáng/tối
  const grad = (id, stops, x2, y2, cls) => `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops.map(([o, c, a], i) => `<stop${cls ? ` class="${cls}${i}"` : ''} offset="${o}" stop-color="${c}"${a == null ? '' : ` stop-opacity="${a}"`}/>`).join('')}</linearGradient>`;

  /**
   * Nhãn vạch ngưỡng/mức hiện tại bên phải hình lớn: dàn cách nhau ≥ 15px, không tràn đáy, có đường dẫn
   * từ mép phải cột chất lỏng (fromX) tới nhãn (lx).
   */
  function markLabels(labels, fromX, lx, Hh) {
    let out = '';
    labels.sort((a, b) => a.y - b.y);
    const gap = 15;
    const ly = labels.map((l) => l.y);
    for (let i = 1; i < ly.length; i++) if (ly[i] - ly[i - 1] < gap) ly[i] = ly[i - 1] + gap;
    const overflow = ly.length ? ly[ly.length - 1] - (Hh - 6) : 0;
    if (overflow > 0) for (let i = 0; i < ly.length; i++) ly[i] -= overflow;
    for (let i = ly.length - 2; i >= 0; i--) if (ly[i + 1] - ly[i] < gap) ly[i] = ly[i + 1] - gap;
    labels.forEach((l, i) => {
      out += `<path class="leader" d="M${r1(fromX + 2)},${l.y}L${r1(lx - 3)},${r1(ly[i])}"/>`;
      out += `<text class="mark-text ${l.cls}" x="${r1(lx)}" y="${r1(ly[i] + 4)}">${esc(l.text)}</text>`;
    });
    return out;
  }

  /*
   * Hình bồn theo loại bồn của xưởng (C.TANK_MODELS): thân bồn là ảnh trong assets/tanks (ống thước mức
   * trong ảnh để trống), cột chất lỏng và vạch chia vẽ đè bằng SVG theo % dung tích thật — tô màu theo trạng thái,
   * vạch mỗi 10% (vạch dài ở 50%; xám trên phần kính, trắng trong chất lỏng). Bồn đang tắt: hình mờ, có ✕ đỏ.
   * Mọi ảnh cao bằng nhau nhưng vẽ ra to nhỏ theo thể tích bồn (C.pictureRatio), cùng đứng trên một mặt sàn.
   * Tọa độ theo px của ảnh gốc đã cắt (mọi ảnh cao PIC_H);
   * liquid = [x, y, rộng, cao] của cột chất lỏng từ 100% (y) xuống 0% (y + cao).
   * blank: ảnh cùng hình nhưng để trống chữ số, num = [x giữa, y chân chữ, cỡ chữ] của số m³ — dùng cho cỡ tự nhập (VD 10m3) và
   * khi hình vẽ nhỏ, số có sẵn trong ảnh bị mờ.
   */
  const PIC_H = 1388;
  const PICS = {
    '2m3': { src: 'bon-2m3.webp', w: 1278, liquid: [750.5, 183, 161, 844], blank: 'bon-2m3-trong.webp', num: [391, 447, 190] },
    '6m3': { src: 'bon-6m3.webp', w: 1052, liquid: [616.5, 183.5, 133, 843.5], blank: 'bon-6m3-trong.webp', num: [322, 438, 158] },
    '7m3': { src: 'bon-7m3.webp', w: 1052, liquid: [616.5, 183.5, 133, 843.5], blank: 'bon-6m3-trong.webp', num: [322, 438, 158] },
    '14m3': { src: 'bon-14m3.webp', w: 640, liquid: [376.5, 138, 95, 943], blank: 'bon-14m3-trong.webp', num: [196, 300, 94] },
    '20m3': { src: 'bon-20m3.webp', w: 738, liquid: [434.5, 138, 111, 943], blank: 'bon-20m3-trong.webp', num: [225, 305, 110] },
    '35m3': { src: 'bon-35m3.webp', w: 780, liquid: [461, 138, 101.5, 943], blank: 'bon-35m3-trong.webp', num: [240, 310, 117] },
    '50m3': { src: 'bon-50m3.webp', w: 860, liquid: [508, 138, 112, 943], blank: 'bon-50m3-trong.webp', num: [265, 314, 129] },
    '75m3': { src: 'bon-75m3.webp', w: 950, liquid: [561.5, 138, 124, 943], blank: 'bon-75m3-trong.webp', num: [291, 320, 140] },
    tote: { src: 'tote.webp', w: 1294, liquid: [826.5, 223.5, 133, 931.5] },
    phuy: { src: 'phuy.webp', w: 986, liquid: [697.5, 122.5, 130, 1135.5] },
    jumbo: { src: 'jumbo.webp', w: 1336, liquid: [897, 250.5, 156, 943] },
  };
  const PIC_WIDEST = PICS['75m3'].w / PIC_H; // hình to nhất: rộng ÷ cao
  /**
   * Hình của loại bồn: ảnh có sẵn; cỡ tự nhập → ảnh để trống của cỡ gần nhất (src = null). text: số để in lên thân bồn — theo tên
   * loại, như số vẽ sẵn trong ảnh (bồn "2m3" in "2 m³" dù thật là 2,1 m³); tote, phuy không có. ratio: cỡ hình theo thể tích.
   */
  function picOf(model) {
    const info = C.modelInfo(model);
    const m3 = info.pic || info.m3; // jumbo: không có thể tích chuẩn, vẽ cỡ như tote
    const own = PICS[model];
    const near = m3 < 3.5 ? '2m3' : m3 < 10 ? '6m3' : m3 < 17 ? '14m3' : m3 < 26.5 ? '20m3' : m3 < 42 ? '35m3' : m3 < 61 ? '50m3' : '75m3';
    const pic = own || PICS[near];
    return { ...pic, src: own ? own.src : null, text: pic.num ? `${fmt.n(parseFloat(model), 2)} m³` : '', ratio: C.pictureRatio(m3) };
  }
  /**
   * Cỡ hình trong khung (0–1). o.spread = 1: đủ bậc, cho nơi nhiều bồn đứng cạnh nhau (Màn hình giám sát). Mặc định 0,7: nơi xem
   * từng bồn, bồn nhỏ vẫn vẽ nhỏ hơn bồn to nhưng không quá bé.
   */
  const inFrame = (ratio, o) => 1 - (1 - ratio) * (o.spread || 0.7);
  /** Thẻ <img> của loại bồn cho ô chọn hình ở form bồn, trong khung cao h px; blank: ảnh để trống chữ số. */
  function picImg(model, h, blank) {
    const pic = picOf(model);
    const ph = h * inFrame(pic.ratio, {});
    return raw(`<img src="assets/tanks/${(!blank && pic.src) || pic.blank}" alt="" width="${Math.round((ph * pic.w) / PIC_H)}" height="${Math.round(ph)}" decoding="async">`);
  }
  // Bóng trụ của cột chất lỏng: tối dần về mép trái, sáng ở giữa, hơi tối bên phải (như ảnh gốc)
  const LIQ_SHADE = [[0, '#000', 0.34], [0.28, '#000', 0], [0.55, '#fff', 0.06], [0.58, '#000', 0.05], [0.84, '#000', 0.12], [1, '#000', 0.14]];

  /**
   * Bồn không dùng (đã tắt): hình bồn mờ đi, dấu ✕ đỏ đè giữa hình (viền cùng màu nền tách dấu khỏi hình bồn).
   * box: khung hình bồn trong SVG { x, y, w, h }.
   */
  function offMark(picture, box) {
    const s = Math.min(box.w, box.h) * 0.3; // nửa cạnh của dấu ✕
    const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
    const a = r1(cx - s), b = r1(cx + s), c = r1(cy - s), d = r1(cy + s);
    const w = Math.max(2.4, s * 0.25);
    const path = `d="M${a} ${c}L${b} ${d}M${b} ${c}L${a} ${d}"`;
    return `<g class="tk-dim">${picture}</g><path class="tk-x-edge" ${path} stroke-width="${r1(w * 1.8)}"/><path class="tk-x" ${path} stroke-width="${r1(w)}"/>`;
  }

  function picSvg(m, model, o) {
    const lg = o.size === 'lg';
    const W = o.w || (lg ? 300 : 64);
    const Hh = o.h || (lg ? 260 : 76);
    const t = m.tank || {};
    const off = m.status === 'off';
    const marksOn = lg && o.marks !== false;
    const pad = lg ? { t: 8, b: 4, l: 8, r: marksOn ? 118 : m.hasData ? 100 : 8 } : { t: 1, b: 1, l: 1, r: 1 };
    const id = 'tk' + ++seq;
    const pic = picOf(model);
    const aw = W - pad.l - pad.r, ah = Hh - pad.t - pad.b;
    const sc = (Math.min(ah, aw / PIC_WIDEST) * inFrame(pic.ratio, o)) / PIC_H; // hình to nhất vừa khung, hình khác nhỏ dần theo thể tích
    const fw = pic.w * sc, fh = PIC_H * sc;
    const ox = pad.l + (aw - fw) / 2, oy = pad.t + (ah - fh);
    const pct = m.hasData ? Math.max(0, Math.min(100, m.pct || 0)) : 0;
    const tone = m.hasData ? (KN.ui.TONE_FILL[m.status] || 'accent') : 'none';
    const [lx, ly, lw, lh] = pic.liquid;
    const tb = { x: ox + lx * sc, y: oy + ly * sc, w: lw * sc, h: lh * sc }; // cột chất lỏng
    const yAt = (v) => tb.y + tb.h * (1 - Math.max(0, Math.min(100, v)) / 100);

    // Số m³ trên thân bồn: cỡ tự nhập, hoặc hình nhỏ làm số trong ảnh mờ → in lại bằng chữ, tối thiểu 10,5 px nếu còn chỗ
    const printed = !!pic.text && (!pic.src || pic.num[2] * sc < 16);
    let body = `<image href="assets/tanks/${printed ? pic.blank : pic.src}" x="${r1(ox)}" y="${r1(oy)}" width="${r1(fw)}" height="${r1(fh)}" preserveAspectRatio="none"/>`;
    if (printed) {
      const [cx, base, size] = pic.num, n = pic.text.length;
      const room = (pic.liquid[0] * sc - 4) / (n * 0.53); // cỡ chữ vừa khoảng bên trái ống thước mức
      const fs = Math.max(size * Math.min(1, 5 / n) * sc, Math.min(10.5, room)); // số dài (VD "12,5 m³") thì chữ nhỏ lại
      body += `<text class="pic-num" x="${r1(ox + cx * sc)}" y="${r1(oy + base * sc)}" font-size="${Math.round(fs * 100) / 100}" text-anchor="middle">${esc(pic.text)}</text>`;
    }
    let yL = null;
    if (pct > 0) {
      // mức rất nhỏ vẫn thấy được một vệt
      yL = Math.min(yAt(pct), tb.y + tb.h - Math.max(1.2, tb.h * 0.012));
      const h = tb.y + tb.h - yL;
      const box = `x="${r1(tb.x)}" y="${r1(yL)}" width="${r1(tb.w)}" height="${r1(h)}"`;
      body += `<rect class="liquid gl-${tone}" ${box}/><rect ${box} fill="url(#${id}s)"/>`
        + `<rect class="liquid-surface" x="${r1(tb.x)}" y="${r1(yL)}" width="${r1(tb.w)}" height="${r1(Math.min(h, Math.max(1, 5 * sc)))}"/>`;
    }
    if (tb.w >= 7) {
      const tickH = Math.max(0.8, 5 * sc);
      for (let k = 1; k < 10; k++) {
        const yy = yAt(k * 10);
        const len = tb.w * (k === 5 ? 0.38 : 0.22);
        const wet = yL != null && yy - tickH / 2 > yL;
        body += `<rect class="pic-tick${wet ? ' wet' : ''}" x="${r1(tb.x + tb.w - len)}" y="${r1(yy - tickH / 2)}" width="${r1(len)}" height="${r1(tickH)}"/>`;
      }
    }

    let marks = '';
    if (lg) {
      const labels = [];
      const mk = (v, text, cls) => {
        const yy = r1(yAt(v));
        marks += `<line class="mark ${cls}" x1="${r1(tb.x)}" x2="${r1(tb.x + tb.w)}" y1="${yy}" y2="${yy}"/>`;
        labels.push({ y: yy, text, cls });
      };
      if (marksOn && !off) markList(m).forEach(([v, text, cls]) => mk(v, text, cls));
      if (m.hasData) labels.push({ y: r1(yAt(pct)), text: `Hiện tại ${fmt.pct(m.pct)}`, cls: 'mark-level' });
      marks += markLabels(labels, tb.x + tb.w, ox + fw + 14, Hh);
    }

    const name = `Bồn ${t.code || ''} (${t.partName || C.tankModelText(t)}${off ? ', không dùng' : ''})`;
    const aria = m.hasData
      ? `${name}: ${fmt.pct(m.pct)} dung tích${m.heightMm != null ? `, mức ${fmt.mm(m.heightMm)}` : ''}`
      : `${name}: chưa có dữ liệu`;
    const defs = `<defs>${grad(id + 's', LIQ_SHADE, 1, 0)}</defs>`;
    const cls = `tank-svg tank-pic ${lg ? 'lg' : 'sm'}${m.hasData ? '' : ' is-empty'}`;
    return raw(`<svg class="${cls}" width="${W}" height="${Hh}" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="${esc(aria)}">${defs}${off ? offMark(body, { x: ox, y: oy, w: fw, h: fh }) : body}${marks}</svg>`);
  }

  /**
   * Vạch mức trên hình bồn lớn: mức nạp tối đa, và khi bồn bật cảnh báo thì thêm vạch "Gần hết 5%" và vạch ngưỡng
   * khối lượng (quy ra % theo tỉ trọng và dung tích bồn). Trả về [[%, nhãn, lớp CSS], …].
   */
  function markList(m) {
    const t = m.tank || {};
    const max = t.maxFillPct || 95;
    const out = [[max, `Tối đa ${fmt.n(max, 0)}%`, 'mark-max']];
    const al = m.alert !== undefined ? m.alert : C.alertOf(t);
    if (!al) return out;
    const capL = m.capL > 0 ? m.capL : m.geo && m.geo.valid ? m.geo.capacityL : 0;
    if (al.kg > 0 && capL > 0) {
      const p = (al.kg / (m.density > 0 ? m.density : 1) / capL) * 100;
      if (p > C.NEAR_EMPTY_PCT + 1 && p < max - 1) out.push([p, `Báo dưới ${fmt.kg(al.kg, 3)}`, 'mark-low']);
    }
    out.push([C.NEAR_EMPTY_PCT, `Gần hết ${C.NEAR_EMPTY_PCT}%`, 'mark-crit']);
    return out;
  }

  function tankSvg(m, o = {}) {
    // Bồn đã chọn loại bồn (ảnh của xưởng) → vẽ theo ảnh; còn lại (kể cả hình xem trước kích thước) vẽ theo hình học
    const [model] = C.tankModels(m.tank);
    if (model) return picSvg(m, model, o);
    const lg = o.size === 'lg';
    const W = o.w || (lg ? 300 : 64);
    const Hh = o.h || (lg ? 260 : 76);
    const geo = m.geo;
    const p = (geo && geo.parts) || {};
    const t = m.tank || {};
    const tiny = !lg && Math.min(W, Hh) < 64;
    // Lề phải cho nhãn vạch ngưỡng/mức hiện tại (chỉ ở hình lớn)
    const labelsR = o.marks !== false ? 118 : m.hasData ? 100 : 8;
    const pad = lg ? { t: 8, b: 4, l: 8, r: labelsR } : { t: 2, b: 1, l: 2, r: 2 };
    const id = 'tk' + ++seq;
    const steelH = `url(#${id}h)`, steelV = `url(#${id}v)`;

    // Mô hình (mm): kích thước thân + mái/chân/giá đỡ để vẽ
    let kind = p.kind;
    let D = p.D, Hb = p.H, L = p.L, hd = p.headDepth || 0, bh = p.bottomH || 0, bottom = p.bottom || 'flat';
    if (kind === 'table' || !kind) { kind = 'vcyl'; Hb = geo && geo.maxH > 0 ? geo.maxH : 1000; D = Hb * 0.72; bottom = 'flat'; bh = 0; }
    if (!(D > 0)) D = 1000;
    if (!(Hb > 0)) Hb = 1000;
    if (!(L > 0)) L = 2000;
    let FW, FH;
    const roofH = D * 0.12;
    const legClear = D * 0.24;
    const skirt = Math.max(D * 0.04, Hb * 0.03);
    if (kind === 'vcyl') { FW = D * 1.04; FH = roofH + Hb + (bottom === 'flat' ? skirt : bh + legClear); }
    else if (kind === 'hcyl') { FW = L + 2 * hd; FH = D * 1.2; }
    else { FW = L; FH = Hb * 1.12 + Hb * 0.04; }
    const aw = W - pad.l - pad.r, ah = Hh - pad.t - pad.b;
    const sc = Math.min(aw / FW, ah / FH) * (geo && geo.capacityL > 0 ? inFrame(C.pictureRatio(geo.capacityL / 1000), o) : 1);
    const fw = FW * sc, fh = FH * sc;
    const ox = pad.l + (aw - fw) / 2, oy = pad.t + (ah - fh);
    const ground = oy + fh;

    const pct = m.hasData ? Math.max(0, Math.min(100, m.pct || 0)) : 0;
    const tone = m.hasData ? (KN.ui.TONE_FILL[m.status] || 'accent') : 'none';
    let under = '', body = '', over = '';
    let shell = '', inner = null, codePos = null;
    const outline = 'class="tk-line"';

    if (kind === 'vcyl') {
      const bw = D * sc, x0 = ox + (fw - bw) / 2, x1 = x0 + bw, cx = x0 + bw / 2;
      const yTop = oy + roofH * sc, yJ = yTop + Hb * sc, yB = yJ + bh * sc;
      const legW = Math.max(1.6, bw * 0.05);
      if (bottom === 'flat') {
        // Chân đế (váy) dưới đáy phẳng
        under += `<rect class="tk-leg" x="${r1(x0 + bw * 0.06)}" y="${r1(yJ)}" width="${r1(bw * 0.88)}" height="${r1(Math.max(1, ground - yJ))}" ${outline}/>`;
      } else {
        // Hai chân đỡ + thanh giằng ngang, đế chân
        const legs = [x0 + bw * 0.05, x1 - bw * 0.05 - legW];
        if (!tiny) {
          const yb = yB + (ground - yB) * 0.45;
          under += `<rect class="tk-leg" x="${r1(legs[0] + legW / 2)}" y="${r1(yb)}" width="${r1(legs[1] - legs[0])}" height="${r1(Math.max(1.2, legW * 0.45))}"/>`;
        }
        legs.forEach((lx) => {
          under += `<rect class="tk-leg" x="${r1(lx)}" y="${r1(yJ - bw * 0.05)}" width="${r1(legW)}" height="${r1(ground - yJ + bw * 0.05)}" ${outline}/>`;
          if (!tiny) under += `<rect class="tk-leg" x="${r1(lx - legW * 0.5)}" y="${r1(ground - Math.max(1.5, legW * 0.45))}" width="${r1(legW * 2)}" height="${r1(Math.max(1.5, legW * 0.45))}"/>`;
        });
      }
      // Thân + mái côn + đáy
      shell = `M${r1(x0)},${r1(yTop)}L${r1(cx)},${r1(oy)}L${r1(x1)},${r1(yTop)}V${r1(yJ)}`;
      if (bottom === 'cone') {
        const r0 = Math.max((p.outletD || 0) / 2 * sc, bw * 0.05);
        shell += `L${r1(cx + r0)},${r1(yB)}H${r1(cx - r0)}L${r1(x0)},${r1(yJ)}Z`;
        under += `<rect class="tk-leg" x="${r1(cx - r0 * 0.7)}" y="${r1(yB - 0.5)}" width="${r1(r0 * 1.4)}" height="${r1(Math.max(2, bw * 0.05))}" ${outline}/>`;
      } else if (bh > 0) {
        shell += `A${r1(bw / 2)},${r1(bh * sc)} 0 0 1 ${r1(x0)},${r1(yJ)}Z`;
      } else shell += `H${r1(x0)}Z`;
      body += `<path d="${shell}" fill="${steelH}"/>`;
      // Mái sáng hơn, đường hàn cong (khối 3D), nắp người chui
      over += `<path class="tk-roof" d="M${r1(x0)},${r1(yTop)}L${r1(cx)},${r1(oy)}L${r1(x1)},${r1(yTop)}Z"/>`;
      if (!tiny) {
        over += `<path class="tk-seam" d="M${r1(x0)},${r1(yTop)}Q${r1(cx)},${r1(yTop + bw * 0.06)} ${r1(x1)},${r1(yTop)}"/>`;
        over += `<rect class="tk-leg" x="${r1(cx - bw * 0.07)}" y="${r1(oy - Math.max(1.5, bw * 0.03))}" width="${r1(bw * 0.14)}" height="${r1(Math.max(2, bw * 0.045))}" rx="1" ${outline}/>`;
      }
      inner = { x0, x1, top: yTop, base: yB, shade: 'h' };
      codePos = { x: cx, y: yTop + (yJ - yTop) * 0.3, size: bw * 0.2, maxW: bw * 0.66 };
    } else if (kind === 'hcyl') {
      const bw = fw, dh = D * sc, x0 = ox, yTop = oy, yBot = oy + dh;
      const hp = hd * sc;
      // Giá đỡ yên ngựa
      [0.2, 0.8].forEach((f) => {
        const cx = x0 + bw * f, tw = Math.max(4, bw * 0.06), bwid = Math.max(6, bw * 0.085);
        under += `<path class="tk-leg" d="M${r1(cx - tw)},${r1(yBot - dh * 0.14)}H${r1(cx + tw)}L${r1(cx + bwid)},${r1(ground)}H${r1(cx - bwid)}Z" ${outline}/>`;
      });
      const a = x0 + hp, b = x0 + bw - hp;
      shell = hp > 0.5
        ? `M${r1(a)},${r1(yTop)}H${r1(b)}A${r1(hp)},${r1(dh / 2)} 0 0 1 ${r1(b)},${r1(yBot)}H${r1(a)}A${r1(hp)},${r1(dh / 2)} 0 0 1 ${r1(a)},${r1(yTop)}Z`
        : `M${r1(x0 + 1)},${r1(yTop)}H${r1(x0 + bw - 1)}Q${r1(x0 + bw)},${r1(yTop)} ${r1(x0 + bw)},${r1(yTop + 1)}V${r1(yBot - 1)}Q${r1(x0 + bw)},${r1(yBot)} ${r1(x0 + bw - 1)},${r1(yBot)}H${r1(x0 + 1)}Q${r1(x0)},${r1(yBot)} ${r1(x0)},${r1(yBot - 1)}V${r1(yTop + 1)}Q${r1(x0)},${r1(yTop)} ${r1(x0 + 1)},${r1(yTop)}Z`;
      body += `<path d="${shell}" fill="${steelV}"/>`;
      if (!tiny) {
        [a, b].forEach((xx) => { if (hp > 0.5) over += `<line class="tk-seam" x1="${r1(xx)}" x2="${r1(xx)}" y1="${r1(yTop + 1)}" y2="${r1(yBot - 1)}"/>`; });
        over += `<rect class="tk-leg" x="${r1(x0 + bw * 0.45)}" y="${r1(yTop - Math.max(1.5, dh * 0.06))}" width="${r1(bw * 0.1)}" height="${r1(Math.max(2, dh * 0.07))}" rx="1" ${outline}/>`;
      }
      inner = { x0, x1: x0 + bw, top: yTop, base: yBot, shade: 'v' };
      codePos = { x: x0 + bw / 2, y: yTop + dh * 0.32, size: dh * 0.3, maxW: (b - a) * 0.6 };
    } else {
      // Bồn IBC: vỏ nhựa trắng đục trong khung thép, đặt trên pallet
      const bw = fw, x0 = ox, yTop = oy + Hb * 0.04 * sc, bh2 = Hb * sc, yBot = yTop + bh2;
      const rr = r1(Math.min(4, bw / 12));
      under += `<rect class="tk-leg" x="${r1(x0 + bw * 0.42)}" y="${r1(oy)}" width="${r1(bw * 0.16)}" height="${r1(Math.max(2, Hb * 0.05 * sc))}" rx="1" ${outline}/>`;
      shell = `M${r1(x0 + rr)},${r1(yTop)}H${r1(x0 + bw - rr)}Q${r1(x0 + bw)},${r1(yTop)} ${r1(x0 + bw)},${r1(yTop + rr)}V${r1(yBot - rr)}Q${r1(x0 + bw)},${r1(yBot)} ${r1(x0 + bw - rr)},${r1(yBot)}H${r1(x0 + rr)}Q${r1(x0)},${r1(yBot)} ${r1(x0)},${r1(yBot - rr)}V${r1(yTop + rr)}Q${r1(x0)},${r1(yTop)} ${r1(x0 + rr)},${r1(yTop)}Z`;
      body += `<path d="${shell}" fill="${steelV}"/>`;
      if (!tiny) {
        for (let i = 1; i < 4; i++) over += `<line class="tk-cage" x1="${r1(x0 + (bw * i) / 4)}" x2="${r1(x0 + (bw * i) / 4)}" y1="${r1(yTop)}" y2="${r1(yBot)}"/>`;
        for (let i = 1; i < 3; i++) over += `<line class="tk-cage" x1="${r1(x0)}" x2="${r1(x0 + bw)}" y1="${r1(yTop + (bh2 * i) / 3)}" y2="${r1(yTop + (bh2 * i) / 3)}"/>`;
      }
      over += `<rect class="tk-pallet" x="${r1(x0 - 1)}" y="${r1(yBot)}" width="${r1(bw + 2)}" height="${r1(Math.max(2, ground - yBot))}" ${outline}/>`;
      inner = { x0, x1: x0 + bw, top: yTop, base: yBot, shade: 'v' };
      codePos = { x: x0 + bw / 2, y: yTop + bh2 * 0.3, size: Math.min(bw, bh2) * 0.24, maxW: bw * 0.62 };
    }

    // Chất lỏng trong thân: theo chiều cao thật (mm) khi có hình học, không thì theo % dung tích
    const geoOk = !!(geo && geo.valid && geo.maxH > 0);
    const span = inner.base - inner.top;
    const yOfPct = (v) => {
      const f = Math.max(0, Math.min(100, v)) / 100;
      if (!geoOk) return inner.base - span * f;
      return Math.max(inner.top, inner.base - geo.heightAt(geo.capacityL * f) * sc);
    };
    let yLevel = null;
    if (pct > 0) {
      const hMm = geoOk && Number.isFinite(m.heightMm) && m.heightMm > 0 ? m.heightMm : null;
      yLevel = hMm != null ? Math.max(inner.top, inner.base - hMm * sc) : yOfPct(pct);
      // mức rất nhỏ vẫn thấy được một vệt
      yLevel = Math.min(yLevel, inner.base - Math.max(1.2, span * 0.012));
    }
    let liquid = '';
    if (yLevel != null) {
      const lx = r1(inner.x0 - 1), lw = r1(inner.x1 - inner.x0 + 2), ly = r1(yLevel), lh = r1(inner.base - yLevel + 1);
      liquid = `<g clip-path="url(#${id}c)"><rect class="liquid gl-${tone}" x="${lx}" y="${ly}" width="${lw}" height="${lh}"/>`
        + `<rect x="${lx}" y="${ly}" width="${lw}" height="${lh}" fill="url(#${id}s)"/>`
        + `<rect class="liquid-top" x="${lx}" y="${ly}" width="${lw}" height="${r1(Math.min(2, Math.max(1, span * 0.012)))}"/></g>`;
    }

    let label = '';
    const codeText = String(t.code || '');
    const fs = codePos ? Math.min(26, codePos.size, codePos.maxW / (Math.max(1, codeText.length) * 0.62)) : 0;
    if (o.code === true && !tiny && codeText && codeText.length <= 6 && fs >= 9) {
      label = `<text class="tk-code" x="${r1(codePos.x)}" y="${r1(codePos.y + fs * 0.36)}" font-size="${r1(fs)}" text-anchor="middle">${esc(t.code)}</text>`;
    }

    let marks = '';
    if (lg) {
      const labels = [];
      const mk = (v, text, cls) => {
        const yy = r1(yOfPct(v));
        marks += `<line class="mark ${cls}" x1="${r1(inner.x0)}" x2="${r1(inner.x1)}" y1="${yy}" y2="${yy}"/>`;
        labels.push({ y: yy, text, cls });
      };
      if (o.marks !== false && geoOk && m.status !== 'off') markList(m).forEach(([v, text, cls]) => mk(v, text, cls));
      if (m.hasData) labels.push({ y: r1(yLevel != null ? yLevel : inner.base), text: `Hiện tại ${fmt.pct(m.pct)}`, cls: 'mark-level' });
      marks += markLabels(labels, inner.x1, ox + fw + 14, Hh);
    }

    const off = m.status === 'off';
    const name = `Bồn ${t.code || ''}${off ? ' (không dùng)' : ''}`;
    const aria = m.hasData
      ? `${name}: ${fmt.pct(m.pct)} dung tích${m.heightMm != null ? `, mức ${fmt.mm(m.heightMm)}` : ''}`
      : `${name}: chưa có dữ liệu`;
    const picture = `${under}${body}${liquid}<path class="tk-shell" d="${shell}"/>${over}${label}`;
    const defs = `<defs>${grad(id + 'h', STEEL_H, 1, 0, 'sh')}${grad(id + 'v', STEEL_V, 0, 1, 'sv')}${grad(id + 's', inner.shade === 'h' ? SHADE_H : SHADE_V, inner.shade === 'h' ? 1 : 0, inner.shade === 'h' ? 0 : 1)}<clipPath id="${id}c"><path d="${shell}"/></clipPath></defs>`;
    const cls = `tank-svg ${lg ? 'lg' : tiny ? 'xs' : 'sm'}${m.hasData ? '' : ' is-empty'}`;
    return raw(`<svg class="${cls}" width="${W}" height="${Hh}" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="${esc(aria)}">${defs}${off ? offMark(picture, { x: ox, y: oy, w: fw, h: fh }) : picture}${marks}</svg>`);
  }

  /**
   * Thẻ bồn: số bồn, nút gạt bật / tắt dùng bồn + nhãn trạng thái, tên gọi bồn pasti (P5, PC…) hoặc tên từng bồn của mã
   * gồm nhiều bồn (6m3, 20m3 — mỗi bồn một thẻ), hình bồn, số liệu
   * (% dung tích lớn, tồn kg, thể tích), ngưỡng cảnh báo đang bật và nút nạp. Cả thẻ là liên kết tới trang chi tiết bồn.
   * Bồn không dùng: hình mờ có dấu ✕ đỏ, nhãn "Không dùng", không có ngưỡng cảnh báo và nút nạp.
   * o: { size: 'md' | 'lg' }
   */
  function station(m, o = {}) {
    const { html, icon } = KN.ui;
    const t = m.tank;
    const lg = o.size === 'lg';
    const s = C.STATUS[m.status] || C.STATUS.nodata;
    const href = '#/tank/' + encodeURIComponent(t.id);
    const vol = m.hasData ? Math.max(0, m.volL || 0) : null;
    const m3 = (m.capL || 0) >= 1000;
    const volText = vol == null ? null : m3 ? fmt.fixed(vol / 1000, vol >= 100000 ? 1 : 2) : fmt.n(vol, 0);
    const kgText = m.hasData ? fmt.n(m.balanceKg, Math.abs(m.balanceKg) >= 100 ? 0 : 1) : null;
    const label = C.tankLabel(t);
    const kind = C.TANK_KINDS[C.tankKind(t)].label;
    const hit = m.status === 'low' || m.status === 'critical';
    const off = m.status === 'off';
    const figs = m.hasData
      ? html`<dl class="st-figs">
          <div class="st-pct"><dt class="sr-only">Mức theo dung tích</dt><dd>${fmt.fixed(m.pct, 1)}<small>%</small></dd></div>
          <div class="st-kv"><dt>Tồn</dt><dd>${kgText}<small>kg</small></dd></div>
          <div class="st-kv"><dt>Thể tích</dt><dd>${volText}<small>${m3 ? 'm³' : 'L'}</small></dd></div>
        </dl>`
      : off
        ? html`<div class="st-figs st-none"><strong>Đang tắt</strong><span>Không theo dõi, không cảnh báo.${KN.api.can.write() ? ' Bấm nút gạt để dùng lại.' : ''}</span></div>`
        : html`<div class="st-figs st-none"><strong>Chưa có số liệu</strong><span>Ghi lần nạp đầu hoặc đo mức để bắt đầu theo dõi.</span></div>`;
    return html`
      <article class="station status-${m.status}${lg ? ' lg' : ''}">
        <header class="st-head">
          <div class="st-id">
            <a class="st-code" href="${href}" aria-label="Bồn ${t.code}${label ? ` (${label})` : ''}, loại ${kind}: xem chi tiết">${t.code}</a>
            <div class="st-mat">${[label, label.includes(kind) ? '' : kind].filter(Boolean).join(' · ')}</div>
          </div>
          <div class="st-state">${KN.ui.useSwitch(t)}<span class="flag tone-${s.tone}">${icon(s.icon)}<span>${s.label}</span></span></div>
        </header>
        <div class="st-body">
          <div class="st-tank">${tankSvg(m, { w: lg ? 100 : 88, h: lg ? 136 : 118, spread: 1 })}</div>
          ${figs}
        </div>
        ${off ? '' : html`<footer class="st-foot">
          ${m.alert ? html`<span class="st-alert${hit ? ' is-hit' : ''}" title="${KN.ui.alertText(m.alert)}">${icon('bell')}<span>${KN.ui.alertText(m.alert)}</span></span>` : html`<span></span>`}
          ${m.status === 'over' ? '' : html`<button type="button" class="btn btn-sm" data-action="refill" data-tank="${t.id}" aria-label="Nạp liệu bồn ${C.tankRef(t)}">${icon('refill')}Nạp liệu</button>`}
        </footer>`}
      </article>`;
  }

  KN.charts = { barChart, lineChart, tankSvg, picImg, station };
})();
