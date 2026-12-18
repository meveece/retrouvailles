/**
 * game-room.js —— 游戏（和梦角一起玩）
 *
 * 结构：
 *   大厅 —— 三个独立入口：五子棋 / 井字棋 / 一起画画
 *   选人 —— 点任意游戏后，先选这次要一起玩的梦角（取聊天列表里的角色）
 *   牌桌 —— 具体游戏，顶栏返回键回到大厅
 *
 * 全部纯前端，不联网。
 */
(function () {
    'use strict';

    const PFX = () => window.APP_PREFIX || 'CHAT_APP_V3_';
    const LS_LAST = 'gameRoomLastPartner';

    let sheet = null;
    let built = false;
    let view = 'lobby';
    let partner = null;          // { id, name, avatar }
    let pendingGame = null;      // 等待选人的游戏
    let watchers = [];           // 正在围观的其他梦角
    let watchTimer = null;
    let swapAsk = null;          // 待回应的换人请求

    const GAMES = {
        gomoku: { name: '五子棋', icon: 'fa-th', desc: '十五路棋盘，先连成五子的人赢' },
        ttt: { name: '井字棋', icon: 'fa-hashtag', desc: '三格连线，一局只要几步' },
        draw: { name: '一起画画', icon: 'fa-palette', desc: '一块画布，一人轮着添几笔' },
        snake: { name: '贪吃蛇', icon: 'fa-worm', desc: '吃果子变长，别撞墙也别咬到自己' },
        stack: { name: '叠叠乐', icon: 'fa-layer-group', desc: '一人放一层，谁叠歪了谁输' },
        pong: { name: '乒乓对决', icon: 'fa-table-tennis-paddle-ball', desc: '你守左边他守右边，先到 5 分' }
    };

    /* ============================================================
       通用
       ============================================================ */
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[c]);
    }

    function taName() {
        if (partner && partner.name) return partner.name;
        try {
            if (typeof settings !== 'undefined' && settings.partnerName) return settings.partnerName;
        } catch (e) { }
        return '梦角';
    }

    function pickLibLine(fallbackList, chance) {
        // 只从字卡库取话；库里没有就返回空，不再用系统自带台词兜底
        return strictCardLine(40) || null;
    }

    /* 只在字卡库里取一句话；库里没有就返回 null（绝不自己编） */
    function strictCardLine(maxLen) {
        const cap = maxLen || 40;
        try {
            if (typeof window.pickCardLine === 'function') {
                const t = window.pickCardLine(cap, null);
                if (t && String(t).trim()) return String(t).trim().slice(0, cap);
            }
        } catch (e) { }
        try {
            if (typeof customReplies !== 'undefined' && Array.isArray(customReplies)) {
                const pool = (window.CardPool && typeof window.CardPool.all === 'function')
                    ? window.CardPool.all()
                    : customReplies.filter(x => typeof x === 'string' && x.trim());
                if (pool.length) {
                    const pick = pool[Math.floor(Math.random() * pool.length)];
                    try { if (window.CardUse && typeof window.CardUse.add === 'function') window.CardUse.add(pick); } catch (e) { }
                    return pick.trim().slice(0, cap);
                }
            }
        } catch (e) { }
        return null;
    }

    function loadLastPartner() {
        try {
            const raw = localStorage.getItem(LS_LAST);
            if (!raw) return null;
            const o = JSON.parse(raw);
            if (o && o.name) return o;
        } catch (e) { }
        return null;
    }

    function saveLastPartner(p) {
        try { localStorage.setItem(LS_LAST, JSON.stringify(p)); } catch (e) { }
    }

    /* ============================================================
       结构
       ============================================================ */
    function build() {
        if (sheet) return sheet;

        sheet = document.createElement('div');
        sheet.id = 'game-sheet';
        sheet.className = 'rs-hidden';
        sheet.innerHTML = `
            <div class="rs-panel">
                <div class="mm-header">
                    <button class="mm-close" id="gm-back" title="返回大厅" aria-label="返回大厅" style="visibility:hidden"><i class="fas fa-chevron-left"></i></button>
                    <div class="mm-title" id="gm-title">游 戏</div>
                    <button class="mm-close" id="gm-close"><i class="fas fa-times"></i></button>
                </div>

                <!-- 围观的人 + 换人请求 -->
                <div class="gm-watch" id="gm-watch" style="display:none;"></div>
                <div class="gm-swap" id="gm-swap" style="display:none;"></div>

                <!-- 大厅 -->
                <div class="gm-view" id="gm-view-lobby">
                    <div class="gm-lobby" id="gm-lobby"></div>
                    <div class="gm-lobby-tip">选一个玩法，再选今晚陪你的人</div>
                </div>

                <!-- 选人 -->
                <div class="gm-view" id="gm-view-picker" style="display:none;">
                    <div class="gm-pick-head" id="gm-pick-head">和谁一起玩</div>
                    <div class="gm-pick-list" id="gm-pick-list"></div>
                    <div class="gm-pick-foot" id="gm-pick-foot"></div>
                </div>

                <!-- 飞行棋 -->
                <div class="gm-view gm-body" id="gm-view-fly" style="display:none;">
                    <div class="gm-opp" id="fc-opp"></div>
                    <div class="gm-status" id="fc-status">点「掷骰子」开始</div>
                    <div class="fc-wrap">
                        <div class="fc-board" id="fc-board"></div>
                    </div>
                    <div class="fc-dice-row">
                        <div class="fc-dice" id="fc-dice">1</div>
                        <button class="rs-go fc-roll" id="fc-roll">掷骰子</button>
                    </div>
                    <div class="gm-talks" id="fc-talks"></div>
                    <div class="gm-actions">
                        <button class="rs-go rs-go-ghost" id="fc-reset">重开一局</button>
                    </div>
                </div>

                <!-- 五子棋 -->
                <div class="gm-view gm-body" id="gm-view-gomoku" style="display:none;">
                    <div class="gm-opp" id="gk-opp"></div>
                    <div class="gm-status" id="gk-status">你先手</div>
                    <div class="gk-board" id="gk-board"></div>
                    <div class="gm-ask" id="gk-ask"></div>
                    <div class="gm-actbar" id="gk-actbar">
                        <button class="gm-act" data-act="undo"><i class="fas fa-rotate-left"></i><span>悔棋</span></button>
                        <button class="gm-act" data-act="cute"><i class="fas fa-face-grin-hearts"></i><span>卖萌</span></button>
                        <button class="gm-act" data-act="flip"><i class="fas fa-table-cells-large"></i><span>掀桌</span></button>
                    </div>
                    <div class="gm-talks" id="gk-talks"></div>
                    <div class="gm-actions">
                        <button class="rs-go rs-go-ghost" id="gk-reset">重开一局</button>
                    </div>
                </div>

                <!-- 井字棋 -->
                <div class="gm-view gm-body" id="gm-view-ttt" style="display:none;">
                    <div class="gm-opp" id="tt-opp"></div>
                    <div class="gm-status" id="gm-ttt-status">该你落子了</div>
                    <div class="gm-ttt" id="gm-ttt-board"></div>
                    <div class="gm-ask" id="tt-ask"></div>
                    <div class="gm-actbar" id="tt-actbar">
                        <button class="gm-act" data-act="undo"><i class="fas fa-rotate-left"></i><span>悔棋</span></button>
                        <button class="gm-act" data-act="cute"><i class="fas fa-face-grin-hearts"></i><span>卖萌</span></button>
                        <button class="gm-act" data-act="flip"><i class="fas fa-table-cells-large"></i><span>掀桌</span></button>
                    </div>
                    <div class="gm-talks" id="tt-talks"></div>
                    <div class="gm-actions">
                        <button class="rs-go rs-go-ghost" id="gm-ttt-reset">重开一局</button>
                    </div>
                </div>

                <!-- 贪吃蛇 -->
                <div class="gm-view gm-body" id="gm-view-snake" style="display:none;">
                    <div class="gm-opp" id="sn-opp"></div>
                    <div class="gm-status" id="sn-status">两条蛇抢一颗果子，谁先撞谁输</div>
                    <div class="arc-root" id="arc-snake-root"></div>
                    <div class="gm-talks" id="sn-talks"></div>
                </div>

                <!-- 叠叠乐 -->
                <div class="gm-view gm-body" id="gm-view-stack" style="display:none;">
                    <div class="gm-opp" id="st-opp"></div>
                    <div class="gm-status" id="st-status">一人放一层，越叠越窄</div>
                    <div class="arc-root" id="arc-stack-root"></div>
                    <div class="gm-talks" id="st-talks"></div>
                </div>

                <!-- 乒乓对决 -->
                <div class="gm-view gm-body" id="gm-view-pong" style="display:none;">
                    <div class="gm-opp" id="pn-opp"></div>
                    <div class="gm-status" id="pn-status">右边是你的拍子，先拿 5 分的人赢</div>
                    <div class="arc-root" id="arc-pong-root"></div>
                    <div class="gm-talks" id="pn-talks"></div>
                </div>

                <!-- 一起画画 -->
                <div class="gm-view gm-body" id="gm-view-draw" style="display:none;">
                    <div class="gm-opp" id="dr-opp"></div>
                    <div class="gm-status" id="gm-draw-status">轮到你画 · 第 1 轮</div>
                    <div class="gm-canvas-wrap" id="gm-canvas-wrap">
                        <canvas id="gm-canvas"></canvas>
                    </div>
                    <div class="gm-draw-tools">
                        <button class="gm-tool" id="gm-clear">清空</button>
                        <button class="gm-tool" id="gm-size">细笔</button>
                        <button class="rs-go" id="gm-done">我画好了</button>
                    </div>
                    <div class="gm-talks" id="gm-talks"></div>
                </div>

                <!-- 游戏里也能聊天 -->
                <div class="gm-chat" id="gm-chat" style="display:none;">
                    <input class="gm-chat-input" id="gm-chat-input" type="text" maxlength="60" placeholder="跟他们说点什么…">
                    <button class="gm-chat-send" id="gm-chat-send"><i class="fas fa-paper-plane"></i></button>
                </div>
            </div>`;
        document.body.appendChild(sheet);

        renderLobby();
        bindBase();
        initGomoku();
        initTtt();
        flyInit();
        initDraw();
        bindActs();
        bindChat();
        built = true;
        return sheet;
    }

    function renderLobby() {
        const box = document.getElementById('gm-lobby');
        if (!box) return;
        box.innerHTML = Object.keys(GAMES).map(key => {
            const g = GAMES[key];
            return `<button class="gm-game-card" data-game="${key}">
                <span class="gm-game-icon"><i class="fas ${g.icon}"></i></span>
                <span class="gm-game-main">
                    <b>${g.name}</b>
                    <em>${g.desc}</em>
                </span>
                <i class="fas fa-chevron-right gm-game-arrow"></i>
            </button>`;
        }).join('');
    }

    function bindBase() {
        document.getElementById('gm-close').addEventListener('click', close);
        document.getElementById('gm-back').addEventListener('click', () => {
            if (view !== 'lobby') showView('lobby');
        });
        sheet.addEventListener('click', (e) => { if (e.target === sheet) close(); });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && sheet && !sheet.classList.contains('rs-hidden')) {
                if (view === 'lobby') close();
                else showView('lobby');
            }
        });

        document.getElementById('gm-lobby').addEventListener('click', (e) => {
            const card = e.target.closest('[data-game]');
            if (!card) return;
            chooseGame(card.dataset.game);
        });

        document.getElementById('gm-pick-list').addEventListener('click', (e) => {
            const flyItem = e.target.closest('[data-flypick]');
            if (flyItem) {
                const idx = Number(flyItem.dataset.flypick);
                if (flyPick.has(idx)) {
                    flyPick.delete(idx);
                    flyItem.classList.remove('picked');
                } else {
                    if (flyPick.size >= 3) {
                        showNotification('最多再拉三个人，凑一桌刚刚好', 'info', 2000);
                        return;
                    }
                    flyPick.add(idx);
                    flyItem.classList.add('picked');
                }
                renderFlyPickFoot();
                return;
            }
            const item = e.target.closest('[data-pick]');
            if (!item) return;
            const p = JSON.parse(item.dataset.pick);
            startGame(pendingGame, p);
        });

        /* 点围观的人 = 他想上场 */
        const wb = document.getElementById('gm-watch');
        if (wb) {
            wb.addEventListener('click', (e) => {
                const it = e.target.closest('[data-watch]');
                if (!it) return;
                const w = watchers[Number(it.dataset.watch)];
                if (w) requestSwap(w);
            });
        }

        /* 换人请求的回应 */
        const sb = document.getElementById('gm-swap');
        if (sb) {
            sb.addEventListener('click', (e) => {
                const b = e.target.closest('[data-swap]');
                if (!b) return;
                const w = swapAsk && swapAsk.who;
                sb.style.display = 'none';
                if (!w) { swapAsk = null; return; }
                if (b.dataset.swap === 'yes') {
                    swapAsk = null;
                    doSwap(w);
                } else {
                    swapAsk = null;
                    chatSay('那我看你们下。', 'ta', w.name);
                }
            });
        }
    }

    const VIEWS = ['lobby', 'picker', 'gomoku', 'ttt', 'fly', 'draw', 'snake', 'stack', 'pong'];

    function showView(name) {
        view = name;
        VIEWS.forEach(k => {
            const el = document.getElementById('gm-view-' + k);
            if (el) el.style.display = k === name ? 'flex' : 'none';
        });
        const back = document.getElementById('gm-back');
        const title = document.getElementById('gm-title');
        if (back) back.style.visibility = name === 'lobby' ? 'hidden' : 'visible';

        if (name === 'lobby') title.textContent = '游 戏';
        else if (name === 'picker') title.textContent = '选 人';
        else title.textContent = (GAMES[name] || {}).name || '游 戏';

        const chat = document.getElementById('gm-chat');
        if (chat) chat.style.display = TALKS_OF[name] ? 'flex' : 'none';

        /* 围观条只在对局里出现 */
        const wb = document.getElementById('gm-watch');
        if (wb) {
            if (TALKS_OF[name] && watchers.length) { wb.style.display = 'flex'; renderWatch(); }
            else wb.style.display = 'none';
        }
        const sb = document.getElementById('gm-swap');
        if (sb && !TALKS_OF[name]) { sb.style.display = 'none'; swapAsk = null; }

        if (name === 'draw') setTimeout(sizeCanvas, 60);
        if (window.Arcade && ['snake', 'stack', 'pong'].indexOf(name) < 0) window.Arcade.stop();
    }

    /* ---------------- 选人 ---------------- */
    let flyPick = new Set();
    let pickPeople = [];

    function renderFlyPickFoot() {
        const foot = document.getElementById('gm-pick-foot');
        if (!foot) return;
        const n = flyPick.size;
        foot.innerHTML = `<button class="rs-go" id="gm-fly-start" ${n ? '' : 'disabled'}>
            ${n ? `开始飞行棋 · ${n + 1} 人（含你）` : '至少选一个人一起飞'}</button>`;
        const btn = document.getElementById('gm-fly-start');
        if (btn) {
            btn.addEventListener('click', () => {
                const people = Array.from(flyPick).map(i => pickPeople[i]).filter(Boolean);
                if (!people.length) return;
                startGame('fly', people[0], people);
            });
        }
    }

    async function chooseGame(game) {
        pendingGame = game;
        const head = document.getElementById('gm-pick-head');
        if (head) head.textContent = '和谁一起玩 · ' + (GAMES[game] ? GAMES[game].name : '');
        showView('picker');
        const list = document.getElementById('gm-pick-list');
        const foot = document.getElementById('gm-pick-foot');
        if (foot) foot.innerHTML = '';
        list.innerHTML = '<div class="rs-empty">正在看看有谁在……</div>';

        const people = await collectPartners();
        pickPeople = people;
        if (!people.length) {
            list.innerHTML = '<div class="rs-empty">还没有梦角，先去聊天列表建一个吧</div>';
            return;
        }

        if (game === 'fly') {
            flyPick = new Set();
            if (head) head.textContent = '飞行棋 · 选 1~3 个人一起飞';
            list.innerHTML = people.map((p, i) => {
                const av = p.avatar ? `<img src="${esc(p.avatar)}" alt="">` : `<i class="fas fa-user"></i>`;
                return `<button class="gm-pick-item gm-fly-pick" data-flypick="${i}">
                    <span class="gm-pick-av">${av}</span>
                    <span class="gm-pick-name">${esc(p.name)}${p.mine ? '<em class="gm-pick-badge">当前</em>' : ''}</span>
                    <i class="fas fa-check gm-pick-check"></i>
                </button>`;
            }).join('');
            renderFlyPickFoot();
            return;
        }

        list.innerHTML = people.map(p => {
            const av = p.avatar ? `<img src="${esc(p.avatar)}" alt="">` : `<i class="fas fa-user"></i>`;
            return `<button class="gm-pick-item" data-pick='${esc(JSON.stringify({ id: p.id, name: p.name, avatar: p.avatar || '' }))}'>
                <span class="gm-pick-av">${av}</span>
                <span class="gm-pick-name">${esc(p.name)}${p.mine ? '<em class="gm-pick-badge">当前</em>' : ''}</span>
                <i class="fas fa-chevron-right gm-pick-arrow"></i>
            </button>`;
        }).join('');
    }

    async function collectPartners() {
        const out = [];
        try {
            const list = (await localforage.getItem(PFX() + 'sessionList')) || [];
            for (const s of list) {
                /* 群聊不是人：游戏对手只从单聊角色里挑 */
                if (s.type === 'group') continue;
                let name = s.name || '梦角';
                let avatar = '';
                try {
                    const st = await localforage.getItem(PFX() + s.id + '_chatSettings');
                    if (st && st.partnerName) name = st.partnerName;
                    avatar = (await localforage.getItem(PFX() + s.id + '_partnerAvatar')) || '';
                } catch (e) { }
                out.push({ id: s.id, name, avatar, mine: s.id === SESSION_ID });
            }
        } catch (e) {
            console.warn('[game] 读取会话失败', e);
        }

        if (!out.length) {
            try {
                out.push({
                    id: SESSION_ID || '',
                    name: (typeof settings !== 'undefined' && settings.partnerName) || '梦角',
                    avatar: (typeof settings !== 'undefined' && settings.partnerAvatar) || '',
                    mine: true
                });
            } catch (e) { }
        }

        out.sort((a, b) => (b.mine ? 1 : 0) - (a.mine ? 1 : 0));
        return out;
    }

    function startGame(game, p, people) {
        partner = { id: p.id, name: p.name, avatar: p.avatar };
        swapAsk = null;
        const sb = document.getElementById('gm-swap');
        if (sb) sb.style.display = 'none';
        saveLastPartner(partner);
        renderOpponent();
        /* 没上场的其他梦角会围在旁边看 */
        loadWatchers((people && people.length) ? people : [p]);
        if (game === 'gomoku') { resetGomoku(); showView('gomoku'); }
        else if (game === 'ttt') { resetTtt(); showView('ttt'); }
        else if (game === 'fly') {
            showView('fly');
            fcStart((people && people.length) ? people : [p]);
        }
        else if (game === 'draw') { showView('draw'); startArt(); }
        else if (game === 'snake' || game === 'stack' || game === 'pong') {
            showView(game);
            if (window.Arcade) {
                window.Arcade.play(game, document.getElementById('arc-' + game + '-root'), {
                    taName: taName(),
                    onTalk: (text) => pushTalk(game === 'snake' ? 'sn' : game === 'stack' ? 'st' : 'pn', text, 'ta')
                });
            }
        }
    }

    function renderOpponent() {
        const av = partner && partner.avatar
            ? `<img src="${esc(partner.avatar)}" alt="">`
            : `<i class="fas fa-user"></i>`;
        ['gk-opp', 'tt-opp', 'dr-opp', 'sn-opp', 'st-opp', 'pn-opp'].forEach(id => {
            const el = document.getElementById(id);
            if (!el) return;
            el.innerHTML = `<span class="gm-opp-av">${av}</span>
                <span class="gm-opp-name">${esc(taName())}</span>
                <span class="gm-opp-tip">陪你玩</span>`;
        });
    }

    /* ============================================================
       围观 & 换人
       ============================================================ */
    async function loadWatchers(inGame) {
        watchers = [];
        try {
            const all = await collectPartners();
            const busy = {};
            (inGame || []).forEach(x => { if (x && x.id) busy[x.id] = 1; });
            if (partner && partner.id) busy[partner.id] = 1;
            const pool = all.filter(x => !busy[x.id]);
            pool.sort(() => Math.random() - 0.5);
            /* 来不来是各自掷的：可能一个都不来，也可能来两三个 */
            const rate = (typeof window.prob === 'function') ? window.prob('gameWatch', 0.45) : 0.45;
            watchers = pool.filter(() => Math.random() < rate).slice(0, 3);
        } catch (e) { }
        renderWatch();
        startWatchLoop();
    }

    function renderWatch() {
        const box = document.getElementById('gm-watch');
        if (!box) return;
        if (!TALKS_OF[view] || !watchers.length) {
            box.innerHTML = '';
            box.style.display = 'none';
            return;
        }
        box.style.display = 'flex';
        box.innerHTML = `<span class="gm-watch-label">围观</span>` +
            watchers.map((w, i) => {
                const av = w.avatar ? `<img src="${esc(w.avatar)}" alt="">` : `<i class="fas fa-user"></i>`;
                return `<button class="gm-watch-item" data-watch="${i}" title="让 ${esc(w.name)} 上场">
                    <span class="gm-watch-av">${av}</span>
                    <span class="gm-watch-name">${esc(w.name)}</span>
                </button>`;
            }).join('');
    }

    function startWatchLoop() {
        if (watchTimer) return;
        watchTimer = setInterval(() => {
            try { watchTick(); } catch (e) { }
        }, 22000);
    }

    const WATCH_LINES = [];

    function watchTick() {
        if (!sheet || sheet.classList.contains('rs-hidden')) return;
        if (!TALKS_OF[view]) return;
        if (!watchers.length) return;
        /* 围观的人偶尔搭一句 */
        if (Math.random() < 0.35) {
            const w = one(watchers);
            const line = strictCardLine(40);
            chatSay(line, 'ta', w.name);
        }
        /* 偶尔有人想换人 */
        if (view !== 'fly' && !swapAsk && Math.random() < 0.08) {
            requestSwap(one(watchers));
        }
    }

    /* 换人请求：可能冲我来，也可能冲正在玩的那个梦角去 */
    function requestSwap(w) {
        if (!w || swapAsk) return;
        if (!TALKS_OF[view] || view === 'fly') return;
        const toMe = Math.random() < 0.55;
        if (toMe) {
            swapAsk = { who: w };
            chatSay('这局让我来？', 'ta', w.name);
            const box = document.getElementById('gm-swap');
            if (box) {
                box.style.display = 'block';
                box.innerHTML = `<div class="gm-swap-text"><b>${esc(w.name)}</b> 想接手这一局</div>
                    <div class="gm-swap-btns">
                        <button class="gm-swap-yes" data-swap="yes">让位</button>
                        <button class="gm-swap-no" data-swap="no">不让</button>
                    </div>`;
            }
            return;
        }
        /* 向正在玩的人提，让他自己决定 */
        chatSay('换我跟他下一局？', 'ta', w.name);
        const agree = Math.random() < 0.45;
        setTimeout(() => {
            try {
                if (!TALKS_OF[view]) return;
                if (agree) doSwap(w);
                else chatSay('不让，我下完这局。', 'ta', partner ? partner.name : '');
            } catch (e) { }
        }, 1200 + Math.random() * 1600);
    }

    function doSwap(w) {
        if (!w) return;
        const old = partner;
        partner = { id: w.id, name: w.name, avatar: w.avatar || '' };
        saveLastPartner(partner);
        watchers = watchers.filter(x => x.id !== w.id);
        if (old && old.id && !watchers.some(x => x.id === old.id)) watchers.unshift(old);
        renderOpponent();
        renderWatch();
        const sb = document.getElementById('gm-swap');
        if (sb) sb.style.display = 'none';
        if (old && old.name) chatSay('行，你来。', 'ta', old.name);
        chatSay('我接手了。', 'ta', partner.name);
        /* 街机类是他自己在跑，换人后用新名字重开这一局 */
        if (window.Arcade && ['snake', 'stack', 'pong'].indexOf(view) >= 0) {
            try {
                const root = document.getElementById('arc-' + view + '-root');
                if (root) {
                    window.Arcade.play(view, root, {
                        taName: partner.name,
                        onTalk: (text) => pushTalk(view === 'snake' ? 'sn' : view === 'stack' ? 'st' : 'pn', text, 'ta')
                    });
                }
            } catch (e) { }
        }
        try { showNotification(`「${w.name}」上场了`, 'info', 2200); } catch (e) { }
    }

    /* ============================================================
       一、五子棋
       ============================================================ */
    const GK = 15;
    const GK_DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];

    let gkState = new Array(GK * GK).fill(0);   // 0 空 / 1 我 / 2 TA
    let gkOver = false;
    let gkBusy = false;
    let gkWin = [];
    let gkHist = [];      // 落子顺序 [{ i, who }]
    let gkSkip = false;   // TA 让我一步

    function initGomoku() {
        const board = document.getElementById('gk-board');
        let html = '';
        for (let i = 0; i < GK * GK; i++) {
            html += `<button class="gk-cell" data-i="${i}"><span class="gk-stone"></span></button>`;
        }
        board.innerHTML = html;
        board.addEventListener('click', (e) => {
            const cell = e.target.closest('[data-i]');
            if (!cell) return;
            gkPlay(Number(cell.dataset.i));
        });
        document.getElementById('gk-reset').addEventListener('click', resetGomoku);
        gkRender();
    }

    function gkRender() {
        const board = document.getElementById('gk-board');
        if (!board) return;
        [...board.children].forEach((cell, i) => {
            const v = gkState[i];
            const stone = cell.firstElementChild;
            stone.className = 'gk-stone' + (v === 1 ? ' me' : v === 2 ? ' ta' : '');
            cell.classList.toggle('gk-win', gkWin.indexOf(i) > -1);
        });
    }

    function resetGomoku() {
        gkState = new Array(GK * GK).fill(0);
        gkOver = false;
        gkBusy = false;
        gkWin = [];
        gkHist = [];
        gkSkip = false;
        clearAsk('gk');
        gkRender();
        const st = document.getElementById('gk-status');
        if (st) st.innerHTML = '你先手，落子吧';
    }

    function gkCheck(idx, who) {
        const r = Math.floor(idx / GK), c = idx % GK;
        for (const [dr, dc] of GK_DIRS) {
            const line = [idx];
            for (const s of [1, -1]) {
                let rr = r + dr * s, cc = c + dc * s;
                while (rr >= 0 && rr < GK && cc >= 0 && cc < GK && gkState[rr * GK + cc] === who) {
                    line.push(rr * GK + cc);
                    rr += dr * s; cc += dc * s;
                }
            }
            if (line.length >= 5) return line.sort((a, b) => a - b).slice(0, 5);
        }
        return null;
    }

    function gkPlay(i) {
        if (gkOver || gkBusy) return;
        if (gkState[i]) return;
        gkState[i] = 1;
        gkHist.push({ i: i, who: 1 });
        gkRender();

        let line = gkCheck(i, 1);
        if (line) {
            gkWin = line;
            gkOver = true;
            gkRender();
            document.getElementById('gk-status').innerHTML =
                `<b>你连成五子了。</b>${esc(pickLibLine(['我看到了，认输。', '这局你算得比我远。', '再来一局，我先手。'], 0.4))}`;
            return;
        }
        if (gkState.every(v => v)) {
            gkOver = true;
            document.getElementById('gk-status').innerHTML = '<b>棋盘满了，和局。</b>';
            return;
        }

        maybeCardLine('gk', 0.18);

        if (gkSkip) {
            gkSkip = false;
            const st0 = document.getElementById('gk-status');
            if (st0) st0.innerHTML = `<b>${esc(taName())}</b>让了你一步，接着落子吧`;
            return;
        }

        gkBusy = true;
        document.getElementById('gk-status').textContent = taName() + '在算……';
        setTimeout(gkTaMove, 460);
    }

    function gkTaMove() {
        if (!gkState || gkOver) { gkBusy = false; return; }
        const move = gkAiMove();
        if (move < 0) { gkBusy = false; return; }
        gkState[move] = 2;
        gkHist.push({ i: move, who: 2 });
        gkRender();
        const line = gkCheck(move, 2);
        if (line) {
            gkWin = line;
            gkOver = true;
            gkRender();
            document.getElementById('gk-status').innerHTML =
                `<b>${esc(taName())}连成五子。</b>${esc(pickLibLine(['这局我赢了，别不服。', '你刚才那步走神了。', '再来，我可不会让你。'], 0.4))}`;
            gkBusy = false;
            return;
        }
        gkBusy = false;
        const st = document.getElementById('gk-status');
        if (st) st.textContent = '该你落子了';
        maybeCardLine('gk', 0.32);
        maybePartnerAct('gk');
    }

    function gkLineScore(r, c, dr, dc, who) {
        let count = 1, open = 0;
        let rr = r + dr, cc = c + dc;
        while (rr >= 0 && rr < GK && cc >= 0 && cc < GK && gkState[rr * GK + cc] === who) { count++; rr += dr; cc += dc; }
        if (rr >= 0 && rr < GK && cc >= 0 && cc < GK && gkState[rr * GK + cc] === 0) open++;
        rr = r - dr; cc = c - dc;
        while (rr >= 0 && rr < GK && cc >= 0 && cc < GK && gkState[rr * GK + cc] === who) { count++; rr -= dr; cc -= dc; }
        if (rr >= 0 && rr < GK && cc >= 0 && cc < GK && gkState[rr * GK + cc] === 0) open++;

        if (count >= 5) return 10000000;
        if (count === 4) return open === 2 ? 1000000 : (open === 1 ? 120000 : 0);
        if (count === 3) return open === 2 ? 200000 : (open === 1 ? 4000 : 0);
        if (count === 2) return open === 2 ? 3000 : (open === 1 ? 200 : 0);
        return open === 2 ? 120 : (open === 1 ? 20 : 0);
    }

    function gkScoreAt(idx, who) {
        const r = Math.floor(idx / GK), c = idx % GK;
        let s = 0;
        for (const [dr, dc] of GK_DIRS) s += gkLineScore(r, c, dr, dc, who);
        return s;
    }

    function gkAiMove() {
        const empty = [];
        for (let i = 0; i < GK * GK; i++) if (!gkState[i]) empty.push(i);
        if (!empty.length) return -1;

        const hasStone = gkState.some(v => v);
        let cands = empty;
        if (hasStone) {
            cands = empty.filter(i => {
                const r = Math.floor(i / GK), c = i % GK;
                for (let dr = -2; dr <= 2; dr++) {
                    for (let dc = -2; dc <= 2; dc++) {
                        const rr = r + dr, cc = c + dc;
                        if (rr >= 0 && rr < GK && cc >= 0 && cc < GK && gkState[rr * GK + cc]) return true;
                    }
                }
                return false;
            });
            if (!cands.length) cands = empty;
        } else {
            cands = [Math.floor(GK * GK / 2)];
        }

        let best = -1, bestScore = -1;
        for (const i of cands) {
            const s = gkScoreAt(i, 2) * 1.15 + gkScoreAt(i, 1) + Math.random() * 6;
            if (s > bestScore) { bestScore = s; best = i; }
        }
        return best;
    }

    /* ============================================================
       二、井字棋
       ============================================================ */
    const TTT_WINS = [
        [0, 1, 2], [3, 4, 5], [6, 7, 8],
        [0, 3, 6], [1, 4, 7], [2, 5, 8],
        [0, 4, 8], [2, 4, 6]
    ];
    const TTT_WIN_LINES = [];
    const TTT_LOSE_LINES = [];
    const TTT_DRAW_LINES = [];

    let tttBoard = ['', '', '', '', '', '', '', '', ''];
    let tttOver = false;
    let tttBusy = false;
    let tttHist = [];
    let tttSkip = false;

    function initTtt() {
        const board = document.getElementById('gm-ttt-board');
        board.innerHTML = tttBoard.map((v, i) =>
            `<button class="gm-cell" data-i="${i}"></button>`).join('');
        board.addEventListener('click', (e) => {
            const cell = e.target.closest('[data-i]');
            if (!cell) return;
            tttPlay(Number(cell.dataset.i));
        });
        document.getElementById('gm-ttt-reset').addEventListener('click', resetTtt);
        renderTtt();
    }

    function renderTtt() {
        const board = document.getElementById('gm-ttt-board');
        if (!board) return;
        [...board.children].forEach((el, i) => {
            const v = tttBoard[i];
            el.textContent = v === 'me' ? '我' : (v === 'ta' ? 'Ta' : '');
            el.className = 'gm-cell' + (v ? ' filled ' + v : '');
        });
    }

    function tttWinner(b) {
        for (const line of TTT_WINS) {
            const [a, c, d] = line;
            if (b[a] && b[a] === b[c] && b[a] === b[d]) return { who: b[a], line };
        }
        return null;
    }

    function tttPlay(i) {
        if (tttOver || tttBusy) return;
        if (tttBoard[i]) return;
        tttBoard[i] = 'me';
        tttHist.push({ i: i, who: 'me' });
        renderTtt();
        settleTtt();
        if (tttOver) return;

        if (tttSkip) {
            tttSkip = false;
            const st0 = document.getElementById('gm-ttt-status');
            if (st0) st0.innerHTML = `<b>${esc(taName())}</b>让了你一步，再下一步吧`;
            return;
        }

        tttBusy = true;
        document.getElementById('gm-ttt-status').textContent = taName() + '在想…';
        setTimeout(tttTaMove, 420);
    }

    function tttTaMove() {
        if (tttOver) { tttBusy = false; return; }
        const move = tttAiMove();
        if (move >= 0) {
            tttBoard[move] = 'ta';
            tttHist.push({ i: move, who: 'ta' });
        }
        renderTtt();
        tttBusy = false;
        settleTtt();
        if (!tttOver) {
            maybeCardLine('tt', 0.32);
            maybePartnerAct('tt');
        }
    }

    function settleTtt() {
        const res = tttWinner(tttBoard);
        const status = document.getElementById('gm-ttt-status');
        if (res) {
            tttOver = true;
            if (res.who === 'me') {
                status.innerHTML = `<b>你赢了。</b>${esc(pickLibLine(TTT_LOSE_LINES, 0.4))}`;
            } else {
                status.innerHTML = `<b>${esc(taName())}赢了。</b>${esc(pickLibLine(TTT_WIN_LINES, 0.4))}`;
            }
            return;
        }
        if (tttBoard.every(v => v)) {
            tttOver = true;
            status.innerHTML = `<b>平局。</b>${esc(pickLibLine(TTT_DRAW_LINES, 0.4))}`;
            return;
        }
        status.textContent = '该你落子了';
    }

    function tttAiMove() {
        const empty = [];
        tttBoard.forEach((v, i) => { if (!v) empty.push(i); });
        if (!empty.length) return -1;

        const tryFinish = (who) => {
            for (const i of empty) {
                const copy = tttBoard.slice();
                copy[i] = who;
                if (tttWinner(copy)) return i;
            }
            return -1;
        };

        let m = tryFinish('ta');
        if (m >= 0) return m;
        m = tryFinish('me');
        if (m >= 0) return m;
        if (!tttBoard[4]) return 4;
        const corners = [0, 2, 6, 8].filter(i => !tttBoard[i]);
        if (corners.length) return corners[Math.floor(Math.random() * corners.length)];
        return empty[Math.floor(Math.random() * empty.length)];
    }

    function resetTtt() {
        tttBoard = ['', '', '', '', '', '', '', '', ''];
        tttOver = false;
        tttBusy = false;
        tttHist = [];
        tttSkip = false;
        clearAsk('tt');
        renderTtt();
        const st = document.getElementById('gm-ttt-status');
        if (st) st.textContent = '该你落子了';
    }

    /* ============================================================
       三、一起画画
       一块画布：我画完一轮，TA 自己添几笔（画什么它自己决定），轮着来
       ============================================================ */
    let canvas = null;
    let ctx = null;
    let drawing = false;
    let brush = 3;
    let strokeCount = 0;
    let artTurn = 'me';       // 'me' | 'ta'
    let artRound = 1;
    let artBusy = false;      // TA 正在画
    let artAnim = null;       // 用于中途取消

    /* ---------- 图案生成（0~1 归一化坐标，全部在 0.5 附近） ---------- */
    function sample(fn, n, t0, t1) {
        const pts = [];
        for (let i = 0; i <= n; i++) {
            pts.push(fn(t0 + (t1 - t0) * (i / n)));
        }
        return pts;
    }

    function shapeHeart() {
        return [sample(t => {
            const x = 16 * Math.pow(Math.sin(t), 3);
            const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
            return [0.5 + x / 36, 0.5 + y / 36];
        }, 60, 0, Math.PI * 2)];
    }

    function shapeStar() {
        const pts = [];
        for (let i = 0; i <= 10; i++) {
            const a = -Math.PI / 2 + i * Math.PI / 5;
            const r = i % 2 === 0 ? 0.42 : 0.18;
            pts.push([0.5 + r * Math.cos(a), 0.5 + r * Math.sin(a)]);
        }
        return [pts];
    }

    function shapeFlower() {
        return [sample(t => {
            const r = 0.34 * Math.cos(5 * t) + 0.12;
            return [0.5 + r * Math.cos(t), 0.5 + r * Math.sin(t)];
        }, 90, 0, Math.PI * 2)];
    }

    function shapeSun() {
        const paths = [sample(t => [0.5 + 0.2 * Math.cos(t), 0.5 + 0.2 * Math.sin(t)], 40, 0, Math.PI * 2)];
        for (let i = 0; i < 8; i++) {
            const a = i * Math.PI / 4;
            paths.push([
                [0.5 + 0.28 * Math.cos(a), 0.5 + 0.28 * Math.sin(a)],
                [0.5 + 0.42 * Math.cos(a), 0.5 + 0.42 * Math.sin(a)]
            ]);
        }
        return paths;
    }

    function shapeSmiley() {
        const paths = [sample(t => [0.5 + 0.32 * Math.cos(t), 0.5 + 0.32 * Math.sin(t)], 44, 0, Math.PI * 2)];
        paths.push([[0.39, 0.4], [0.4, 0.45]]);
        paths.push([[0.61, 0.4], [0.6, 0.45]]);
        paths.push(sample(t => [0.5 + 0.16 * Math.cos(t), 0.52 + 0.14 * Math.sin(t)], 14, 0.4, Math.PI - 0.4));
        return paths;
    }

    function shapeWave() {
        return [sample(t => [0.12 + 0.76 * (t / (Math.PI * 4)), 0.5 + 0.13 * Math.sin(t)], 60, 0, Math.PI * 4)];
    }

    function shapeHouse() {
        return [
            [[0.3, 0.55], [0.3, 0.82], [0.7, 0.82], [0.7, 0.55], [0.3, 0.55]],
            [[0.24, 0.57], [0.5, 0.3], [0.76, 0.57]],
            [[0.46, 0.82], [0.46, 0.66], [0.56, 0.66], [0.56, 0.82]]
        ];
    }

    function shapeCat() {
        const paths = [sample(t => [0.5 + 0.26 * Math.cos(t), 0.55 + 0.24 * Math.sin(t)], 40, 0, Math.PI * 2)];
        paths.push([[0.31, 0.42], [0.33, 0.22], [0.46, 0.35]]);
        paths.push([[0.69, 0.42], [0.67, 0.22], [0.54, 0.35]]);
        paths.push([[0.4, 0.5], [0.42, 0.51]]);
        paths.push([[0.6, 0.5], [0.58, 0.51]]);
        paths.push([[0.5, 0.58], [0.5, 0.63]]);
        paths.push([[0.5, 0.63], [0.44, 0.67]]);
        paths.push([[0.5, 0.63], [0.56, 0.67]]);
        [-0.03, 0.02].forEach(dy => {
            paths.push([[0.24, 0.6 + dy], [0.36, 0.62 + dy]]);
            paths.push([[0.76, 0.6 + dy], [0.64, 0.62 + dy]]);
        });
        return paths;
    }

    function shapeTree() {
        return [
            [[0.5, 0.82], [0.5, 0.55]],
            [[0.5, 0.67], [0.4, 0.58]],
            [[0.5, 0.62], [0.6, 0.54]],
            sample(t => [0.5 + 0.24 * Math.cos(t), 0.4 + 0.22 * Math.sin(t)], 40, 0, Math.PI * 2)
        ];
    }

    function shapeSpiral() {
        return [sample(t => {
            const r = 0.03 + 0.3 * (t / (Math.PI * 4));
            return [0.5 + r * Math.cos(t), 0.5 + r * Math.sin(t)];
        }, 80, 0, Math.PI * 4)];
    }

    function shapeCloud() {
        return [[0.38, 0.56, 0.13], [0.52, 0.48, 0.17], [0.66, 0.56, 0.13]]
            .map(([x, y, r]) => sample(t => [x + r * Math.cos(t), y + r * Math.sin(t)], 26, 0, Math.PI * 2));
    }

    const SHAPES = [
        { name: '心', make: shapeHeart },
        { name: '星星', make: shapeStar },
        { name: '花', make: shapeFlower },
        { name: '太阳', make: shapeSun },
        { name: '笑脸', make: shapeSmiley },
        { name: '波浪', make: shapeWave },
        { name: '房子', make: shapeHouse },
        { name: '猫脸', make: shapeCat },
        { name: '树', make: shapeTree },
        { name: '螺旋', make: shapeSpiral },
        { name: '云', make: shapeCloud }
    ];

    function cssVar(name, dflt) {
        const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
        return v || dflt;
    }

    function myInk() { return cssVar('--accent-color', '#b08d6e'); }
    function taInk() { return cssVar('--partner-ink', '#7f8fa6'); }

    function pxScale() {
        if (!canvas) return 1;
        const w = canvas.getBoundingClientRect().width || 320;
        return canvas.width / w;
    }

    function initDraw() {
        canvas = document.getElementById('gm-canvas');
        ctx = canvas.getContext('2d');
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        const pos = (e) => {
            const r = canvas.getBoundingClientRect();
            return {
                x: (e.clientX - r.left) * (canvas.width / r.width),
                y: (e.clientY - r.top) * (canvas.height / r.height)
            };
        };

        canvas.addEventListener('pointerdown', (e) => {
            if (artTurn !== 'me' || artBusy) return;
            drawing = true;
            strokeCount++;
            try { canvas.setPointerCapture(e.pointerId); } catch (err) { }
            const p = pos(e);
            ctx.strokeStyle = myInk();
            ctx.lineWidth = Math.max(1.2, brush * pxScale());
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
        });
        canvas.addEventListener('pointermove', (e) => {
            if (!drawing || artTurn !== 'me' || artBusy) return;
            const p = pos(e);
            ctx.strokeStyle = myInk();
            ctx.lineWidth = Math.max(1.2, brush * pxScale());
            ctx.lineTo(p.x, p.y);
            ctx.stroke();
        });
        const stop = () => { drawing = false; };
        canvas.addEventListener('pointerup', stop);
        canvas.addEventListener('pointerleave', stop);
        canvas.addEventListener('pointercancel', stop);

        document.getElementById('gm-clear').addEventListener('click', clearAll);
        document.getElementById('gm-size').addEventListener('click', (e) => {
            brush = brush === 3 ? 7 : 3;
            e.currentTarget.textContent = brush === 3 ? '细笔' : '粗笔';
        });
        document.getElementById('gm-done').addEventListener('click', endMyTurn);
    }

    function sizeCanvas() {
        if (!canvas) return;
        const wrap = document.getElementById('gm-canvas-wrap');
        if (!wrap) return;
        const w = wrap.clientWidth || 320;
        const h = wrap.clientHeight || 240;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        canvas.style.width = w + 'px';
        canvas.style.height = h + 'px';
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
    }

    function clearCanvas() {
        if (!ctx) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        strokeCount = 0;
    }

    function cancelAnim() {
        if (artAnim) { try { artAnim(); } catch (e) { } artAnim = null; }
    }

    function clearAll() {
        cancelAnim();
        clearCanvas();
        artBusy = false;
        artTurn = 'me';
        updateArtStatus();
    }

    function updateArtStatus() {
        const st = document.getElementById('gm-draw-status');
        if (st) {
            st.innerHTML = artTurn === 'me'
                ? `轮到你画 · 第 ${artRound} 轮`
                : `<b>${esc(taName())}</b> 正在画 · 第 ${artRound} 轮`;
        }
        const done = document.getElementById('gm-done');
        if (done) done.disabled = artBusy;
    }

    function scrollTalksIntoView(box) {
        try {
            box.scrollTop = box.scrollHeight;
            const panel = box.closest('.gm-view');
            if (!panel) return;
            // 只做「刚好把最新气泡露出来」的最小滚动，避免把棋盘整个顶出视野
            const pr = panel.getBoundingClientRect();
            const br = box.getBoundingClientRect();
            if (!br.height || !pr.height) return;
            const pad = 8;
            if (br.bottom > pr.bottom - pad) {
                panel.scrollTop += Math.ceil(br.bottom - pr.bottom + pad);
            } else if (br.top < pr.top + pad) {
                panel.scrollTop -= Math.ceil(pr.top - br.top + pad);
            }
        } catch (e) { }
    }

    function pushBubble(text) {
        const talks = document.getElementById('gm-talks');
        if (!talks || !text) return;
        const div = document.createElement('div');
        div.className = 'gm-bubble gm-bubble-ta';
        div.textContent = text;
        talks.appendChild(div);
        scrollTalksIntoView(talks);
    }

    function startArt() {
        cancelAnim();
        artRound = 1;
        artTurn = 'me';
        artBusy = false;
        clearCanvas();
        sizeCanvas();
        updateArtStatus();
        const talks = document.getElementById('gm-talks');
        if (talks) {
            const hello = strictCardLine(40);
            talks.innerHTML = hello ? `<div class="gm-bubble gm-bubble-ta">${esc(hello)}</div>` : '';
        }
    }

    function endMyTurn() {
        if (artTurn !== 'me' || artBusy) return;
        if (strokeCount < 1) {
            showNotification('先添几笔，再交给 TA', 'warning', 2000);
            return;
        }
        artTurn = 'ta';
        artBusy = true;
        updateArtStatus();
        setTimeout(() => { if (artTurn === 'ta' && artBusy) partnerDraw(); }, 420 + Math.random() * 380);
    }

    /* ---------- 他画的时候：随手乱涂 + 偶尔写几个字母 ---------- */
    let lastArtTalkAt = 0;
    const ART_TALK_GAP = 11000;          // 画布下面的话，至少隔 11 秒才冒一句
    const ART_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

    function artSay(text, chance) {
        if (!text) return;
        if (chance != null && Math.random() >= chance) return;
        const now = Date.now();
        if (now - lastArtTalkAt < ART_TALK_GAP) return;
        lastArtTalkAt = now;
        pushBubble(text);
    }

    function pickWord() {
        // 画布上只写字母：2~5 个，偶尔大小写混着
        const n = 2 + Math.floor(Math.random() * 4);
        let s = '';
        for (let i = 0; i < n; i++) {
            const ch = ART_LETTERS[Math.floor(Math.random() * ART_LETTERS.length)];
            s += Math.random() < 0.22 ? ch.toLowerCase() : ch;
        }
        return s;
    }

    /* 随手涂：几条不规矩的线，方向一直在偏 */
    function doodleSeq(w, h) {
        const out = [];
        const strokes = 1 + Math.floor(Math.random() * 3);
        for (let s = 0; s < strokes; s++) {
            const n = 12 + Math.floor(Math.random() * 26);
            let x = w * (0.16 + Math.random() * 0.68);
            let y = h * (0.18 + Math.random() * 0.64);
            let ang = Math.random() * Math.PI * 2;
            const stepW = w * (0.018 + Math.random() * 0.03);
            const stepH = h * (0.018 + Math.random() * 0.03);
            for (let i = 0; i < n; i++) {
                out.push({ x: x, y: y, brk: i === 0, lw: 0.8 + Math.random() * 0.9 });
                ang += (Math.random() - 0.5) * 1.1;
                x += Math.cos(ang) * stepW + (Math.random() - 0.5) * 2;
                y += Math.sin(ang) * stepH + (Math.random() - 0.5) * 2;
                x = Math.max(w * 0.05, Math.min(w * 0.95, x));
                y = Math.max(h * 0.05, Math.min(h * 0.95, y));
            }
        }
        return out;
    }

    /* 形状路线：每个点也抖一下，画出来就不那么工整 */
    function shapeSeq(shape, w, h) {
        const paths = shape.make();
        const size = Math.min(w, h) * (0.5 + Math.random() * 0.26);
        const cx = w * (0.32 + Math.random() * 0.36);
        const cy = h * (0.34 + Math.random() * 0.3);
        const jit = size * 0.022;
        const seq = [];
        paths.forEach(path => {
            path.forEach((pt, i) => {
                seq.push({
                    x: cx + (pt[0] - 0.5) * size + (Math.random() - 0.5) * jit * 2,
                    y: cy + (pt[1] - 0.5) * size + (Math.random() - 0.5) * jit * 2,
                    brk: i === 0,
                    lw: 0.9 + Math.random() * 0.6
                });
            });
        });
        return seq;
    }

    /* 在画布上歪着写几个字母 */
    function drawWord(word, w, h) {
        if (!word || !ctx) return;
        ctx.save();
        ctx.translate(w * (0.2 + Math.random() * 0.6), h * (0.24 + Math.random() * 0.52));
        ctx.rotate((Math.random() - 0.5) * 0.55);
        const fs = Math.min(w, h) * (0.1 + Math.random() * 0.07);
        ctx.font = 'italic ' + fs + 'px "Segoe Script", "Bradley Hand", "Comic Sans MS", "Courier New", cursive';
        ctx.fillStyle = taInk();
        ctx.globalAlpha = 0.58 + Math.random() * 0.24;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const chars = Array.from(String(word)).slice(0, 6);
        const step = fs * (0.62 + Math.random() * 0.08);
        let ox = -(chars.length - 1) * step / 2;
        chars.forEach(ch => {
            ctx.save();
            ctx.translate(ox, (Math.random() - 0.5) * fs * 0.3);
            ctx.rotate((Math.random() - 0.5) * 0.26);
            ctx.fillText(ch, 0, 0);
            ctx.restore();
            ox += step;
        });
        ctx.restore();
    }

    function partnerDraw() {
        if (!ctx || !canvas) return;
        const w = canvas.width, h = canvas.height;
        const useShape = Math.random() < 0.32;
        const shape = useShape ? SHAPES[Math.floor(Math.random() * SHAPES.length)] : null;
        const seq = useShape ? shapeSeq(shape, w, h) : doodleSeq(w, h);
        if (!seq.length) { finishPartner(''); return; }

        /* 画的时候偶尔掺几个字，和线条叠在一起 */
        const words = [];
        const wordN = Math.random() < 0.45 ? (Math.random() < 0.35 ? 2 : 1) : 0;
        for (let i = 0; i < wordN; i++) words.push(pickWord());

        artSay(strictCardLine(40), 0.25);

        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = taInk();

        let i = 0;
        let raf = 0;
        const dur = 1500 + Math.random() * 1900 + seq.length * 2;
        const t0 = performance.now();
        const frame = (now) => {
            const p = Math.min(1, (now - t0) / dur);
            const target = Math.floor(p * seq.length);
            while (i < target) {
                const it = seq[i];
                if (it.brk) {
                    ctx.beginPath();
                    ctx.moveTo(it.x, it.y);
                } else {
                    ctx.lineWidth = Math.max(1.1, 2.1 * pxScale() * (it.lw || 1));
                    ctx.lineTo(it.x, it.y);
                    ctx.stroke();
                }
                i++;
            }
            /* 字跟着笔画进度慢慢出现，不是最后一次性甩上去 */
            if (p >= 0.55 && words.length && !words.__done) {
                words.__done = true;
                words.forEach(wd => drawWord(wd, w, h));
            }
            if (p < 1) raf = requestAnimationFrame(frame);
            else { artAnim = null; finishPartner(shape ? shape.name : ''); }
        };
        artAnim = () => cancelAnimationFrame(raf);
        raf = requestAnimationFrame(frame);
    }

    function finishPartner(shapeName) {
        artBusy = false;
        artTurn = 'me';
        artRound++;
        updateArtStatus();
        /* 画完不急着说话：隔一两秒，而且整体有冷却 */
        setTimeout(() => {
            artSay(strictCardLine(40), 0.45);
        }, 1400 + Math.random() * 2600);
    }

    /* ============================================================
       牌桌动作：悔棋 / 卖萌 / 掀桌（双方都能用，对方可以答应或不答应）
       ============================================================ */
    const ACTIONS = {
        undo: {
            label: '悔棋', accept: 0.55,
            askMe: [], askTa: [], ok: [], no: []
        },
        cute: {
            label: '卖萌', accept: 0.8,
            askMe: [], askTa: [], ok: [], no: []
        },
        flip: {
            label: '掀桌', accept: 0.5,
            askMe: [], askTa: [], ok: [], no: []
        }
    };

    const partnerAsk = { gk: null, tt: null };

    function talkId(prefix) {
        return { gk: 'gk-talks', tt: 'tt-talks', gm: 'gm-talks', fc: 'fc-talks', sn: 'sn-talks', st: 'st-talks', pn: 'pn-talks' }[prefix] || '';
    }

    function pushTalk(prefix, text, who) {
        const box = document.getElementById(talkId(prefix));
        if (!box || !text) return;
        const d = document.createElement('div');
        d.className = 'gm-bubble ' + (who === 'me' ? 'gm-bubble-me' : 'gm-bubble-ta');
        d.textContent = text;
        box.appendChild(d);
        scrollTalksIntoView(box);
        while (box.children.length > 8) box.removeChild(box.firstChild);
    }

    function one(list) { return list[Math.floor(Math.random() * list.length)]; }

    // 梦角偶尔说一句字卡里的话
    function maybeCardLine(prefix, chance) {
        if (Math.random() >= (chance == null ? 0.3 : chance)) return;
        const text = pickLibLine(['该你了。', '想清楚再下。', '这步有意思。', '我盯着你呢。'], 0.85);
        pushTalk(prefix, text, 'ta');
    }

    function statusOf(prefix, html) {
        const id = prefix === 'gk' ? 'gk-status' : 'gm-ttt-status';
        const el = document.getElementById(id);
        if (el) el.innerHTML = html;
    }

    function clearAsk(prefix) {
        const el = document.getElementById(prefix === 'gk' ? 'gk-ask' : 'tt-ask');
        if (el) el.innerHTML = '';
        if (partnerAsk[prefix]) partnerAsk[prefix] = null;
    }

    function gameApi(prefix) {
        if (prefix === 'gk') {
            return {
                over: () => gkOver,
                busy: () => gkBusy,
                drop: (n) => {
                    let k = 0;
                    while (k < n && gkHist.length) {
                        const m = gkHist.pop();
                        gkState[m.i] = 0;
                        k++;
                    }
                    gkWin = [];
                    gkRender();
                    return k;
                },
                reset: () => resetGomoku(),
                taMove: () => { if (!gkOver) { gkBusy = true; setTimeout(gkTaMove, 420); } },
                skip: () => { gkSkip = true; }
            };
        }
        return {
            over: () => tttOver,
            busy: () => tttBusy,
            drop: (n) => {
                let k = 0;
                while (k < n && tttHist.length) {
                    const m = tttHist.pop();
                    tttBoard[m.i] = '';
                    k++;
                }
                renderTtt();
                return k;
            },
            reset: () => resetTtt(),
            taMove: () => { if (!tttOver) { tttBusy = true; setTimeout(tttTaMove, 400); } },
            skip: () => { tttSkip = true; }
        };
    }

    function applyFlip(prefix) {
        const api = gameApi(prefix);
        api.reset();
        statusOf(prefix, '桌子被掀了，棋子撒了一地，重开一局吧');
        pushTalk(prefix, strictCardLine(40), 'ta');
    }

    // 我提出的请求：TA 决定答不答应
    function userAct(prefix, kind) {
        const cfg = ACTIONS[kind];
        if (!cfg) return;
        const api = gameApi(prefix);
        if (api.busy()) return;
        if (api.over()) {
            showNotification('这局已经结束了，重开一局再折腾吧', 'info', 1800);
            return;
        }
        statusOf(prefix, `你提出了「${cfg.label}」，等 ${esc(taName())} 回答…`);
        setTimeout(() => {
            const ok = Math.random() < cfg.accept;
            if (!ok) {
                const taNo = strictCardLine(40);
                statusOf(prefix, `<b>${esc(taName())}没答应${taNo ? '：' + esc(taNo) : ''}</b>`);
                pushTalk(prefix, taNo, 'ta');
                return;
            }
            pushTalk(prefix, strictCardLine(40), 'ta');
            if (kind === 'undo') {
                const n = api.drop(2);
                statusOf(prefix, n ? `TA 让你悔了一步，重新下吧` : '还没落子呢，没什么可悔的');
            } else if (kind === 'cute') {
                api.skip();
                statusOf(prefix, `TA 心软了，让了你一步`);
            } else {
                applyFlip(prefix);
            }
        }, 900 + Math.random() * 800);
    }

    function askHTML(kind) {
        const cfg = ACTIONS[kind];
        return `
            <div class="gm-ask-card">
                <div class="gm-ask-text"><b>${esc(taName())}</b> 想${cfg.label}：${esc(strictCardLine(40) || '')}</div>
                <div class="gm-ask-btns">
                    <button class="gm-ask-btn yes" data-ans="yes">答应</button>
                    <button class="gm-ask-btn no" data-ans="no">不答应</button>
                </div>
            </div>`;
    }

    // TA 主动提出请求：我来决定
    function maybePartnerAct(prefix) {
        if (Math.random() > (typeof window.prob === 'function' ? window.prob('gameTaAsk', 0.16) : 0.16)) return;
        const api = gameApi(prefix);
        if (api.over() || api.busy() || partnerAsk[prefix]) return;
        const kinds = ['undo', 'cute', 'flip'];
        const kind = kinds[Math.floor(Math.random() * kinds.length)];
        partnerAsk[prefix] = kind;
        const box = document.getElementById(prefix === 'gk' ? 'gk-ask' : 'tt-ask');
        if (box) box.innerHTML = askHTML(kind);
        statusOf(prefix, `${esc(taName())}想${ACTIONS[kind].label}，等你回答`);
        pushTalk(prefix, strictCardLine(40), 'ta');
    }

    function answerPartner(prefix, yes) {
        const kind = partnerAsk[prefix];
        if (!kind) return;
        const cfg = ACTIONS[kind];
        const api = gameApi(prefix);
        partnerAsk[prefix] = null;
        const box = document.getElementById(prefix === 'gk' ? 'gk-ask' : 'tt-ask');
        if (box) box.innerHTML = '';

        if (!yes) {
            pushTalk(prefix, strictCardLine(40), 'ta');
            statusOf(prefix, `你没答应，${esc(taName())}只好接着下`);
            return;
        }

        pushTalk(prefix, strictCardLine(40), 'ta');
        if (kind === 'undo') {
            api.drop(1);
            statusOf(prefix, `${esc(taName())}悔了一步，重新想`);
            api.taMove();
        } else if (kind === 'cute') {
            statusOf(prefix, `你答应了，${esc(taName())}多走一步`);
            api.taMove();
        } else {
            applyFlip(prefix);
        }
    }

    function bindActs() {
        ['gk', 'tt'].forEach(prefix => {
            const bar = document.getElementById(prefix + '-actbar');
            if (bar) {
                bar.addEventListener('click', (e) => {
                    const b = e.target.closest('[data-act]');
                    if (!b) return;
                    userAct(prefix, b.dataset.act);
                });
            }
            const ask = document.getElementById(prefix === 'gk' ? 'gk-ask' : 'tt-ask');
            if (ask) {
                ask.addEventListener('click', (e) => {
                    const b = e.target.closest('[data-ans]');
                    if (!b) return;
                    answerPartner(prefix, b.dataset.ans === 'yes');
                });
            }
        });
    }

    /* ============================================================
       飞行棋：传统十字棋盘（四角基地 + 四条彩色跑道 + 中心终点）
       跑道 24 格：每臂 6 格，由外向内
       ============================================================ */
    const FC_N = 24;
    const FC_RED = '#e0674f', FC_YELLOW = '#e8c14f', FC_GREEN = '#5fbf7f', FC_BLUE = '#4f8ee0';
    const FC_COLORS = [FC_RED, FC_YELLOW, FC_GREEN, FC_BLUE];
    // 红臂（左）→ 黄臂（上）→ 绿臂（右）→ 蓝臂（下），每臂都由外端进、向内收
    const FC_RC = [
        [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5],
        [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
        [8, 14], [8, 13], [8, 12], [8, 11], [8, 10], [8, 9],
        [14, 8], [13, 8], [12, 8], [11, 8], [10, 8], [9, 8]
    ];
    const FC_ARM_COLORS = [FC_RED, FC_YELLOW, FC_GREEN, FC_BLUE];
    let fcPlayers = [];
    let fcTurn = 0;
    let fcBusy = false;
    let fcOver = false;
    let fcLastPeople = [];

    function fcRC(i) {
        const rc = FC_RC[((i % FC_N) + FC_N) % FC_N];
        return rc || [7, 0];
    }

    function fcBuildBoard() {
        const board = document.getElementById('fc-board');
        if (!board) return;
        const pads = () => [0, 1, 2, 3].map(k => `<span class="fc-pad" data-pad="${k}"></span>`).join('');
        const base = (area, color, bi) =>
            '<div class="fc-base" data-base="' + bi + '" style="grid-area:' + area + ';background:' + color + '1a;border:1.5px solid ' + color + '80;color:' + color + '">' +
            pads() + '<em class="fc-plane">✈</em></div>';
        const lane = (area, color) => `<div class="fc-lane" style="grid-area:${area};background:${color}10"></div>`;

        let html = '';
        html += base('1 / 1 / 7 / 7', FC_RED, 0);        // 左上 红
        html += base('1 / 10 / 7 / 16', FC_YELLOW, 1);   // 右上 黄
        html += base('10 / 10 / 16 / 16', FC_GREEN, 2);  // 右下 绿
        html += base('10 / 1 / 16 / 7', FC_BLUE, 3);     // 左下 蓝
        html += lane('1 / 7 / 7 / 10', FC_YELLOW);    // 上跑道带
        html += lane('7 / 10 / 10 / 16', FC_GREEN);   // 右跑道带
        html += lane('10 / 7 / 16 / 10', FC_BLUE);    // 下跑道带
        html += lane('7 / 1 / 10 / 7', FC_RED);       // 左跑道带

        FC_RC.forEach((rc, i) => {
            const color = FC_ARM_COLORS[Math.floor(i / 6)] || FC_RED;
            html += `<div class="fc-cell" data-i="${i}" style="grid-row:${rc[0] + 1};grid-column:${rc[1] + 1};--fc-c:${color}"></div>`;
        });

        html += `<div class="fc-home"><span>终点</span></div>`;
        board.innerHTML = html;
    }

    function fcRender() {
        const board = document.getElementById('fc-board');
        if (!board) return;
        board.querySelectorAll('.fc-cell').forEach(el => {
            el.innerHTML = '';
            el.classList.remove('fc-start');
        });
        board.querySelectorAll('.fc-pad').forEach(el => { el.innerHTML = ''; el.classList.remove('has-piece'); });
        fcPlayers.forEach((p, pi) => {
            const dot = document.createElement('span');
            dot.className = 'fc-piece';
            dot.style.background = p.color;
            dot.innerHTML = '<i>✈</i>';
            if (p.base) {
                // 还在基地：只有掷到 6 才能起飞
                const baseEl = board.querySelector('.fc-base[data-base="' + (pi % 4) + '"]');
                const pad = baseEl && baseEl.querySelector('.fc-pad[data-pad="' + (pi % 4) + '"]');
                if (pad) { pad.classList.add('has-piece'); pad.appendChild(dot); }
            } else {
                const cell = board.querySelector(`.fc-cell[data-i="${p.pos}"]`);
                if (cell) cell.appendChild(dot);
            }
        });
        fcPlayers.forEach(p => {
            if (p.base) return;
            const c = board.querySelector(`.fc-cell[data-i="${p.start}"]`);
            if (c) c.classList.add('fc-start');
        });
        const opp = document.getElementById('fc-opp');
        if (opp) {
            opp.innerHTML = fcPlayers.map(p =>
                `<span class="fc-mini"><i style="background:${p.color}"></i>${esc(p.name)} ${p.base ? '基地' : Math.min(p.steps, FC_N) + '/' + FC_N}</span>`
            ).join('');
        }
    }

    function fcSay(text, who, name) {
        if (!text) return;
        const box = document.getElementById('fc-talks');
        if (!box) return;
        const d = document.createElement('div');
        d.className = 'gm-bubble ' + (who === 'me' ? 'gm-bubble-me' : 'gm-bubble-ta');
        if (name && who !== 'me') {
            d.innerHTML = `<b class="gm-bubble-name">${esc(name)}</b>${esc(text)}`;
        } else {
            d.textContent = text;
        }
        box.appendChild(d);
        scrollTalksIntoView(box);
        while (box.children.length > 8) box.removeChild(box.firstChild);
    }

    function fcDice(n) {
        const el = document.getElementById('fc-dice');
        if (el) {
            el.textContent = n;
            el.classList.remove('fc-dice-hit');
            void el.offsetWidth;
            el.classList.add('fc-dice-hit');
        }
    }

    function fcRollAnim(cb) {
        const el = document.getElementById('fc-dice');
        let ticks = 0;
        const timer = setInterval(() => {
            fcDice(1 + Math.floor(Math.random() * 6));
            ticks++;
            if (ticks >= 7) {
                clearInterval(timer);
                const n = 1 + Math.floor(Math.random() * 6);
                fcDice(n);
                cb(n);
            }
        }, 70);
    }

    function fcStatus(html) {
        const el = document.getElementById('fc-status');
        if (el) el.innerHTML = html;
    }

    function fcSetRoll(on) {
        const btn = document.getElementById('fc-roll');
        if (!btn) return;
        btn.disabled = !on;
        btn.classList.toggle('fc-wait', !on);
    }

    function fcStart(people) {
        fcLastPeople = people || [];
        fcPlayers = [{ key: 'me', name: '我', color: FC_COLORS[0] }]
            .concat(fcLastPeople.map((p, i) => ({ key: p.id, name: p.name, color: FC_COLORS[(i + 1) % 4] })));
        const n = fcPlayers.length;
        fcPlayers.forEach((p, i) => {
            p.start = Math.round(i * FC_N / n) % FC_N;
            p.steps = 0;
            p.pos = p.start;
            p.base = true;          // 都停在基地，掷到 6 才起飞
            p.sixStreak = 0;
        });
        fcTurn = 0;
        fcBusy = false;
        fcOver = false;
        const talks = document.getElementById('fc-talks');
        if (talks) talks.innerHTML = '';
        fcBuildBoard();
        fcRender();
        fcDice(1);
        fcStatus('轮到你先掷骰子 · 掷到 6 才能起飞');
        fcSetRoll(true);
        const view = document.getElementById('gm-view-fly');
        if (view) { view.scrollTop = 0; setTimeout(() => { view.scrollTop = 0; }, 60); }
        const hello = strictCardLine(40);
        if (hello) fcSay(hello, 'ta', fcPlayers[1] ? fcPlayers[1].name : '');
    }

    function fcEndTurn() {
        if (fcOver) return;
        fcTurn = (fcTurn + 1) % fcPlayers.length;
        const p = fcPlayers[fcTurn];
        if (!p) return;
        if (p.key === 'me') {
            fcBusy = false;
            fcStatus(p.base ? '轮到你了 · 掷到 6 才能起飞' : '轮到你了，掷骰子吧');
            fcSetRoll(true);
        } else {
            fcBusy = true;
            fcSetRoll(false);
            fcStatus(`<b>${esc(p.name)}</b> 正在掷骰子…`);
            setTimeout(() => fcTaTurn(p), 700 + Math.random() * 700);
        }
    }

    function fcTaTurn(p) {
        if (fcOver) return;
        fcRollAnim((n) => {
            fcSay(`${p.name} 掷出 ${n}`, 'ta');
            if (Math.random() < 0.3) {
                const line = strictCardLine(40);
                if (line) setTimeout(() => fcSay(line, 'ta', p.name), 380);
            }
            fcMove(p, n, () => fcAfterMove(p, n));
        });
    }

    function fcStomp(p) {
        const victims = fcPlayers.filter(o => o !== p && !o.base && o.pos === p.pos);
        if (!victims.length) return;
        victims.forEach(v => {
            v.base = true;
            v.steps = 0;
            v.pos = v.start;
            v.sixStreak = 0;
            fcSay(`${v.name} 被踩回基地`, 'ta');
        });
        const who = p.key === 'me' ? '你' : p.name;
        fcStatus(`<b>${esc(who)}</b> 踩到 ${victims.map(v => esc(v.name)).join('、')}，打回出发点`);
        fcRender();
    }

    function fcMove(p, n, done) {
        fcBusy = true;
        fcSetRoll(false);
        const who = p.key === 'me' ? '你' : p.name;

        // 在基地：只有掷到 6 才能起飞
        if (p.base) {
            if (n !== 6) {
                fcStatus(`<b>${esc(who)}</b> 掷出 ${n}，还没到 6，飞不了`);
                fcSay(p.key === 'me' ? `${n} 点，起飞要 6。` : `${n} 点，还飞不了。`, p.key === 'me' ? 'me' : 'ta', p.key === 'me' ? '' : p.name);
                setTimeout(done, 520);
                return;
            }
            p.base = false;
            p.steps = 0;
            p.pos = p.start;
            fcRender();
            fcStatus(`<b>${esc(who)}</b> 掷出 6，起飞！`);
            fcSay(p.key === 'me' ? '6，走你。' : '起飞了。', p.key === 'me' ? 'me' : 'ta', p.key === 'me' ? '' : p.name);
            setTimeout(() => { fcStomp(p); done(); }, 420);
            return;
        }

        let left = n;
        const step = () => {
            if (fcOver) return;
            if (left <= 0) {
                // 踩子：落点上有别人的棋子，直接打回他的出发点
                fcStomp(p);
                if (p.steps >= FC_N) {
                    fcOver = true;
                    fcBusy = false;
                    fcSetRoll(false);
                    fcStatus(`<b>${esc(p.key === 'me' ? '你' : p.name)}先绕完了！</b>`);
                    fcSay(p.key === 'me' ? '你赢了' : `${p.name}：我先到终点了。`, 'ta');
                    return;
                }
                done();
                return;
            }
            p.steps++;
            p.pos = (p.start + p.steps) % FC_N;
            left--;
            fcRender();
            setTimeout(step, 150);
        };
        step();
    }

    // 掷出 6 可以再掷一次（连掷三个 6 本轮作废）
    function fcAfterMove(p, n) {
        if (fcOver) return;
        if (n === 6) {
            p.sixStreak = (p.sixStreak || 0) + 1;
            if (p.sixStreak < 3) {
                if (p.key === 'me') {
                    fcBusy = false;
                    fcSetRoll(true);
                    fcStatus('掷出 6，再掷一次');
                } else {
                    fcBusy = true;
                    fcSetRoll(false);
                    fcStatus(`<b>${esc(p.name)}</b> 掷出 6，再掷一次…`);
                    setTimeout(() => fcTaTurn(p), 850);
                }
                return;
            }
            fcStatus(`<b>${esc(p.key === 'me' ? '你' : p.name)}</b> 连掷三个 6，这轮不算`);
        }
        p.sixStreak = 0;
        fcEndTurn();
    }

    function flyInit() {
        fcBuildBoard();
        const roll = document.getElementById('fc-roll');
        if (roll && !roll.__bound) {
            roll.__bound = true;
            roll.addEventListener('click', () => {
                if (fcOver) { showNotification('这局结束了，重开一局吧', 'info', 1800); return; }
                if (fcBusy) return;
                const p = fcPlayers[fcTurn];
                if (!p || p.key !== 'me') return;
                fcBusy = true;
                fcSetRoll(false);
                fcRollAnim((n) => {
                    fcSay(`你掷出 ${n}`, 'me');
                    fcMove(p, n, () => fcAfterMove(p, n));
                });
            });
        }
        const reset = document.getElementById('fc-reset');
        if (reset && !reset.__bound) {
            reset.__bound = true;
            reset.addEventListener('click', () => {
                if (!fcLastPeople.length) { showView('picker'); return; }
                fcStart(fcLastPeople);
            });
        }
        const fv = document.getElementById('gm-view-fly');
        if (fv) { fv.scrollTop = 0; setTimeout(() => { if (fv.scrollTop > 0) fv.scrollTop = 0; }, 80); }
    }

    /* ============================================================
       游戏内聊天
       ============================================================ */
    const TALKS_OF = {
        gomoku: 'gk-talks', ttt: 'tt-talks', draw: 'gm-talks', fly: 'fc-talks',
        snake: 'sn-talks', stack: 'st-talks', pong: 'pn-talks'
    };

    function chatSay(text, who, name) {
        const id = TALKS_OF[view];
        if (!id || !text) return;
        const box = document.getElementById(id);
        if (!box) return;
        const d = document.createElement('div');
        d.className = 'gm-bubble ' + (who === 'me' ? 'gm-bubble-me' : 'gm-bubble-ta');
        if (name && who !== 'me') d.innerHTML = `<b class="gm-bubble-name">${esc(name)}</b>${esc(text)}`;
        else d.textContent = text;
        box.appendChild(d);
        scrollTalksIntoView(box);
        while (box.children.length > 8) box.removeChild(box.firstChild);
    }

    function taChatReply() {
        // 他说话只用自己的字卡库，库里没有就不出声（不再用系统自带的应声）
        const line = strictCardLine(44);
        if (!line) return;
        const who = (view === 'fly' && fcPlayers.length > 2)
            ? fcPlayers[1 + Math.floor(Math.random() * (fcPlayers.length - 1))]
            : null;
        setTimeout(() => {
            if (!TALKS_OF[view]) return;
            chatSay(line, 'ta', who ? who.name : '');
        }, 900 + Math.random() * 1400);
    }

    function sendChat() {
        const input = document.getElementById('gm-chat-input');
        if (!input) return;
        const text = (input.value || '').trim();
        if (!text) return;
        input.value = '';
        chatSay(text, 'me');
        if (Math.random() < (typeof window.prob === 'function' ? window.prob('gameTaChat', 0.75) : 0.75)) taChatReply();
    }

    function bindChat() {
        const send = document.getElementById('gm-chat-send');
        const input = document.getElementById('gm-chat-input');
        if (send && !send.__bound) {
            send.__bound = true;
            send.addEventListener('click', sendChat);
        }
        if (input && !input.__bound) {
            input.__bound = true;
            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') { e.preventDefault(); sendChat(); }
            });
        }
    }

    /* 玩着玩着，他自己会从字卡库里挑一句发过来 */
    let driftTimer = null;
    function startCardDrift() {
        if (driftTimer) return;
        driftTimer = setInterval(() => {
            try {
                if (!sheet || sheet.classList.contains('rs-hidden')) return;
                if (!TALKS_OF[view]) return;
                if (Math.random() > (typeof window.prob === 'function' ? window.prob('gameTaCard', 0.26) : 0.26)) return;
                const line = strictCardLine(44);
                if (!line) return;
                const who = (view === 'fly' && fcPlayers.length > 2)
                    ? fcPlayers[1 + Math.floor(Math.random() * (fcPlayers.length - 1))]
                    : null;
                chatSay(line, 'ta', who ? who.name : '');
            } catch (e) { }
        }, 18000);
    }

    /* ============================================================
       开关
       ============================================================ */
    function open() {
        build();
        sheet.classList.remove('rs-hidden');
        showView('lobby');
        startCardDrift();
        const last = loadLastPartner();
        if (last) partner = last;
    }

    function close() {
        if (window.Arcade) window.Arcade.stop();
        if (sheet) sheet.classList.add('rs-hidden');
        swapAsk = null;
        const sb = document.getElementById('gm-swap');
        if (sb) sb.style.display = 'none';
        const wb = document.getElementById('gm-watch');
        if (wb) { wb.style.display = 'none'; wb.innerHTML = ''; }
    }

    window.openGameRoom = open;
    window.closeGameRoom = close;
    window.GameRoom = { open, close };
})();
