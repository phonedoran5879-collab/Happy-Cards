// 카드 일러스트 직접 그리기 도구 (운영자용)
// openDraw({ base, mode: 'art' | 'mask', title }) → Promise<dataURL | null>
const PALETTE = ['#000000', '#3a3a3a', '#7a7a7a', '#c8c8c8', '#ffffff', '#5a2a12', '#a0522d', '#e0a060', '#ffe0b8',
  '#ff3b3b', '#ff8a3b', '#ffd23b', '#9be23b', '#2fbf4a', '#1f8a6a', '#3bd8ff', '#2a6aff', '#2a2a9a', '#8a3bff', '#ff3bd5', '#ff8fc0', '#ffd700', '#c0c0c0', '#00ffa3'];
const TOOLS = [
  ['brush', '🖌️', '붓'], ['pencil', '✏️', '연필 (픽셀)'], ['marker', '🖍️', '형광펜'], ['spray', '💨', '스프레이'], ['glow', '✨', '빛 붓'],
  ['eraser', '🧽', '지우개'], ['fill', '🪣', '채우기'], ['picker', '💧', '스포이드'],
  ['line', '📏', '직선'], ['rect', '⬛', '사각형'], ['ellipse', '⚪', '원'], ['star', '⭐', '별'], ['grad', '🌈', '그라데이션'],
];
let W = 880, H = 600;

export function openDraw({ base = '', mode = 'art', title = '카드 일러스트 그리기', guide = '' } = {}) {
  // 홀로 모양은 카드 비율 그대로, 카드를 밑그림으로 깔고 그 위에 칠함
  if (mode === 'mask') { W = 500; H = 700; } else { W = 880; H = 600; }
  return new Promise(resolve => {
    const ov = document.createElement('div'); ov.className = 'modal draw-modal';
    ov.innerHTML = `
      <div class="draw-wrap panel">
        <div class="draw-head"><b class="px">🎨 ${title}</b><span class="dim small">${mode === 'mask' ? '흰색으로 칠한 부분이 홀로그램으로 빛납니다' : 'Ctrl+Z 되돌리기 · Ctrl+Y 다시하기 · [ ] 붓 크기 · 휠: 크기'}</span>
          <div class="grow"></div><button class="ghost sm" data-a="cancel">취소</button><button class="gold" data-a="ok">✔ 카드에 넣기</button></div>
        <div class="draw-body">
          <div class="draw-tools"></div>
          <div class="draw-stage ${mode === 'mask' ? 'mask' : ''}">${guide ? `<img class="dguide" src="${guide}">` : ''}<canvas class="dc"></canvas><canvas class="dp"></canvas></div>
          <div class="draw-side">
            <div class="fld"><label>색</label><div class="row"><input type="color" class="dcol" value="${mode === 'mask' ? '#ffffff' : '#ff3b3b'}"><input type="color" class="dcol2" value="#2a6aff" title="보조색 (그라데이션)"><button class="ghost sm" data-a="swap">⇄</button></div></div>
            <div class="swatches"></div>
            <div class="fld"><label>크기 <span class="szv">16</span></label><input type="range" class="dsz" min="1" max="120" value="16"></div>
            <div class="fld"><label>불투명도 <span class="opv">100</span>%</label><input type="range" class="dop" min="5" max="100" value="100"></div>
            <div class="fld"><label>부드러움 <span class="hdv">0</span>%</label><input type="range" class="dhd" min="0" max="100" value="0"></div>
            ${guide ? `<div class="fld"><label>밑그림(카드) 보이기 <span class="gdv">60</span>%</label><input type="range" class="dgd" min="0" max="100" value="60"></div><div class="small dim">흰색으로 칠한 곳이 반짝여요. 회색은 은은하게.</div>` : ''}
            <label class="row small"><input type="checkbox" class="dfill"> 도형 채우기</label>
            <label class="row small"><input type="checkbox" class="dsym"> 좌우 대칭 그리기</label>
            <label class="row small"><input type="checkbox" class="dgrid"> 픽셀 격자 보기</label>
            <div class="row wrap">
              <button class="ghost sm" data-a="undo">↶ 되돌리기</button><button class="ghost sm" data-a="redo">↷ 다시</button>
              <button class="ghost sm" data-a="bg">배경 채우기</button><button class="ghost sm" data-a="clear">전체 지우기</button>
              <button class="ghost sm" data-a="flip">좌우 반전</button><button class="ghost sm" data-a="import">사진 불러오기</button>
            </div>
            <input type="file" accept="image/*" class="dfile" hidden>
          </div>
        </div>
      </div>`;
    document.body.appendChild(ov);
    const $ = s => ov.querySelector(s);
    const cv = $('.dc'), pv = $('.dp'); cv.width = pv.width = W; cv.height = pv.height = H;
    for (const c of [cv, pv, $('.dguide')]) if (c) c.style.aspectRatio = `${W}/${H}`;
    if ($('.dgd')) $('.dgd').oninput = e => { $('.dguide').style.opacity = e.target.value / 100; $('.gdv').textContent = e.target.value; };
    const g = cv.getContext('2d', { willReadFrequently: true }), pg = pv.getContext('2d');
    let tool = 'brush', size = 16, opacity = 1, soft = 0, color = $('.dcol').value, color2 = $('.dcol2').value;
    const undo = [], redo = [];
    const snap = () => { undo.push(g.getImageData(0, 0, W, H)); if (undo.length > 40) undo.shift(); redo.length = 0; };
    g.fillStyle = mode === 'mask' ? '#000' : '#ffffff'; g.fillRect(0, 0, W, H);
    if (base) {
      const im = new Image(); im.crossOrigin = 'anonymous';
      im.onload = () => { const s = Math.max(W / im.width, H / im.height); g.drawImage(im, (W - im.width * s) / 2, (H - im.height * s) / 2, im.width * s, im.height * s); };
      im.src = base;
    }
    // 도구 버튼
    const tb = $('.draw-tools');
    for (const [id, ic, lb] of TOOLS) {
      const b = document.createElement('button'); b.className = 'tool' + (id === tool ? ' on' : ''); b.title = lb; b.innerHTML = `<span>${ic}</span><small>${lb}</small>`;
      b.onclick = () => { tool = id; tb.querySelectorAll('.tool').forEach(x => x.classList.toggle('on', x === b)); };
      tb.appendChild(b);
    }
    const sw = $('.swatches');
    const setColor = c => { color = c; $('.dcol').value = c; };
    for (const c of (mode === 'mask' ? ['#000000', '#404040', '#808080', '#c0c0c0', '#ffffff'] : PALETTE)) {
      const b = document.createElement('button'); b.className = 'sw'; b.style.background = c; b.onclick = () => setColor(c); sw.appendChild(b);
    }
    $('.dcol').oninput = e => { color = e.target.value; };
    $('.dcol2').oninput = e => { color2 = e.target.value; };
    const setSize = v => { size = Math.max(1, Math.min(120, v)); $('.dsz').value = size; $('.szv').textContent = size; };
    $('.dsz').oninput = e => setSize(+e.target.value);
    $('.dop').oninput = e => { opacity = e.target.value / 100; $('.opv').textContent = e.target.value; };
    $('.dhd').oninput = e => { soft = e.target.value / 100; $('.hdv').textContent = e.target.value; };
    $('.dgrid').onchange = e => ov.querySelector('.draw-stage').classList.toggle('grid', e.target.checked);

    const pos = e => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height, p: e.pressure || 0.5 }; };
    const sym = () => $('.dsym').checked;
    function stamp(ctx, x, y, s, p) {
      const r = Math.max(0.5, s * (0.5 + p) / 2);
      if (tool === 'pencil') { const q = Math.max(1, Math.round(s / 2)); ctx.fillRect(Math.floor(x / q) * q, Math.floor(y / q) * q, q, q); return; }
      if (tool === 'spray') { for (let i = 0; i < s * 1.5; i++) { const a = Math.random() * 6.283, d = Math.random() * s; ctx.fillRect(x + Math.cos(a) * d, y + Math.sin(a) * d, 1.4, 1.4); } return; }
      if (soft > 0 || tool === 'glow') {
        const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
        const col = ctx.fillStyle;
        gr.addColorStop(0, col); gr.addColorStop(Math.max(0, 1 - (tool === 'glow' ? 0.9 : soft)), col); gr.addColorStop(1, hexA(col, 0));
        ctx.save(); ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill(); ctx.restore(); return;
      }
      ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
    }
    function hexA(c, a) {
      if (c.startsWith('#')) { const n = parseInt(c.slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; }
      return c.replace(/rgba?\(([^)]+)\)/, (m, v) => { const p = v.split(',').slice(0, 3); return `rgba(${p.join(',')},${a})`; });
    }
    function setup(ctx) {
      ctx.globalAlpha = tool === 'marker' ? opacity * 0.35 : tool === 'glow' ? opacity * 0.5 : opacity;
      ctx.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : tool === 'glow' ? 'lighter' : 'source-over';
      ctx.fillStyle = ctx.strokeStyle = tool === 'eraser' ? '#000' : color;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    }
    let down = null, last = null, stroke = null;
    function drawSeg(a, b) {
      const d = Math.hypot(b.x - a.x, b.y - a.y), step = tool === 'spray' ? Math.max(3, size / 2) : Math.max(1, size / 6);
      for (let t = 0; t <= d; t += step) {
        const x = a.x + (b.x - a.x) * t / (d || 1), y = a.y + (b.y - a.y) * t / (d || 1), p = a.p + (b.p - a.p) * t / (d || 1);
        stamp(stroke, x, y, size, p); if (sym()) stamp(stroke, W - x, y, size, p);
      }
    }
    // 획은 임시 캔버스에 그린 뒤 한 번에 합성 (불투명도 겹침 방지)
    const tmp = document.createElement('canvas'); tmp.width = W; tmp.height = H; const tg = tmp.getContext('2d');
    function shapePath(ctx, a, b) {
      ctx.beginPath();
      if (tool === 'line') { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
      else if (tool === 'rect') ctx.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      else if (tool === 'ellipse') ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2 + 0.1, Math.abs(b.y - a.y) / 2 + 0.1, 0, 0, 6.283);
      else if (tool === 'star') { const R = Math.hypot(b.x - a.x, b.y - a.y); for (let i = 0; i < 10; i++) { const r = i % 2 ? R * 0.45 : R, an = i / 10 * 6.283 - Math.PI / 2; ctx.lineTo(a.x + Math.cos(an) * r, a.y + Math.sin(an) * r); } ctx.closePath(); }
    }
    function drawShape(ctx, a, b) {
      setup(ctx); ctx.lineWidth = size;
      if (tool === 'grad') {
        const gr = ctx.createLinearGradient(a.x, a.y, b.x, b.y); gr.addColorStop(0, color); gr.addColorStop(1, color2);
        ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H); return;
      }
      shapePath(ctx, a, b);
      if ($('.dfill').checked && tool !== 'line') ctx.fill(); else ctx.stroke();
      if (sym()) { const m = p => ({ x: W - p.x, y: p.y }); shapePath(ctx, m(a), m(b)); if ($('.dfill').checked && tool !== 'line') ctx.fill(); else ctx.stroke(); }
    }
    function flood(x, y) {
      x = Math.floor(x); y = Math.floor(y);
      const id = g.getImageData(0, 0, W, H), d = id.data, i0 = (y * W + x) * 4;
      const t = [d[i0], d[i0 + 1], d[i0 + 2], d[i0 + 3]];
      const n = parseInt(color.slice(1), 16), c = [n >> 16 & 255, n >> 8 & 255, n & 255, 255];
      if (t.every((v, k) => Math.abs(v - c[k]) < 4)) return;
      const tol = 40, same = i => Math.abs(d[i] - t[0]) + Math.abs(d[i + 1] - t[1]) + Math.abs(d[i + 2] - t[2]) + Math.abs(d[i + 3] - t[3]) <= tol;
      const st = [[x, y]], seen = new Uint8Array(W * H);
      while (st.length) {
        const [px, py] = st.pop(); let lx = px;
        while (lx >= 0 && !seen[py * W + lx] && same((py * W + lx) * 4)) lx--;
        lx++; let up = false, dn = false;
        for (let xx = lx; xx < W; xx++) {
          const k = py * W + xx; if (seen[k] || !same(k * 4)) break;
          seen[k] = 1; const j = k * 4;
          d[j] = d[j] * (1 - opacity) + c[0] * opacity; d[j + 1] = d[j + 1] * (1 - opacity) + c[1] * opacity; d[j + 2] = d[j + 2] * (1 - opacity) + c[2] * opacity; d[j + 3] = 255;
          if (py > 0) { const u = k - W; if (!seen[u] && same(u * 4)) { if (!up) { st.push([xx, py - 1]); up = true; } } else up = false; }
          if (py < H - 1) { const u = k + W; if (!seen[u] && same(u * 4)) { if (!dn) { st.push([xx, py + 1]); dn = true; } } else dn = false; }
        }
      }
      g.putImageData(id, 0, 0);
    }
    const SHAPES = ['line', 'rect', 'ellipse', 'star', 'grad'];
    cv.style.touchAction = pv.style.touchAction = 'none';
    pv.addEventListener('pointerdown', e => {
      pv.setPointerCapture(e.pointerId);
      const p = pos(e);
      if (tool === 'picker') { const d = g.getImageData(Math.floor(p.x), Math.floor(p.y), 1, 1).data; setColor('#' + [d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, '0')).join('')); return; }
      snap();
      if (tool === 'fill') { flood(p.x, p.y); return; }
      down = p; last = p;
      if (!SHAPES.includes(tool)) { tg.clearRect(0, 0, W, H); stroke = tg; setup(tg); tg.globalAlpha = 1; tg.globalCompositeOperation = 'source-over'; tg.fillStyle = tool === 'eraser' ? '#000' : color; drawSeg(p, p); preview(); }
    });
    function preview() {
      pg.clearRect(0, 0, W, H);
      if (!down) return;
      if (SHAPES.includes(tool)) { drawShape(pg, down, last); pg.globalAlpha = 1; pg.globalCompositeOperation = 'source-over'; return; }
      pg.save(); pg.globalAlpha = tool === 'marker' ? opacity * 0.35 : tool === 'glow' ? opacity * 0.5 : opacity;
      if (tool === 'eraser') { pg.globalAlpha = 0.5; }
      pg.drawImage(tmp, 0, 0); pg.restore();
    }
    pv.addEventListener('pointermove', e => {
      const p = pos(e);
      if (!down) { pg.clearRect(0, 0, W, H); pg.strokeStyle = 'rgba(0,0,0,.5)'; pg.lineWidth = 1; pg.beginPath(); pg.arc(p.x, p.y, size / 2, 0, 6.283); pg.stroke(); pg.strokeStyle = 'rgba(255,255,255,.7)'; pg.beginPath(); pg.arc(p.x, p.y, size / 2 + 1, 0, 6.283); pg.stroke(); return; }
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      for (const ev of evs) { const q = pos(ev); if (!SHAPES.includes(tool)) drawSeg(last, q); last = q; }
      preview();
    });
    const finish = () => {
      if (!down) return;
      if (SHAPES.includes(tool)) { drawShape(g, down, last); }
      else {
        g.save(); g.globalAlpha = tool === 'marker' ? opacity * 0.35 : tool === 'glow' ? opacity * 0.5 : opacity;
        g.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : tool === 'glow' ? 'lighter' : 'source-over';
        g.drawImage(tmp, 0, 0); g.restore();
        if (tool === 'eraser') { g.save(); g.globalCompositeOperation = 'destination-over'; g.fillStyle = mode === 'mask' ? '#000' : '#fff'; g.fillRect(0, 0, W, H); g.restore(); }
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      down = null; pg.clearRect(0, 0, W, H);
    };
    pv.addEventListener('pointerup', finish); pv.addEventListener('pointercancel', finish);
    pv.addEventListener('wheel', e => { e.preventDefault(); setSize(size + (e.deltaY < 0 ? 2 : -2)); }, { passive: false });

    const doUndo = () => { if (!undo.length) return; redo.push(g.getImageData(0, 0, W, H)); g.putImageData(undo.pop(), 0, 0); };
    const doRedo = () => { if (!redo.length) return; undo.push(g.getImageData(0, 0, W, H)); g.putImageData(redo.pop(), 0, 0); };
    const key = e => {
      if (e.target.tagName === 'INPUT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); doRedo(); }
      else if (e.key === '[') setSize(size - 2); else if (e.key === ']') setSize(size + 2);
    };
    window.addEventListener('keydown', key);
    const close = v => { window.removeEventListener('keydown', key); ov.remove(); resolve(v); };
    ov.querySelectorAll('[data-a]').forEach(b => b.onclick = () => {
      const a = b.dataset.a;
      if (a === 'cancel') close(null);
      else if (a === 'ok') close(cv.toDataURL(mode === 'mask' ? 'image/png' : 'image/webp', 0.93));
      else if (a === 'undo') doUndo(); else if (a === 'redo') doRedo();
      else if (a === 'swap') { [color, color2] = [color2, color]; $('.dcol').value = color; $('.dcol2').value = color2; }
      else if (a === 'bg') { snap(); floodBg(); }
      else if (a === 'clear') { snap(); g.fillStyle = mode === 'mask' ? '#000' : '#fff'; g.fillRect(0, 0, W, H); }
      else if (a === 'flip') { snap(); const t = document.createElement('canvas'); t.width = W; t.height = H; t.getContext('2d').drawImage(cv, 0, 0); g.save(); g.setTransform(-1, 0, 0, 1, W, 0); g.drawImage(t, 0, 0); g.restore(); }
      else if (a === 'import') $('.dfile').click();
    });
    // "배경 채우기": 흰 배경(또는 검정) 부분만 선택 색으로 바꿈
    function floodBg() {
      const id = g.getImageData(0, 0, W, H), d = id.data, bgv = mode === 'mask' ? 0 : 255;
      const n = parseInt(color.slice(1), 16), c = [n >> 16 & 255, n >> 8 & 255, n & 255];
      for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - bgv) < 6 && Math.abs(d[i + 1] - bgv) < 6 && Math.abs(d[i + 2] - bgv) < 6) { d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; }
      g.putImageData(id, 0, 0);
    }
    $('.dfile').onchange = e => {
      const f = e.target.files[0]; if (!f) return;
      const fr = new FileReader(); fr.onload = () => { const im = new Image(); im.onload = () => { snap(); const s = Math.max(W / im.width, H / im.height); g.drawImage(im, (W - im.width * s) / 2, (H - im.height * s) / 2, im.width * s, im.height * s); }; im.src = fr.result; };
      fr.readAsDataURL(f);
    };
  });
}
