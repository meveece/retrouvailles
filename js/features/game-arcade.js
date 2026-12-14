/**
 * game-arcade.js —— 游戏中心里的三个小游戏
 *   snake  贪吃蛇
 *   stack  叠叠乐（一人一次轮流叠）
 *   pong   乒乓对决（你和 TA 各守一边）
 *
 * 由 game-room.js 调用：Arcade.play(kind, hostEl, { taName, onTalk })
 * 纯 canvas，无外部依赖，切走时会自动停掉旧循环。
 */
(function () {
    'use strict';

    let token = 0;          // 每次 play 自增，旧循环看到自己过期就退出
    let cleanup = [];

    function accent() {
        try {
            const v = getComputedStyle(document.documentElement).getPropertyValue('--accent-color').trim();
            if (v) return v;
        } catch (e) { }
        return '#b08d6e';
    }

    function rgba(hex, a) {
        const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
        if (!m) return 'rgba(176,141,110,' + a + ')';
        const n = parseInt(m[1], 16);
        return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
    }

    function rr(ctx, x, y, w, h, r) {
        const rad = Math.min(r, w / 2, h / 2);
        ctx.beginPath();
        ctx.moveTo(x + rad, y);
        ctx.arcTo(x + w, y, x + w, y + h, rad);
        ctx.arcTo(x + w, y + h, x, y + h, rad);
        ctx.arcTo(x, y + h, x, y, rad);
        ctx.arcTo(x, y, x + w, y, rad);
        ctx.closePath();
    }

    function say(opts, text, chance) {
        if (!text) return;
        if (chance != null && Math.random() > chance) return;
        try { if (opts && opts.onTalk) opts.onTalk(text, 'ta'); } catch (e) { }
    }

    function cardLine(opts) {
        try {
            if (typeof window.pickCardLine === 'function') {
                const t = window.pickCardLine(30, null);
                if (t && String(t).trim()) return String(t).trim();
            }
        } catch (e) { }
        return '';
    }

    function taLines(opts, list) {
        // 只从字卡库取话；库里没有就返回空，不再用系统自带台词兜底
        return cardLine(opts) || '';
    }

    function fitCanvas(cv, w, h) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
        cv.style.aspectRatio = w + ' / ' + h;
        const ctx = cv.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        return ctx;
    }

    function stopAll() {
        token++;
        cleanup.forEach(fn => { try { fn(); } catch (e) { } });
        cleanup = [];
    }

    /* ============================================================
       贪吃蛇
       ============================================================ */
    function playSnake(host, opts) {
        const N = 15, SIZE = 285, CELL = SIZE / N;
        host.innerHTML = `
            <div class="arc-hud">
                <span>你 <b id="arc-snake-score">0</b></span>
                <span class="arc-hud-tip">·</span>
                <span>他 <b id="arc-snake-tascore">0</b></span>
            </div>
            <div class="arc-stage"><canvas id="arc-snake-cv" class="arc-canvas"></canvas></div>
            <div class="arc-dpad">
                <button class="arc-key" data-dir="up"><i class="fas fa-caret-up"></i></button>
                <button class="arc-key" data-dir="left"><i class="fas fa-caret-left"></i></button>
                <button class="arc-key" data-dir="down"><i class="fas fa-caret-down"></i></button>
                <button class="arc-key" data-dir="right"><i class="fas fa-caret-right"></i></button>
            </div>
            <div class="arc-actions">
                <button class="rs-go arc-btn" id="arc-snake-again">重开一局</button>
            </div>`;
        const cv = host.querySelector('#arc-snake-cv');
        const ctx = fitCanvas(cv, SIZE, SIZE);
        const scoreEl = host.querySelector('#arc-snake-score');
        const taScoreEl = host.querySelector('#arc-snake-tascore');
        const my = ++token;

        let body = [], dir = { x: 1, y: 0 }, next = { x: 1, y: 0 };
        let tbody = [], tdir = { x: -1, y: 0 };
        let started = false;   // 按了方向才开始跑
        let food = { x: 7, y: 7 };
        let score = 0, tscore = 0, dead = false, who = '', acc = 0, last = 0, step = 260;

        function freeCell() {
            const free = [];
            for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
                if (body.some(b => b.x === x && b.y === y)) continue;
                if (tbody.some(b => b.x === x && b.y === y)) continue;
                free.push({ x, y });
            }
            return free.length ? free[Math.floor(Math.random() * free.length)] : { x: 0, y: 0 };
        }

        function reset() {
            body = [{ x: 4, y: 7 }, { x: 3, y: 7 }, { x: 2, y: 7 }];
            tbody = [{ x: 10, y: 7 }, { x: 11, y: 7 }, { x: 12, y: 7 }];
            dir = { x: 1, y: 0 }; next = { x: 1, y: 0 }; tdir = { x: -1, y: 0 };
            score = 0; tscore = 0; dead = false; who = ''; acc = 0; last = 0; step = 260; started = false;
            scoreEl.textContent = '0'; taScoreEl.textContent = '0';
            food = freeCell();
        }

        function outOf(h) { return h.x < 0 || h.y < 0 || h.x >= N || h.y >= N; }
        function hits(list, h) { return list.some((b, i) => i < list.length - 1 && b.x === h.x && b.y === h.y); }

        function die(w) {
            if (dead) return;
            dead = true; who = w;
            say(opts, w === 'me'
                ? taLines(opts)
                : taLines(opts), 0.95);
        }

        function stepMe() {
            dir = next;
            const h = { x: body[0].x + dir.x, y: body[0].y + dir.y };
            if (outOf(h) || hits(body, h) || hits(tbody, h)) { die('me'); return; }
            body.unshift(h);
            if (h.x === food.x && h.y === food.y) {
                score += 10;
                scoreEl.textContent = String(score);
                if (step > 150) step -= 5;
                food = freeCell();
                say(opts, cardLine(opts), 0.18);
            } else {
                body.pop();
            }
        }

        /* 他的蛇往果子凑，但会犯点迷糊 */
        function taPick() {
            const rev = { x: -tdir.x, y: -tdir.y };
            const head = tbody[0];
            const four = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }]
                .filter(d => !(d.x === rev.x && d.y === rev.y));
            const safe = four.filter(d => {
                const h = { x: head.x + d.x, y: head.y + d.y };
                return !outOf(h) && !hits(tbody, h) && !hits(body, h);
            });
            if (!safe.length) return rev;
            if (Math.random() < 0.16) return safe[Math.floor(Math.random() * safe.length)];
            safe.sort((a, b) => {
                const da = Math.abs(head.x + a.x - food.x) + Math.abs(head.y + a.y - food.y);
                const db = Math.abs(head.x + b.x - food.x) + Math.abs(head.y + b.y - food.y);
                return da - db;
            });
            return safe[0];
        }

        function stepTa() {
            tdir = taPick();
            const h = { x: tbody[0].x + tdir.x, y: tbody[0].y + tdir.y };
            if (outOf(h) || hits(tbody, h) || hits(body, h)) { die('ta'); return; }
            tbody.unshift(h);
            if (h.x === food.x && h.y === food.y) {
                tscore += 10;
                taScoreEl.textContent = String(tscore);
                food = freeCell();
                say(opts, cardLine(opts), 0.2);
            } else {
                tbody.pop();
            }
        }

        function tick() {
            if (dead) return;
            stepMe();
            if (dead) return;
            stepTa();
        }

        function draw() {
            const ac = accent();
            ctx.clearRect(0, 0, SIZE, SIZE);
            ctx.fillStyle = rgba(ac, 0.05);
            rr(ctx, 0, 0, SIZE, SIZE, 14); ctx.fill();
            ctx.strokeStyle = rgba(ac, 0.07);
            ctx.lineWidth = 1;
            for (let i = 1; i < N; i++) {
                ctx.beginPath(); ctx.moveTo(i * CELL, 6); ctx.lineTo(i * CELL, SIZE - 6); ctx.stroke();
                ctx.beginPath(); ctx.moveTo(6, i * CELL); ctx.lineTo(SIZE - 6, i * CELL); ctx.stroke();
            }
            // 果子
            ctx.fillStyle = rgba(ac, 0.9);
            ctx.beginPath();
            ctx.arc(food.x * CELL + CELL / 2, food.y * CELL + CELL / 2, CELL * 0.26, 0, Math.PI * 2);
            ctx.fill();
            // 他的蛇：灰褐
            tbody.forEach((b, i) => {
                const pad = i === 0 ? 1 : 2.5;
                ctx.fillStyle = i === 0 ? 'rgba(126,112,98,1)' : 'rgba(126,112,98,' + (0.58 - Math.min(0.22, i * 0.016)).toFixed(3) + ')';
                rr(ctx, b.x * CELL + pad, b.y * CELL + pad, CELL - pad * 2, CELL - pad * 2, i === 0 ? 6 : 4);
                ctx.fill();
            });
            // 我的蛇
            body.forEach((b, i) => {
                const pad = i === 0 ? 1 : 2.5;
                ctx.fillStyle = i === 0 ? rgba(ac, 1) : rgba(ac, 0.66 - Math.min(0.24, i * 0.018));
                rr(ctx, b.x * CELL + pad, b.y * CELL + pad, CELL - pad * 2, CELL - pad * 2, i === 0 ? 6 : 4);
                ctx.fill();
            });
            // 蛇头上一对小眼睛，看得出朝向
            if (body.length) {
                const h = body[0];
                const cx = h.x * CELL + CELL / 2, cy = h.y * CELL + CELL / 2;
                const ox = dir.x * CELL * 0.16, oy = dir.y * CELL * 0.16;
                const ex = dir.x === 0 ? CELL * 0.18 : 0, ey = dir.y === 0 ? CELL * 0.18 : 0;
                ctx.fillStyle = 'rgba(255,255,255,0.9)';
                ctx.beginPath(); ctx.arc(cx + ox + ex, cy + oy + ey, CELL * 0.1, 0, Math.PI * 2); ctx.fill();
                ctx.beginPath(); ctx.arc(cx + ox - ex, cy + oy - ey, CELL * 0.1, 0, Math.PI * 2); ctx.fill();
            }
            if (dead) {
                ctx.fillStyle = 'rgba(28,22,18,0.55)';
                rr(ctx, 0, 0, SIZE, SIZE, 14); ctx.fill();
                ctx.fillStyle = '#fff';
                ctx.textAlign = 'center';
                ctx.font = '600 15px system-ui, sans-serif';
                ctx.fillText((who === 'me' ? '你先撞了' : '他先撞了'), SIZE / 2, SIZE / 2 - 12);
                ctx.font = '600 12px system-ui, sans-serif';
                ctx.fillStyle = 'rgba(255,255,255,0.85)';
                ctx.fillText('你 ' + score + ' · 他 ' + tscore, SIZE / 2, SIZE / 2 + 10);
                ctx.font = '11px system-ui, sans-serif';
                ctx.fillStyle = 'rgba(255,255,255,0.6)';
                ctx.fillText('点下面重开一局', SIZE / 2, SIZE / 2 + 30);
            } else if (!started) {
                ctx.fillStyle = 'rgba(255,255,255,0.94)';
                rr(ctx, 34, SIZE - 104, SIZE - 68, 74, 16); ctx.fill();
                ctx.strokeStyle = rgba(ac, 0.22);
                ctx.lineWidth = 1;
                rr(ctx, 34, SIZE - 104, SIZE - 68, 74, 16); ctx.stroke();
                ctx.fillStyle = '#3b3229';
                ctx.textAlign = 'center';
                ctx.font = '600 14px system-ui, sans-serif';
                ctx.fillText('按一个方向开始', SIZE / 2, SIZE - 68);
                ctx.font = '11px system-ui, sans-serif';
                ctx.fillStyle = 'rgba(80,66,54,0.66)';
                ctx.fillText('灰的是他的蛇，看谁先撞', SIZE / 2, SIZE - 46);
            }
        }

        function loop(ts) {
            if (my !== token) return;
            if (!last) last = ts;
            acc += ts - last;
            last = ts;
            if (started && !dead && acc >= step) { acc = 0; tick(); }
            draw();
            requestAnimationFrame(loop);
        }

        function turn(d) {
            const map = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };
            const nd = map[d];
            if (!nd) return;
            if (nd.x === -dir.x && nd.y === -dir.y) return;
            next = nd;
            started = true;
        }

        host.querySelectorAll('.arc-key').forEach(b => {
            b.addEventListener('click', () => turn(b.dataset.dir));
        });
        host.querySelector('#arc-snake-again').addEventListener('click', () => { reset(); });

        const onKey = (e) => {
            const k = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[e.key];
            if (!k || my !== token) return;
            e.preventDefault();
            turn(k);
        };
        document.addEventListener('keydown', onKey, { passive: false });
        cleanup.push(() => document.removeEventListener('keydown', onKey));

        // 画布上滑动也能转向
        let sx = 0, sy = 0;
        cv.addEventListener('touchstart', (e) => { const t = e.touches[0]; sx = t.clientX; sy = t.clientY; }, { passive: true });
        cv.addEventListener('touchend', (e) => {
            const t = e.changedTouches[0];
            const dx = t.clientX - sx, dy = t.clientY - sy;
            if (Math.abs(dx) < 18 && Math.abs(dy) < 18) return;
            turn(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
        }, { passive: true });

        reset();
        requestAnimationFrame(loop);
    }

/* ============================================================
       叠叠乐：一人一次，谁放歪了谁输
       ============================================================ */
    function playStack(host, opts) {
        const W = 285, H = 300, BH = 18, BASE_W = 150;
        host.innerHTML = `
            <div class="arc-hud">
                <span>第 <b id="arc-stack-n">1</b> 层</span>
                <span class="arc-hud-tip" id="arc-stack-who">该你放了</span>
            </div>
            <div class="arc-stage"><canvas id="arc-stack-cv" class="arc-canvas"></canvas></div>
            <div class="arc-actions">
                <button class="rs-go arc-btn" id="arc-stack-drop">放上去</button>
                <button class="rs-go rs-go-ghost arc-btn" id="arc-stack-again">重开一局</button>
            </div>`;
        const cv = host.querySelector('#arc-stack-cv');
        const ctx = fitCanvas(cv, W, H);
        const nEl = host.querySelector('#arc-stack-n');
        const whoEl = host.querySelector('#arc-stack-who');
        const dropBtn = host.querySelector('#arc-stack-drop');
        const my = ++token;

        let tower = [], cur = null, turnMe = true, over = false, dirSign = 1, speed = 1.6, timer = null;
        let winText = '';

        function reset() {
            tower = [{ x: (W - BASE_W) / 2, w: BASE_W }];
            turnMe = true; over = false; dirSign = 1; speed = 1.6;
            nEl.textContent = '1';
            whoEl.textContent = '该你放了';
            dropBtn.disabled = false;
            spawn();
        }

        function spawn() {
            const top = tower[tower.length - 1];
            const w = Math.max(16, top.w);
            cur = { x: 0, w, vx: speed * dirSign };
            if (cur.vx > 0) cur.x = 0; else cur.x = W - w;
        }

        function draw() {
            const ac = accent();
            ctx.clearRect(0, 0, W, H);
            ctx.fillStyle = rgba(ac, 0.04);
            rr(ctx, 0, 0, W, H, 14); ctx.fill();

            const maxRows = Math.floor((H - 26) / BH);
            const offset = Math.max(0, (tower.length - maxRows) * BH);
            tower.forEach((b, i) => {
                const y = H - BH * (i + 1) + offset;
                if (y > H + BH) return;
                const hue = 0.16 + (i % 5) * 0.05;
                ctx.fillStyle = rgba(ac, hue);
                rr(ctx, b.x, y, b.w, BH - 1.5, 3);
                ctx.fill();
                ctx.strokeStyle = rgba(ac, 0.3);
                ctx.lineWidth = 0.8;
                rr(ctx, b.x, y, b.w, BH - 1.5, 3);
                ctx.stroke();
            });

            const top = tower[tower.length - 1];
            const y2 = H - BH * (tower.length + 1) + offset;
            if (cur && !over && y2 > -BH) {
                ctx.fillStyle = turnMe ? rgba(ac, 0.92) : rgba(ac, 0.42);
                rr(ctx, cur.x, y2, cur.w, BH - 1.5, 3);
                ctx.fill();
                // 对齐参考线
                ctx.strokeStyle = rgba(ac, 0.3);
                ctx.setLineDash([3, 3]);
                ctx.beginPath();
                ctx.moveTo(top.x, y2 - 4);
                ctx.lineTo(top.x, y2 + BH + 2);
                ctx.moveTo(top.x + top.w, y2 - 4);
                ctx.lineTo(top.x + top.w, y2 + BH + 2);
                ctx.stroke();
                ctx.setLineDash([]);
            }

            if (over) {
                ctx.fillStyle = 'rgba(28,22,18,0.52)';
                rr(ctx, 0, 0, W, H, 14); ctx.fill();
                ctx.fillStyle = '#fff';
                ctx.textAlign = 'center';
                ctx.font = '600 15px system-ui, sans-serif';
                ctx.fillText(winText, W / 2, H / 2 - 4);
                ctx.font = '11px system-ui, sans-serif';
                ctx.fillStyle = 'rgba(255,255,255,0.75)';
                ctx.fillText('一共叠了 ' + (tower.length - 1) + ' 层', W / 2, H / 2 + 18);
            }
        }

        function loop() {
            if (my !== token) return;
            if (cur && !over) {
                cur.x += cur.vx;
                if (cur.x <= 0) { cur.x = 0; cur.vx = Math.abs(cur.vx); }
                if (cur.x + cur.w >= W) { cur.x = W - cur.w; cur.vx = -Math.abs(cur.vx); }
            }
            draw();
            requestAnimationFrame(loop);
        }

        function doDrop(byMe) {
            if (over || !cur) return;
            const top = tower[tower.length - 1];
            const l = Math.max(cur.x, top.x);
            const r = Math.min(cur.x + cur.w, top.x + top.w);
            const overlap = r - l;
            if (overlap <= 6) {
                over = true;
                winText = byMe ? '你放歪了 · 他赢了' : '他放歪了 · 你赢了';
                whoEl.textContent = byMe ? '你输了' : '你赢了';
                dropBtn.disabled = true;
                say(opts, byMe
                    ? taLines(opts)
                    : taLines(opts), 0.95);
                return;
            }
            tower.push({ x: l, w: overlap });
            nEl.textContent = String(tower.length);
            speed = Math.min(5.2, speed + 0.16);
            dirSign = -dirSign;
            turnMe = !turnMe;
            whoEl.textContent = turnMe ? '该你放了' : '他在放…';
            dropBtn.disabled = !turnMe;
            if (tower.length % 4 === 0) say(opts, cardLine(opts), 0.25);
            if (!turnMe) {
                spawn();
                const err = (6 + tower.length * 0.9) * (Math.random() * 2 - 1);
                timer = setTimeout(() => {
                    if (over || !cur || turnMe) return;
                    const t2 = tower[tower.length - 1];
                    const target = t2.x + (t2.w - cur.w) / 2 + err;
                    cur.x = Math.max(0, Math.min(W - cur.w, target));
                    cur.vx = 0;
                    doDrop(false);
                }, 520 + Math.random() * 320);
            } else {
                spawn();
            }
        }

        dropBtn.addEventListener('click', () => { if (turnMe && !over) doDrop(true); });
        host.querySelector('#arc-stack-again').addEventListener('click', () => {
            if (timer) { clearTimeout(timer); timer = null; }
            reset();
        });

        const onKey = (e) => {
            if (e.key !== ' ' && e.key !== 'Enter') return;
            if (my !== token) return;
            e.preventDefault();
            if (turnMe && !over) doDrop(true);
        };
        document.addEventListener('keydown', onKey);
        cleanup.push(() => { document.removeEventListener('keydown', onKey); if (timer) clearTimeout(timer); });

        reset();
        requestAnimationFrame(loop);
    }

    /* ============================================================
       乒乓对决
       ============================================================ */
    function playPong(host, opts) {
        const W = 285, H = 190, PH = 54, PW = 7, BR = 4.2, WIN = 5;
        host.innerHTML = `
            <div class="arc-score"><b id="arc-pong-me">0</b><span>你 · 对打 · 他</span><b id="arc-pong-ta">0</b></div>
            <div class="arc-stage"><canvas id="arc-pong-cv" class="arc-canvas"></canvas></div>
            <div class="arc-hud"><span class="arc-hud-tip" id="arc-pong-tip">在球场上按住拖动，控制右边的拍子</span></div>
            <div class="arc-actions">
                <button class="rs-go arc-btn" id="arc-pong-again">重开一局</button>
            </div>`;
        const cv = host.querySelector('#arc-pong-cv');
        const ctx = fitCanvas(cv, W, H);
        const meEl = host.querySelector('#arc-pong-me');
        const taEl = host.querySelector('#arc-pong-ta');
        const tipEl = host.querySelector('#arc-pong-tip');
        const my = ++token;

        const me = { y: H / 2 - PH / 2, target: H / 2 - PH / 2 };
        const ta = { y: H / 2 - PH / 2 };
        let ball = { x: W / 2, y: H / 2, vx: 0, vy: 0 };
        let score = { me: 0, ta: 0 }, over = false, paused = 0, taJitter = 0, taTimer = 0;

        function serve(toMe) {
            ball.x = W / 2; ball.y = H / 2 + (Math.random() * 40 - 20);
            const ang = (Math.random() * 0.5 - 0.25) * Math.PI;
            const sp = 2.35;
            ball.vx = (toMe ? 1 : -1) * sp * Math.cos(ang);
            ball.vy = sp * Math.sin(ang);
        }

        function reset() {
            score = { me: 0, ta: 0 }; over = false; paused = 0;
            meEl.textContent = '0'; taEl.textContent = '0';
            me.y = me.target = H / 2 - PH / 2;
            ta.y = H / 2 - PH / 2;
            tipEl.textContent = '在球场上按住拖动，控制右边的拍子';
            serve(false);
        }

        function point(who) {
            score[who]++;
            meEl.textContent = String(score.me);
            taEl.textContent = String(score.ta);
            if (score[who] >= WIN) {
                over = true;
                tipEl.textContent = who === 'me' ? '你赢了 ' + score.me + ' : ' + score.ta : '他赢了 ' + score.ta + ' : ' + score.me;
                say(opts, who === 'me'
                    ? taLines(opts)
                    : taLines(opts), 0.95);
                return;
            }
            say(opts, cardLine(opts), 0.2);
            paused = 700;
            serve(who === 'ta');
        }

        function draw() {
            const ac = accent();
            ctx.clearRect(0, 0, W, H);
            ctx.fillStyle = rgba(ac, 0.05);
            rr(ctx, 0, 0, W, H, 14); ctx.fill();
            ctx.strokeStyle = rgba(ac, 0.16);
            ctx.setLineDash([5, 5]);
            ctx.beginPath(); ctx.moveTo(W / 2, 10); ctx.lineTo(W / 2, H - 10); ctx.stroke();
            ctx.setLineDash([]);
            ctx.strokeStyle = rgba(ac, 0.25);
            ctx.strokeRect(5.5, 5.5, W - 11, H - 11);

            ctx.fillStyle = rgba(ac, 0.95);
            rr(ctx, W - 6 - PW, me.y, PW, PH, 3.5); ctx.fill();
            ctx.fillStyle = rgba(ac, 0.5);
            rr(ctx, 6, ta.y, PW, PH, 3.5); ctx.fill();

            ctx.fillStyle = rgba(ac, 0.9);
            ctx.beginPath(); ctx.arc(ball.x, ball.y, BR, 0, Math.PI * 2); ctx.fill();

            if (over) {
                ctx.fillStyle = 'rgba(28,22,18,0.48)';
                rr(ctx, 0, 0, W, H, 14); ctx.fill();
            }
        }

        function loop() {
            if (my !== token) return;
            if (!over) {
                me.y += (me.target - me.y) * 0.35;

                taTimer++;
                if (taTimer > 34) {
                    taTimer = 0;
                    taJitter = ball.vx < 0 ? (Math.random() * 34 - 17) : (Math.random() * 10 - 5);
                }
                const want = Math.max(4, Math.min(H - PH - 4, ball.y - PH / 2 + taJitter));
                ta.y += Math.max(-3.9, Math.min(3.9, want - ta.y));

                if (paused > 0) {
                    paused -= 16;
                } else {
                    ball.x += ball.vx;
                    ball.y += ball.vy;
                    if (ball.y < 9 || ball.y > H - 9) { ball.vy = -ball.vy; ball.y = Math.max(9, Math.min(H - 9, ball.y)); }
                    // 我的拍子（右边）
                    if (ball.vx > 0 && ball.x + BR >= W - 6 - PW && ball.x + BR < W - 2 &&
                        ball.y >= me.y - BR && ball.y <= me.y + PH + BR) {
                        ball.x = W - 6 - PW - BR;
                        ball.vx = -Math.min(4.6, Math.abs(ball.vx) * 1.04);
                        ball.vy += (ball.y - (me.y + PH / 2)) * 0.06;
                        ball.vy = Math.max(-3.6, Math.min(3.6, ball.vy));
                    }
                    // 他的拍子（左边）
                    if (ball.vx < 0 && ball.x - BR <= 6 + PW && ball.x - BR > 2 &&
                        ball.y >= ta.y - BR && ball.y <= ta.y + PH + BR) {
                        ball.x = 6 + PW + BR;
                        ball.vx = Math.min(4.6, Math.abs(ball.vx) * 1.04);
                        ball.vy += (ball.y - (ta.y + PH / 2)) * 0.05;
                        ball.vy = Math.max(-3.6, Math.min(3.6, ball.vy));
                    }
                    if (ball.x < -6) point('me');
                    else if (ball.x > W + 6) point('ta');
                }
            }
            draw();
            requestAnimationFrame(loop);
        }

        function moveTo(clientY) {
            const r = cv.getBoundingClientRect();
            const y = (clientY - r.top) / r.height * H;
            me.target = Math.max(2, Math.min(H - PH - 2, y - PH / 2));
        }

        cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); moveTo(e.clientY); });
        cv.addEventListener('pointermove', (e) => { if (e.buttons || e.pointerType === 'touch') moveTo(e.clientY); });
        cv.addEventListener('touchmove', (e) => { if (e.touches[0]) moveTo(e.touches[0].clientY); e.preventDefault(); }, { passive: false });

        host.querySelector('#arc-pong-again').addEventListener('click', reset);

        reset();
        requestAnimationFrame(loop);
    }

    /* ============================================================
       入口
       ============================================================ */
    const PLAY = { snake: playSnake, stack: playStack, pong: playPong };

    function play(kind, host, opts) {
        stopAll();
        if (!host) return;
        const fn = PLAY[kind];
        if (!fn) return;
        fn(host, opts || {});
    }

    window.Arcade = { play, stop: stopAll };
})();
