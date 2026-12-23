// 일러스트 맞추기 — 원하는 크기로 확대·축소·이동·회전해서 카드 일러스트 칸(220×150 비율)에 딱 맞춤
// openFit({ src, title, state }) → Promise<{ data, state } | null>
//   data: 880×600 webp(dataURL), state: 다시 열었을 때 이어서 조정할 수 있는 값
const OW = 880, OH = 600;              // 결과 크기 (카드 일러스트 칸 비율과 같음)

export function openFit({ src, title = '일러스트 크기·위치 맞추기', state = null } = {}) {
  return new Promise(resolve => {
    const img = new Image(); img.crossOrigin = 'anonymous';
    img.onerror = () => { alert('그림을 불러오지 못했어요'); resolve(null); };
    img.onload = () => build(img);
    img.src = src;

    function build(img) {
      const ov = document.createElement('div'); ov.className = 'fit-ov';
      ov.innerHTML = `
        <div class="fit-box panel">
          <div class="fit-h"><b>✂️ ${title}</b><span class="dim small">드래그 = 이동 · 휠/두 손가락 = 확대·축소 · 밝은 칸이 카드에 들어가는 부분</span></div>
          <div class="fit-main">
            <div class="fit-stage"><canvas class="fit-cv"></canvas></div>
            <div class="fit-side">
              <div class="fld"><label>확대·축소 <b class="fz">100</b>%</label><input type="range" class="fit-zoom" min="10" max="600" step="1"></div>
              <div class="row wrap"><button class="ghost xs" data-z="-10">－</button><button class="ghost xs" data-z="10">＋</button><button class="ghost xs fit-1x">원본 1:1</button></div>
              <div class="fld"><label>회전 <b class="fr">0</b>°</label><input type="range" class="fit-rot" min="-180" max="180" step="1"></div>
              <div class="row wrap"><button class="ghost xs" data-r="-90">⟲ 90°</button><button class="ghost xs" data-r="90">⟳ 90°</button><button class="ghost xs fit-flip">↔ 좌우 반전</button></div>
              <div class="sub-t">빠른 맞춤</div>
              <div class="row wrap"><button class="sm fit-cover">▣ 꽉 채우기</button><button class="sm fit-contain">⊡ 전체 보이기</button></div>
              <div class="row wrap"><button class="ghost xs fit-wfit">가로 맞춤</button><button class="ghost xs fit-hfit">세로 맞춤</button><button class="ghost xs fit-center">✛ 가운데로</button></div>
              <div class="sub-t">빈 공간 채우기</div>
              <div class="row wrap fit-bgs">
                <button class="ghost xs" data-bg="none">카드 배경색</button>
                <button class="ghost xs" data-bg="blur">흐린 그림</button>
                <button class="ghost xs" data-bg="color">단색</button>
                <input type="color" class="fit-col" value="#1a1420">
              </div>
              <label class="row small"><input type="checkbox" class="fit-grid" checked> 3분할 안내선</label>
              <div class="sub-t">미세 이동</div>
              <div class="fit-pad"><button data-n="0,-1">▲</button><div><button data-n="-1,0">◀</button><button data-n="1,0">▶</button></div><button data-n="0,1">▼</button></div>
              <div class="grow"></div>
              <div class="row"><button class="ghost fit-reset">초기화</button><button class="ghost fit-cancel">취소</button><button class="gold fit-ok">✔ 카드에 넣기</button></div>
            </div>
          </div>
        </div>`;
      document.body.appendChild(ov);
      const $ = s => ov.querySelector(s);
      const cv = $('.fit-cv'), g = cv.getContext('2d');

      // 화면 배치: 가운데 프레임(일러스트 칸) + 둘레 여백에 넘친 부분이 흐리게 보임
      let SW, SH, FX, FY, FW, FH, dpr;
      function layout() {
        const st = $('.fit-stage'), r = st.getBoundingClientRect();
        dpr = Math.min(2, devicePixelRatio || 1);
        SW = Math.max(300, r.width); SH = Math.max(240, r.height);
        cv.width = SW * dpr; cv.height = SH * dpr; cv.style.width = SW + 'px'; cv.style.height = SH + 'px';
        FW = Math.min(SW * 0.8, (SH * 0.8) * OW / OH); FH = FW * OH / OW;
        FX = (SW - FW) / 2; FY = (SH - FH) / 2;
        draw();
      }
      // 상태: 프레임 기준 (중심 좌표는 프레임 폭 비율, scale은 "꽉 채우기" 대비 배율)
      const coverS = (rot = S.rot) => { const [w, h] = rotWH(rot); return Math.max(OW / w, OH / h); };
      const containS = (rot = S.rot) => { const [w, h] = rotWH(rot); return Math.min(OW / w, OH / h); };
      function rotWH(rot) { const a = Math.abs(rot % 180) === 90 ? Math.PI / 2 : rot * Math.PI / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a)); return [img.width * c + img.height * s, img.width * s + img.height * c]; }
      const fresh = () => ({ cx: 0.5, cy: 0.5, s: 0, rot: 0, flip: false, bg: 'none', col: '#1a1420' });
      let S = state ? { ...fresh(), ...state } : fresh();
      if (!S.s) S.s = coverS();
      const syncUI = () => {
        const pct = Math.round(S.s / coverS() * 100);
        $('.fit-zoom').value = Math.max(10, Math.min(600, pct)); $('.fz').textContent = pct;
        $('.fit-rot').value = S.rot; $('.fr').textContent = S.rot;
        ov.querySelectorAll('.fit-bgs [data-bg]').forEach(b => b.classList.toggle('on', b.dataset.bg === S.bg));
        $('.fit-col').value = S.col;
      };

      // 출력 좌표계(880×600)에 그리기 — 화면 미리보기와 최종 결과가 같은 함수
      function paint(ctx, k, ox, oy, withBg) {
        // k: 출력 1px 당 화면 px, (ox, oy): 프레임 왼쪽 위
        if (withBg && S.bg === 'color') { ctx.fillStyle = S.col; ctx.fillRect(ox, oy, OW * k, OH * k); }
        if (withBg && S.bg === 'blur') {
          ctx.save(); ctx.beginPath(); ctx.rect(ox, oy, OW * k, OH * k); ctx.clip();
          ctx.filter = `blur(${24 * k}px) brightness(.75) saturate(1.2)`;
          const cs = coverS(0) * 1.15; ctx.drawImage(img, ox + (OW * k - img.width * cs * k) / 2, oy + (OH * k - img.height * cs * k) / 2, img.width * cs * k, img.height * cs * k);
          ctx.filter = 'none'; ctx.restore();
        }
        ctx.save();
        ctx.translate(ox + S.cx * OW * k, oy + S.cy * OH * k);
        ctx.rotate(S.rot * Math.PI / 180);
        ctx.scale(S.flip ? -1 : 1, 1);
        const w = img.width * S.s * k, h = img.height * S.s * k;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, -w / 2, -h / 2, w, h);
        ctx.restore();
      }
      function draw() {
        const k = FW / OW;
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, SW, SH);
        // 바둑판 (투명 영역 표시)
        for (let y = 0; y < SH; y += 16) for (let x = 0; x < SW; x += 16) { g.fillStyle = ((x + y) / 16) % 2 ? '#2a2530' : '#211c27'; g.fillRect(x, y, 16, 16); }
        // 넘친 부분까지 전체 그림
        paint(g, k, FX, FY, false);
        // 프레임 밖은 어둡게
        g.fillStyle = 'rgba(8,5,12,.68)';
        g.beginPath(); g.rect(0, 0, SW, SH); g.rect(FX + FW, FY, -FW, FH); g.fill('evenodd');
        // 프레임 안: 실제 결과 (배경 포함)
        g.save(); g.beginPath(); g.rect(FX, FY, FW, FH); g.clip();
        if (S.bg !== 'none') paint(g, k, FX, FY, true); else paint(g, k, FX, FY, false);
        g.restore();
        // 테두리 + 안내선
        g.strokeStyle = '#ffd75e'; g.lineWidth = 2; g.strokeRect(FX, FY, FW, FH);
        if ($('.fit-grid').checked) {
          g.strokeStyle = 'rgba(255,255,255,.28)'; g.lineWidth = 1; g.beginPath();
          for (const t of [1 / 3, 2 / 3]) { g.moveTo(FX + FW * t, FY); g.lineTo(FX + FW * t, FY + FH); g.moveTo(FX, FY + FH * t); g.lineTo(FX + FW, FY + FH * t); }
          g.stroke();
          g.strokeStyle = 'rgba(255,215,94,.5)'; g.beginPath(); g.moveTo(FX + FW / 2 - 8, FY + FH / 2); g.lineTo(FX + FW / 2 + 8, FY + FH / 2); g.moveTo(FX + FW / 2, FY + FH / 2 - 8); g.lineTo(FX + FW / 2, FY + FH / 2 + 8); g.stroke();
        }
        // 모서리 장식
        g.fillStyle = '#ffd75e';
        for (const [x, y] of [[FX, FY], [FX + FW, FY], [FX, FY + FH], [FX + FW, FY + FH]]) g.fillRect(x - 4, y - 4, 8, 8);
        g.font = '700 12px Pretendard, sans-serif'; g.fillStyle = 'rgba(255,230,160,.8)'; g.fillText('카드 일러스트 칸', FX + 6, FY - 8);
      }
      const redraw = () => { syncUI(); draw(); };

      // 확대·축소 (특정 점 기준)
      function zoomAt(ns, px, py) {
        ns = Math.max(coverS() * 0.1, Math.min(coverS() * 6, ns));
        if (px != null) {
          const k = FW / OW, fx = (px - FX) / k / OW, fy = (py - FY) / k / OH;   // 프레임 비율 좌표
          S.cx = fx + (S.cx - fx) * ns / S.s; S.cy = fy + (S.cy - fy) * ns / S.s;
        }
        S.s = ns; redraw();
      }
      $('.fit-zoom').oninput = e => zoomAt(coverS() * e.target.value / 100, FX + FW / 2, FY + FH / 2);
      ov.querySelectorAll('[data-z]').forEach(b => b.onclick = () => zoomAt(S.s * (1 + b.dataset.z / 100), FX + FW / 2, FY + FH / 2));
      $('.fit-1x').onclick = () => zoomAt(1, FX + FW / 2, FY + FH / 2);
      $('.fit-rot').oninput = e => { S.rot = +e.target.value; redraw(); };
      ov.querySelectorAll('[data-r]').forEach(b => b.onclick = () => { S.rot = ((S.rot + +b.dataset.r + 540) % 360) - 180; if (S.rot === -180) S.rot = 180; redraw(); });
      $('.fit-flip').onclick = () => { S.flip = !S.flip; redraw(); };
      $('.fit-cover').onclick = () => { S.s = coverS(); S.cx = S.cy = 0.5; redraw(); };
      $('.fit-contain').onclick = () => { S.s = containS(); S.cx = S.cy = 0.5; if (S.bg === 'none') S.bg = 'blur'; redraw(); };
      $('.fit-wfit').onclick = () => { S.s = OW / rotWH(S.rot)[0]; S.cx = 0.5; redraw(); };
      $('.fit-hfit').onclick = () => { S.s = OH / rotWH(S.rot)[1]; S.cy = 0.5; redraw(); };
      $('.fit-center').onclick = () => { S.cx = S.cy = 0.5; redraw(); };
      $('.fit-reset').onclick = () => { S = fresh(); S.s = coverS(); redraw(); };
      ov.querySelectorAll('[data-bg]').forEach(b => b.onclick = () => { S.bg = b.dataset.bg; redraw(); });
      $('.fit-col').oninput = e => { S.col = e.target.value; S.bg = 'color'; redraw(); };
      $('.fit-grid').onchange = draw;
      ov.querySelectorAll('[data-n]').forEach(b => b.onclick = () => { const [x, y] = b.dataset.n.split(',').map(Number); S.cx += x * 4 / OW; S.cy += y * 4 / OH; redraw(); });

      // 드래그 이동 + 두 손가락 확대
      const pts = new Map(); let pinch0 = null;
      cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.offsetX, y: e.offsetY }); if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), s: S.s }; } });
      cv.addEventListener('pointermove', e => {
        const p = pts.get(e.pointerId); if (!p) return;
        const k = FW / OW;
        if (pts.size === 1) { S.cx += (e.offsetX - p.x) / k / OW; S.cy += (e.offsetY - p.y) / k / OH; p.x = e.offsetX; p.y = e.offsetY; redraw(); }
        else if (pts.size === 2 && pinch0) {
          p.x = e.offsetX; p.y = e.offsetY; const [a, b] = [...pts.values()];
          zoomAt(pinch0.s * Math.hypot(a.x - b.x, a.y - b.y) / pinch0.d, (a.x + b.x) / 2, (a.y + b.y) / 2);
        }
      });
      const up = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch0 = null; };
      cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
      cv.addEventListener('wheel', e => { e.preventDefault(); zoomAt(S.s * Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY); }, { passive: false });
      const onKey = e => {
        if (e.key === 'Escape') return finish(null);
        const step = e.shiftKey ? 20 : 4, mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
        if (mv) { e.preventDefault(); S.cx += mv[0] * step / OW; S.cy += mv[1] * step / OH; redraw(); }
      };
      addEventListener('keydown', onKey);
      const ro = new ResizeObserver(layout); ro.observe($('.fit-stage'));

      function finish(v) { removeEventListener('keydown', onKey); ro.disconnect(); ov.remove(); resolve(v); }
      $('.fit-cancel').onclick = () => finish(null);
      $('.fit-ok').onclick = () => {
        const c = document.createElement('canvas'); c.width = OW; c.height = OH;
        const x = c.getContext('2d'); paint(x, 1, 0, 0, true);
        finish({ data: c.toDataURL('image/webp', 0.92), state: { ...S } });
      };
      syncUI(); requestAnimationFrame(layout);
    }
  });
}
