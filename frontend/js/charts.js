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
      const d0 = new Date(x0);
      d0.setHours(0, 0, 0, 0);
      if (d0.getTime() < x0) d0.setDate(d0.getDate() + 1);
      if (step === 7) while (d0.getDay() !== 1) d0.setDate(d0.getDate() + 1);
      for (let g = 0; d0.getTime() <= x1 && g < 400; g++) {
        const xx = r1(X(d0.getTime()));
        if (xx > m.l + 12 && xx < W - m.r - 12) s += `<text class="tick" x="${xx}" y="${H - 9}" text-anchor="middle">${KN.ui.pad(d0.getDate())}/${KN.ui.pad(d0.getMonth() + 1)}</text>`;
        d0.setDate(d0.getDate() + step);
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
   * Hình bồn kiểu màn hình điều khiển (SCADA/HMI): thân thép không gỉ ánh kim, mái côn, đáy côn có
   * chân đỡ, bồn nằm ngang trên giá đỡ, bồn IBC trong khung thép; ống thủy (sight glass) bên thân
   * hiển thị % dung tích, tô màu theo trạng thái (luôn có nhãn trạng thái đi kèm ở nơi hiển thị).
   * Tỷ lệ thân bồn theo kích thước thật. m: chỉ số từ store.metrics() (hoặc đối tượng giả cùng dạng);
   * o: { w, h, size: 'sm' | 'lg', marks: false để ẩn vạch ngưỡng, code: false để ẩn số bồn trên thân }
   */
  const METAL_H = [[0, '#4f5a6a'], [0.12, '#8d98a8'], [0.3, '#dfe5ec'], [0.42, '#f7f9fb'], [0.56, '#d3dae3'], [0.78, '#98a3b2'], [0.92, '#6c7787'], [1, '#4a5463']];
  const METAL_V = [[0, '#f4f7fa'], [0.28, '#dbe1e8'], [0.62, '#a6b0be'], [0.86, '#7a8595'], [1, '#56606f']];
  const grad = (id, stops, x2, y2) => `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`;

  function tankSvg(m, o = {}) {
    const lg = o.size === 'lg';
    const W = o.w || (lg ? 300 : 64);
    const Hh = o.h || (lg ? 260 : 76);
    const geo = m.geo;
    const p = (geo && geo.parts) || {};
    const t = m.tank || {};
    const tiny = !lg && Math.min(W, Hh) < 64;
    // Lề phải cho nhãn vạch ngưỡng/mức hiện tại (chỉ ở hình lớn)
    const labelsR = o.marks !== false ? 122 : m.hasData ? 104 : 8;
    const pad = lg ? { t: 8, b: 4, l: 8, r: labelsR } : { t: 2, b: 1, l: 2, r: 2 };
    const id = 'tk' + ++seq;
    const metalH = `url(#${id}h)`, metalV = `url(#${id}v)`;

    // Mô hình (mm): kích thước thân + mái/chân/giá đỡ để vẽ
    let kind = p.kind;
    let D = p.D, Hb = p.H, L = p.L, hd = p.headDepth || 0, bh = p.bottomH || 0, bottom = p.bottom || 'flat';
    if (kind === 'table' || !kind) { kind = 'vcyl'; Hb = geo && geo.maxH > 0 ? geo.maxH : 1000; D = Hb * 0.72; bottom = 'flat'; bh = 0; }
    if (!(D > 0)) D = 1000;
    if (!(Hb > 0)) Hb = 1000;
    if (!(L > 0)) L = 2000;
    let FW, FH;
    const roofH = D * 0.13;
    const legClear = D * 0.24;
    const skirt = Math.max(D * 0.05, Hb * 0.035);
    if (kind === 'vcyl') { FW = D * 1.04; FH = roofH + Hb + (bottom === 'flat' ? skirt : bh + legClear); }
    else if (kind === 'hcyl') { FW = L + 2 * hd; FH = D * 1.2; }
    else { FW = L; FH = Hb * 1.12 + Hb * 0.04; }
    const aw = W - pad.l - pad.r, ah = Hh - pad.t - pad.b;
    const sc = Math.min(aw / FW, ah / FH);
    const fw = FW * sc, fh = FH * sc;
    const ox = pad.l + (aw - fw) / 2, oy = pad.t + (ah - fh);
    const ground = oy + fh;

    const pct = m.hasData ? Math.max(0, Math.min(100, m.pct || 0)) : 0;
    const tone = m.hasData ? (KN.ui.TONE_FILL[m.status] || 'accent') : 'none';
    let body = '', glass = null, codePos = null;
    const outline = 'class="tk-line"';

    if (kind === 'vcyl') {
      const bw = D * sc, x0 = ox + (fw - bw) / 2, x1 = x0 + bw, cx = x0 + bw / 2;
      const yTop = oy + roofH * sc, yJ = yTop + Hb * sc, yB = yJ + bh * sc;
      const legW = Math.max(1.6, bw * 0.055);
      if (bottom === 'flat') {
        // Chân đế (váy) dưới đáy phẳng
        body += `<rect x="${r1(x0 + bw * 0.05)}" y="${r1(yJ)}" width="${r1(bw * 0.9)}" height="${r1(Math.max(1, ground - yJ))}" fill="#5b6676" ${outline}/>`;
      } else {
        // Hai chân đỡ + thanh giằng ngang phía dưới đáy, đế chân
        const legs = [x0 + bw * 0.04, x1 - bw * 0.04 - legW];
        if (!tiny) {
          const yb = yB + (ground - yB) * 0.45;
          body += `<rect x="${r1(legs[0] + legW / 2)}" y="${r1(yb)}" width="${r1(legs[1] - legs[0])}" height="${r1(Math.max(1.2, legW * 0.5))}" fill="#6c7787"/>`;
        }
        legs.forEach((lx) => {
          body += `<rect x="${r1(lx)}" y="${r1(yJ - bw * 0.05)}" width="${r1(legW)}" height="${r1(ground - yJ + bw * 0.05)}" fill="${metalH}" ${outline}/>`;
          if (!tiny) body += `<rect x="${r1(lx - legW * 0.5)}" y="${r1(ground - Math.max(1.5, legW * 0.45))}" width="${r1(legW * 2)}" height="${r1(Math.max(1.5, legW * 0.45))}" fill="#5b6676"/>`;
        });
      }
      // Thân + mái côn + đáy
      let shell = `M${r1(x0)},${r1(yTop)}L${r1(cx)},${r1(oy)}L${r1(x1)},${r1(yTop)}V${r1(yJ)}`;
      if (bottom === 'cone') {
        const r0 = Math.max((p.outletD || 0) / 2 * sc, bw * 0.05);
        shell += `L${r1(cx + r0)},${r1(yB)}H${r1(cx - r0)}L${r1(x0)},${r1(yJ)}Z`;
        body += `<rect x="${r1(cx - r0 * 0.7)}" y="${r1(yB - 0.5)}" width="${r1(r0 * 1.4)}" height="${r1(Math.max(2, bw * 0.06))}" fill="#6c7787" ${outline}/>`;
      } else if (bh > 0) {
        shell += `A${r1(bw / 2)},${r1(bh * sc)} 0 0 1 ${r1(x0)},${r1(yJ)}Z`;
      } else shell += `H${r1(x0)}Z`;
      body += `<path d="${shell}" fill="${metalH}" ${outline}/>`;
      // Mái sáng hơn, đường hàn cong (khối 3D), nắp người chui
      body += `<path d="M${r1(x0)},${r1(yTop)}L${r1(cx)},${r1(oy)}L${r1(x1)},${r1(yTop)}Z" fill="#ffffff" opacity=".18"/>`;
      if (!tiny) {
        body += `<path class="tk-seam" d="M${r1(x0)},${r1(yTop)}Q${r1(cx)},${r1(yTop + bw * 0.07)} ${r1(x1)},${r1(yTop)}"/>`;
        body += `<path class="tk-seam" d="M${r1(x0)},${r1(yJ)}Q${r1(cx)},${r1(yJ + bw * 0.08)} ${r1(x1)},${r1(yJ)}"/>`;
        // Đường hàn vòng thân (chỉ ở hình lớn để không đè lên số bồn)
        if (lg) {
          [0.2, 0.8].forEach((f) => {
            const yy = yTop + (yJ - yTop) * f;
            body += `<path class="tk-band" d="M${r1(x0)},${r1(yy)}Q${r1(cx)},${r1(yy + bw * 0.06)} ${r1(x1)},${r1(yy)}"/>`;
          });
        }
        body += `<rect x="${r1(cx - bw * 0.07)}" y="${r1(oy - Math.max(1.5, bw * 0.035))}" width="${r1(bw * 0.14)}" height="${r1(Math.max(2, bw * 0.05))}" rx="1" fill="#7c8797" ${outline}/>`;
      }
      const gw = Math.max(tiny ? 3.5 : 5, bw * 0.12);
      glass = { x: x0 + bw * 0.74 - gw / 2, y0: yTop + (yJ - yTop) * 0.08, y1: yJ - (yJ - yTop) * 0.05, w: gw };
      codePos = { x: x0 + bw * 0.36, y: yTop + (yJ - yTop) * 0.46, size: bw * 0.2, maxW: bw * 0.6 };
    } else if (kind === 'hcyl') {
      const bw = fw, dh = D * sc, x0 = ox, yTop = oy, yBot = oy + dh;
      const hp = hd * sc;
      // Giá đỡ yên ngựa
      [0.2, 0.8].forEach((f) => {
        const cx = x0 + bw * f, tw = Math.max(4, bw * 0.06), bwid = Math.max(6, bw * 0.085);
        body += `<path d="M${r1(cx - tw)},${r1(yBot - dh * 0.14)}H${r1(cx + tw)}L${r1(cx + bwid)},${r1(ground)}H${r1(cx - bwid)}Z" fill="#5f6a7a" ${outline}/>`;
      });
      const a = x0 + hp, b = x0 + bw - hp;
      const shell = hp > 0.5
        ? `M${r1(a)},${r1(yTop)}H${r1(b)}A${r1(hp)},${r1(dh / 2)} 0 0 1 ${r1(b)},${r1(yBot)}H${r1(a)}A${r1(hp)},${r1(dh / 2)} 0 0 1 ${r1(a)},${r1(yTop)}Z`
        : `M${r1(x0 + 1)},${r1(yTop)}H${r1(x0 + bw - 1)}Q${r1(x0 + bw)},${r1(yTop)} ${r1(x0 + bw)},${r1(yTop + 1)}V${r1(yBot - 1)}Q${r1(x0 + bw)},${r1(yBot)} ${r1(x0 + bw - 1)},${r1(yBot)}H${r1(x0 + 1)}Q${r1(x0)},${r1(yBot)} ${r1(x0)},${r1(yBot - 1)}V${r1(yTop + 1)}Q${r1(x0)},${r1(yTop)} ${r1(x0 + 1)},${r1(yTop)}Z`;
      body += `<path d="${shell}" fill="${metalV}" ${outline}/>`;
      if (!tiny) {
        [a, b].forEach((xx) => { if (hp > 0.5) body += `<line class="tk-seam" x1="${r1(xx)}" x2="${r1(xx)}" y1="${r1(yTop + 1)}" y2="${r1(yBot - 1)}"/>`; });
        [1 / 3, 2 / 3].forEach((f) => { body += `<line class="tk-band" x1="${r1(a + (b - a) * f)}" x2="${r1(a + (b - a) * f)}" y1="${r1(yTop + 1)}" y2="${r1(yBot - 1)}"/>`; });
        body += `<rect x="${r1(x0 + bw * 0.45)}" y="${r1(yTop - Math.max(1.5, dh * 0.06))}" width="${r1(bw * 0.1)}" height="${r1(Math.max(2, dh * 0.07))}" rx="1" fill="#7c8797" ${outline}/>`;
      }
      const gw = Math.max(tiny ? 3.5 : 5, dh * 0.11);
      glass = { x: a + (b - a) * 0.72 - gw / 2, y0: yTop + dh * 0.12, y1: yBot - dh * 0.12, w: gw };
      codePos = { x: a + (b - a) * 0.36, y: yTop + dh * 0.5, size: dh * 0.34, maxW: (b - a) * 0.6 };
    } else {
      // Bồn IBC: vỏ nhựa trắng đục trong khung thép, đặt trên pallet
      const bw = fw, x0 = ox, yTop = oy + Hb * 0.04 * sc, bh2 = Hb * sc, yBot = yTop + bh2;
      body += `<rect x="${r1(x0 + bw * 0.42)}" y="${r1(oy)}" width="${r1(bw * 0.16)}" height="${r1(Math.max(2, Hb * 0.05 * sc))}" rx="1" fill="#7c8797" ${outline}/>`;
      body += `<rect x="${r1(x0)}" y="${r1(yTop)}" width="${r1(bw)}" height="${r1(bh2)}" rx="${r1(Math.min(4, bw / 12))}" fill="url(#${id}p)" ${outline}/>`;
      if (!tiny) {
        for (let i = 1; i < 4; i++) body += `<line class="tk-cage" x1="${r1(x0 + (bw * i) / 4)}" x2="${r1(x0 + (bw * i) / 4)}" y1="${r1(yTop)}" y2="${r1(yBot)}"/>`;
        for (let i = 1; i < 3; i++) body += `<line class="tk-cage" x1="${r1(x0)}" x2="${r1(x0 + bw)}" y1="${r1(yTop + (bh2 * i) / 3)}" y2="${r1(yTop + (bh2 * i) / 3)}"/>`;
      }
      body += `<rect x="${r1(x0 - 1)}" y="${r1(yBot)}" width="${r1(bw + 2)}" height="${r1(Math.max(2, ground - yBot))}" fill="#6b5a45" ${outline}/>`;
      const gw = Math.max(tiny ? 3.5 : 5, bw * 0.08);
      glass = { x: x0 + bw * 0.78 - gw / 2, y0: yTop + bh2 * 0.07, y1: yBot - bh2 * 0.06, w: gw };
      codePos = { x: x0 + bw * 0.38, y: yTop + bh2 * 0.42, size: Math.min(bw, bh2) * 0.26, maxW: bw * 0.62 };
    }

    // Ống thủy: nền sáng, cột chất lỏng theo % dung tích, vạch ngưỡng
    const g = glass;
    const gh = g.y1 - g.y0;
    const yAt = (v) => g.y1 - (gh * Math.max(0, Math.min(100, v))) / 100;
    let gl = `<rect class="tk-glass" x="${r1(g.x)}" y="${r1(g.y0)}" width="${r1(g.w)}" height="${r1(gh)}" rx="${r1(Math.min(2, g.w / 3))}"/>`;
    if (pct > 0) gl += `<rect class="liquid gl-${tone}" x="${r1(g.x + 0.75)}" y="${r1(yAt(pct))}" width="${r1(g.w - 1.5)}" height="${r1(g.y1 - yAt(pct) - 0.75)}" rx="${r1(Math.min(1.5, g.w / 4))}"/>`;
    gl += `<rect x="${r1(g.x + g.w * 0.18)}" y="${r1(g.y0 + 1)}" width="${r1(Math.max(0.8, g.w * 0.16))}" height="${r1(gh - 2)}" fill="#ffffff" opacity=".45"/>`;

    let label = '';
    const codeText = String(t.code || '');
    const fs = codePos ? Math.min(30, codePos.size, codePos.maxW / (Math.max(1, codeText.length) * 0.62)) : 0;
    if (o.code !== false && !tiny && codeText && codeText.length <= 6 && fs >= 9) {
      label = `<text class="tk-code" x="${r1(codePos.x)}" y="${r1(codePos.y + fs * 0.36)}" font-size="${r1(fs)}" text-anchor="middle">${esc(t.code)}</text>`;
    }

    let marks = '';
    if (lg) {
      const labels = [];
      const mk = (v, text, cls) => {
        const yy = r1(yAt(v));
        marks += `<line class="mark ${cls}" x1="${r1(g.x - 3)}" x2="${r1(g.x + g.w + 3)}" y1="${yy}" y2="${yy}"/>`;
        labels.push({ y: yy, text, cls });
      };
      if (o.marks !== false && geo && geo.valid) {
        mk(t.maxFillPct || 95, `Tối đa ${fmt.n(t.maxFillPct || 95, 0)}%`, 'mark-max');
        mk(t.lowPct || 20, `Thấp ${fmt.n(t.lowPct || 20, 0)}%`, 'mark-low');
        if (t.critPct > 0) mk(t.critPct, `Rất thấp ${fmt.n(t.critPct, 0)}%`, 'mark-crit');
      }
      if (m.hasData) labels.push({ y: r1(yAt(pct)), text: `Hiện tại ${fmt.pct(m.pct)}`, cls: 'mark-level' });
      labels.sort((a, b) => a.y - b.y);
      const gap = 15;
      const ly = labels.map((l) => l.y);
      for (let i = 1; i < ly.length; i++) if (ly[i] - ly[i - 1] < gap) ly[i] = ly[i - 1] + gap;
      const over = ly.length ? ly[ly.length - 1] - (Hh - 6) : 0;
      if (over > 0) for (let i = 0; i < ly.length; i++) ly[i] -= over;
      for (let i = ly.length - 2; i >= 0; i--) if (ly[i + 1] - ly[i] < gap) ly[i] = ly[i + 1] - gap;
      const lx = ox + fw + 14;
      labels.forEach((l, i) => {
        marks += `<path class="leader" d="M${r1(g.x + g.w + 4)},${l.y}L${r1(lx - 3)},${r1(ly[i])}"/>`;
        marks += `<text class="mark-text ${l.cls}" x="${r1(lx)}" y="${r1(ly[i] + 4)}">${esc(l.text)}</text>`;
      });
    }

    const aria = m.hasData
      ? `Bồn ${t.code || ''}: ${fmt.pct(m.pct)} dung tích${m.heightMm != null ? `, mức ${fmt.mm(m.heightMm)}` : ''}`
      : `Bồn ${t.code || ''}: chưa có dữ liệu`;
    const defs = `<defs>${grad(id + 'h', METAL_H, 1, 0)}${grad(id + 'v', METAL_V, 0, 1)}${grad(id + 'p', [[0, '#f8fafc'], [0.6, '#e2e8f0'], [1, '#c7d0db']], 1, 0)}</defs>`;
    return raw(`<svg class="tank-svg ${lg ? 'lg' : tiny ? 'xs' : 'sm'}" width="${W}" height="${Hh}" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="${esc(aria)}">${defs}${body}${label}${gl}${marks}</svg>`);
  }

  /**
   * Trạm bồn kiểu HMI: số bồn, cờ trạng thái, hình bồn, ô LED (% dung tích · thể tích · tồn kg),
   * nguyên liệu, số ngày đủ dùng và nút nạp. Cả thẻ là liên kết tới trang chi tiết bồn.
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
    const led = (label, v, unit) => html`<div class="led${v == null ? ' off' : ''}"><dt class="sr-only">${label}</dt><dd><b>${v == null ? '--,-' : v}</b><i>${unit}</i></dd></div>`;
    const warnDays = KN.store.settings.forecastWarnDays;
    const finite = m.daysLeft != null && Number.isFinite(m.daysLeft);
    const soon = finite && m.daysLeft <= warnDays;
    const days = !m.hasData ? 'Chưa đo kiểm' : m.daysLeft == null ? 'Chưa đủ số liệu tiêu thụ' : finite ? 'Còn ' + fmt.days(m.daysLeft) : 'Không tiêu thụ';
    const mat = m.material ? m.material.name : 'Chưa gán nguyên liệu';
    return html`
      <article class="station status-${m.status}${lg ? ' lg' : ''}">
        <header class="st-head">
          <a class="st-code" href="${href}" aria-label="Bồn ${t.code}, ${mat}: xem chi tiết">${t.code}</a>
          <span class="flag tone-${s.tone}">${icon(s.icon)}<span>${s.label}</span></span>
        </header>
        <div class="st-body">
          <div class="st-tank">${tankSvg(m, { w: lg ? 100 : 84, h: lg ? 132 : 112 })}</div>
          <div class="st-figs">
            <dl class="leds${lg ? ' lg' : ''}">
              ${led('Mức theo dung tích', m.hasData ? fmt.fixed(m.pct, 1) : null, '%')}
              ${led('Thể tích', volText, m3 ? 'm³' : 'L')}
              ${led('Tồn', kgText, 'kg')}
            </dl>
          </div>
        </div>
        <div class="st-mat" title="${mat}">${mat}</div>
        <footer class="st-foot">
          <span class="st-days${soon ? ' is-soon' : ''}">${icon('clock')}<span>${days}</span></span>
          ${m.status === 'over' ? '' : html`<button type="button" class="btn btn-sm" data-action="refill" data-tank="${t.id}" aria-label="Nạp liệu bồn ${t.code}">${icon('refill')}Nạp liệu</button>`}
        </footer>
      </article>`;
  }

  KN.charts = { barChart, lineChart, tankSvg, station };
})();
