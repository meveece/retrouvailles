/**
 * his-phone.js —— 「他的手机」
 *
 * 一台摆在你面前的手机：先过锁屏（随机四位数字，他设的），
 * 进去以后是反过来的一屏聊天——他在右、我在左，历史记录一条不少；
 * 他只能从字卡里挑一句发出来，偶尔前面会挂一个「!」（没发送成功，只留十分钟）。
 * 主屏上还有「宝贝」。
 */
(function () {
    'use strict';

    const STORE_NAME = 'hisPhone';
    const FAIL_CHANCE = 0.14;        // 发出去但没送到
    const FAIL_KEEP = 60;            // 没发出去的那条一直留着，只有点 ! 才清；只封顶条数
    const ASK_COOLDOWN = 20 * 1000;  // 问一次「要查手机」的冷却
    const RESET_COOLDOWN = 25 * 1000; // 求他换密码的冷却
    const RESET_AGREE = 0.55;        // 他愿意把密码换成你推荐的那串
    const MAX_MSGS = 400;            // 聊天里最多铺这么多条
    const CARDS_PER_PAGE = 15;       // 字卡一页 3 列 × 5 行，跟聊天里的「翻转」一样
    const FISH_TICK = 45 * 1000;     // 每隔这么久看一眼他是不是又在走神
    const FISH_MAX = 60;             // 摸鱼记录最多留这么多条

    let S = null;                    // { pin, peeked, seenAt, askedAt, resetAt, failed: [], notes: [] }
    let screen = null;
    let view = 'lock';
    let unlocked = false;
    let buf = '';                    // 正在按的密码
    let clockTimer = null;
    let refreshTimer = null;
    let fishTimer = null;
    let cardPage = 0;                // 字卡翻到第几页
    let resetMode = false;           // 正在推荐一个新密码
    let curNote = '';                // 正在看的备忘录
    let pendingFocus = '';           // 从主聊天点进来时要定位的那条失败字卡
    let failCursor = 0;              // 「没发出去」跳转条翻到第几条

    /* ---------- 存取 ---------- */
    /* 会话没就绪时不给键：宁可这次不写，也不能写到兜底键上去，
       否则刷新回来读到的是真存档，改过的东西（比如锁屏密码）就像没改过 */
    function storeKey() {
        try {
            const k = hpKey(STORE_NAME);
            return k || null;
        } catch (e) { return null; }
    }

    function newPin() {
        return String(Math.floor(1000 + Math.random() * 9000));
    }

    function seedNotes() {
        const now = Date.now();
        return [
            { id: 'n1', t: '她不吃香菜', b: '点外卖记得备注，别每次都忘。奶茶三分糖，去冰。', at: now - 4 * 86400000 },
            { id: 'n2', t: '别再说那句话', b: '上次那句「随便你」，她沉默了很久。以后不准说。', at: now - 2 * 86400000 - 3600000 },
            { id: 'n3', t: '下个月', b: '她看了三次的那个杯子，发工资就买。', at: now - 5 * 3600000 }
        ];
    }

    function load() {
        let raw = {};
        try {
            const k = storeKey();
            raw = (k && JSON.parse(localStorage.getItem(k) || '{}')) || {};
        } catch (e) { raw = {}; }
        S = {
            pin: /^\d{4}$/.test(String(raw.pin || '')) ? String(raw.pin) : newPin(),
            peeked: !!raw.peeked,
            seenAt: Number(raw.seenAt || 0),
            askedAt: Number(raw.askedAt || 0),
            resetAt: Number(raw.resetAt || 0),
            failed: Array.isArray(raw.failed) ? raw.failed.filter(f => f && f.text).map(f => ({
                id: String(f.id || ''),
                text: String(f.text || '').slice(0, 300),
                ts: Number(f.ts || 0),
                name: String(f.name || ''),
                sid: String(f.sid || '')
            })) : [],
            notes: Array.isArray(raw.notes) ? raw.notes.filter(n => n && (n.t || n.b)).map(n => ({
                id: String(n.id || ('n' + Math.random().toString(36).slice(2, 8))),
                t: String(n.t || '').slice(0, 40),
                b: String(n.b || '').slice(0, 600),
                at: Number(n.at || Date.now())
            })) : seedNotes(),
            fish: Array.isArray(raw.fish) ? raw.fish.filter(f => f && f.text).map(f => ({
                id: String(f.id || ('f' + Math.random().toString(36).slice(2, 8))),
                text: String(f.text || '').slice(0, 120),
                ts: Number(f.ts || Date.now())
            })).slice(0, FISH_MAX) : [],
            fishOn: raw.fishOn === false ? false : true,
            dropped: Array.isArray(raw.dropped) ? raw.dropped.map(String).slice(-200) : []
        };
        save();
        return S;
    }

    function save() {
        try {
            const k = storeKey();
            if (!k) return;   /* 会话没就绪，这次不写，别落到兜底键上 */
            localStorage.setItem(k, JSON.stringify(S));
        } catch (e) { }
    }

    /* 改锁屏密码：写进去以后立刻回读校验一次，避免被别的写入盖回旧值 */
    function setPin(pin) {
        const val = String(pin || '');
        if (!/^\d{4}$/.test(val)) return false;
        if (!S) load();
        const k = storeKey();
        if (!k) return false;
        S.pin = val;
        save();
        try {
            const raw = JSON.parse(localStorage.getItem(k) || '{}') || {};
            if (String(raw.pin) !== val) {
                raw.pin = val;
                localStorage.setItem(k, JSON.stringify(raw));
            }
            const back = JSON.parse(localStorage.getItem(k) || '{}') || {};
            return String(back.pin) === val;
        } catch (e) { return false; }
    }

    /* ---------- 小工具 ---------- */
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[c]);
    }

    function pad(n) { return String(n).padStart(2, '0'); }

    function partnerName() { return hpName(); }

    function myName() {
        try { return (typeof settings !== 'undefined' && settings.myName) || '我'; }
        catch (e) { return '我'; }
    }

    function partnerAvatar() {
        return hpAvatar();
    }

    function myAvatar() {
        try { return (typeof settings !== 'undefined' && settings.myAvatar) || ''; } catch (e) { return ''; }
    }

    function avatarHTML(src, name, cls) {
        if (src) return `<span class="hp-ava ${cls}"><img src="${esc(src)}" alt=""></span>`;
        return `<span class="hp-ava ${cls}"><b>${esc(String(name || '·').slice(0, 1))}</b></span>`;
    }

    function notify(text) {
        if (typeof window.showNotification === 'function') window.showNotification(text, 'info', 2000);
    }

    /* 概率：对外那张表里有就用表里的，没有就用这里的默认值 */
    function p(key, def) {
        try { return (typeof window.prob === 'function') ? window.prob(key, def) : def; }
        catch (e) { return def; }
    }

    function moodLib() {
        try { return (window.ExtraLib && window.ExtraLib.moods()) || []; } catch (e) { return []; }
    }

    function moodOn() {
        try { return window.ExtraLib ? window.ExtraLib.moodOn() : true; } catch (e) { return true; }
    }

    function hashOf(s) {
        let h = 2166136261;
        const t = String(s);
        for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = (h * 16777619) >>> 0; }
        return h >>> 0;
    }

    /* 一句字卡挂哪个情绪：发的时候定过就用定的，老消息按 id 掷一次骰子（每次渲染结果一致） */
    function moodFor(m) {
        if (!moodOn()) return '';
        const lib = moodLib();
        if (!lib.length) return '';
        if (typeof m.mood === 'string' && m.mood) return m.mood;
        const key = 'mood:' + String(m.id || (m.timestamp ? new Date(m.timestamp).getTime() : ''));
        const h = hashOf(key);
        if ((h % 1000) / 1000 >= p('hpMood', 0.45)) return '';
        return lib[h % lib.length];
    }

    function rollMood() {
        if (!moodOn()) return '';
        const lib = moodLib();
        if (!lib.length) return '';
        if (Math.random() >= p('hpMood', 0.45)) return '';
        return lib[Math.floor(Math.random() * lib.length)];
    }

    function fishLib() {
        try { return (window.ExtraLib && window.ExtraLib.fish()) || []; } catch (e) { return []; }
    }

    /* 他那边的时间：跟主页「时差」读同一个偏移，不各走各的 */
    function hisDate(ts) {
        try {
            if (window.PartnerClock && typeof window.PartnerClock.date === 'function') {
                return window.PartnerClock.date(ts);
            }
        } catch (e) { }
        return new Date(ts == null ? Date.now() : ts);
    }

    function timeText(ts) {
        const d = hisDate(ts);
        return pad(d.getHours()) + ':' + pad(d.getMinutes());
    }

    function dateText() {
        const d = hisDate(Date.now());
        const wd = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
        return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + wd;
    }

    /* ---------- 聊天条目 ---------- */
    function summaryOf(m) {
        if (m.recalled) return '撤回了一条消息';
        const sp = m.special || null;
        if (sp && sp.kind === 'grouprp') {
            return '[群红包] ¥' + Number(sp.total || 0).toFixed(2) + ' · ' + (sp.from || '');
        }
        if (sp && (sp.kind === 'transfer' || sp.kind === 'redpacket')) {
            const amt = Number(sp.amount || 0).toFixed(2);
            return '[' + (sp.kind === 'redpacket' ? '红包' : '转账') + '] ¥' + amt + (sp.memo ? ' · ' + sp.memo : '');
        }
        if (sp && sp.kind === 'gift' && sp.gift) {
            return '[礼物] ' + (sp.gift.name || '') + (sp.gift.price ? ' · ¥' + Number(sp.gift.price).toFixed(2) : '');
        }
        if (sp && sp.card) {
            const c = sp.card;
            return '[卡片] ' + (c.title || '') + (c.text ? '：' + c.text : '');
        }
        const t = String(m.text || '').trim();
        if (t) return t.slice(0, 300);
        if (m.image) return '';
        if (m.type === 'call-event') return '[通话]';
        if (sp && sp.survey) return '[问卷]';
        return '[消息]';
    }

    function chatEntries() {
        const out = [];
        const list = msgList();
        list.forEach((m) => {
            if (!m) return;
            if (m.type === 'system' || m.sender === 'system' || m.sender == null) return;
            const ts = new Date(m.timestamp).getTime() || 0;
            const isTa = m.sender !== 'user';
            /* 谁说的就记谁：群聊里 A 和 B 都在，不能一律按「他」算 */
            let spName = '';
            if (isTa) {
                if (m.groupName) spName = String(m.groupName);
                else if (typeof m.sender === 'string' && m.sender && m.sender !== 'partner') spName = m.sender;
            }
            out.push({
                side: isTa ? 'ta' : 'me',
                ts: ts,
                text: summaryOf(m),
                img: (!m.recalled && m.image) ? m.image : '',
                recalled: !!m.recalled,
                failed: false,
                name: spName,
                sid: m.groupSid || '',
                mood: (isTa && !m.recalled && !m.image) ? moodFor(m) : ''
            });
        });
        const seenFail = {};
        (S.failed || []).forEach((f) => {
            const fid = String(f.id || '');
            if (fid && seenFail[fid]) return;
            if (fid) seenFail[fid] = 1;
            out.push({ id: fid, side: 'ta', ts: f.ts, text: f.text, img: '', recalled: false, failed: true, name: f.name || '', sid: f.sid || '' });
        });
        /* 兜底：聊天里那条「没发出去」的淡提示本身就是凭据。
           万一 hisPhone 这份存档丢了 / 被覆盖，照提示里的原文补回来，不至于只有提示没内容 */
        const droppedIds = S.dropped || [];
        list.forEach((m) => {
            if (!m || m.type !== 'ghost' || !m.failId) return;
            const fid = String(m.failId);
            if (seenFail[fid]) return;
            if (droppedIds.indexOf(fid) >= 0) return;
            const txt = String(m.failText || '').slice(0, 300);
            if (!txt) return;
            seenFail[fid] = 1;
            out.push({
                id: fid,
                side: 'ta',
                ts: new Date(m.timestamp).getTime() || Date.now(),
                text: txt,
                img: '',
                recalled: false,
                failed: true,
                name: String(m.failName || ''),
                sid: String(m.failSid || '')
            });
        });
        /* 没发出去的不算聊天记录：永久保留，点左边的 ! 才清掉；只封顶条数，免得越攒越多 */
        if ((S.failed || []).length > FAIL_KEEP) {
            S.failed = S.failed.slice(-FAIL_KEEP);
            save();
        }
        const hist = out.filter(e => !e.failed).sort((a, b) => a.ts - b.ts);
        const fails = out.filter(e => e.failed).sort((a, b) => a.ts - b.ts);
        return hist.concat(fails);
    }

    function unreadCount() {
        return chatEntries().filter(e => e.side === 'ta' && e.ts > Number(S.seenAt || 0)).length;
    }

    /* ---------- 渲染 ---------- */
    function dotsHTML() {
        let h = '';
        for (let i = 0; i < 4; i++) h += `<i class="hp-dot${i < buf.length ? ' on' : ''}"></i>`;
        return h;
    }

    function renderLock() {
        if (!screen) return;
        const clock = screen.querySelector('#hp-lock-clock');
        if (clock) clock.textContent = timeText(Date.now());
        const date = screen.querySelector('#hp-lock-date');
        if (date) date.textContent = dateText();
        const dots = screen.querySelector('#hp-dots');
        if (dots) dots.innerHTML = dotsHTML();

        // 屏幕上的密码一律打码，偷看过也只是记得，不再明写
        const hint = screen.querySelector('#hp-lock-hint');
        if (hint) {
            hint.textContent = S.peeked ? '密码 · ✕✕✕✕' : '';
            hint.classList.toggle('is-on', !!S.peeked);
        }

        const acts = screen.querySelector('#hp-lock-acts');
        if (acts) acts.style.display = resetMode ? 'none' : 'flex';
        const reset = screen.querySelector('#hp-reset');
        if (reset) reset.classList.toggle('is-on', resetMode);
        if (resetMode) {
            const tip = screen.querySelector('#hp-reset-tip');
            if (tip) tip.textContent = buf.length < 4
                ? '按 4 位，推荐给他当新密码' + (buf.length ? '（' + buf.length + '/4）' : '')
                : '就这 4 位，推荐给他？';
            const go = screen.querySelector('#hp-reset-go');
            if (go) go.disabled = buf.length !== 4;
        }
    }

    function renderHome() {
        if (!screen) return;
        const clock = screen.querySelector('#hp-home-clock');
        if (clock) clock.textContent = timeText(Date.now());
        const badge = screen.querySelector('#hp-badge-chat');
        if (badge) {
            const n = unreadCount();
            badge.textContent = n > 99 ? '99+' : String(n);
            badge.style.display = n > 0 ? 'flex' : 'none';
        }
        const fb = screen.querySelector('#hp-badge-fish');
        if (fb) {
            const n = fishToday();
            fb.textContent = n > 99 ? '99+' : String(n);
            fb.style.display = n > 0 ? 'flex' : 'none';
        }
    }

    /* ---------- 「没发出去」找那条 ---------- */
    function failedRows() {
        if (!screen) return [];
        return Array.prototype.slice.call(screen.querySelectorAll('#hp-msgs .hp-row.is-failed'));
    }

    /* 主聊天里点那条淡提示，或者点聊天右上角的「没发出去」，都走这里 */
    function jumpFail(id) {
        const rows = failedRows();
        if (!rows.length) return false;
        let row = null;
        if (id) {
            row = rows.filter(r => {
                const i = r.querySelector('[data-fail]');
                return i && i.getAttribute('data-fail') === String(id);
            })[0] || null;
        }
        if (!row) {
            row = rows[Math.min(failCursor, rows.length - 1)] || rows[rows.length - 1];
            failCursor = (rows.indexOf(row) + 1) % rows.length;
        }
        rows.forEach(r => r.classList.remove('is-flash'));
        try { row.scrollIntoView({ block: 'center' }); } catch (e) { }
        row.classList.add('is-flash');
        setTimeout(() => { try { row.classList.remove('is-flash'); } catch (e) { } }, 1900);
        return true;
    }

    function renderFailJump() {
        if (!screen) return;
        const chip = screen.querySelector('#hp-fail-jump');
        if (!chip) return;
        const n = chatEntries().filter(e => e.failed).length;
        chip.classList.toggle('is-on', n > 0);
        const num = chip.querySelector('b');
        if (num) num.textContent = String(n);
    }

    /* 这一条是谁的：群聊里按发言人和 sid 认，认不出才退回「他」 */
    function entryName(e) {
        const n = (e && e.name) ? String(e.name) : '';
        if (n) return n;
        if (e && e.sid) {
            try {
                const rn = (window.CxShared && CxShared.nameOfSid) ? CxShared.nameOfSid(e.sid) : '';
                if (rn) return rn;
            } catch (er) { }
        }
        return partnerName();
    }
    function entryAvatar(e) {
        if (e && e.sid) {
            try {
                const av = (window.CxShared && CxShared.avatarOfSid) ? CxShared.avatarOfSid(e.sid) : '';
                if (av) return av;
            } catch (er) { }
        }
        if (e && e.name && e.name !== partnerName()) {
            try {
                const l = (window.GroupRoles && GroupRoles.members) ? GroupRoles.members() : [];
                const hit = (l || []).find(m => m && m.name === e.name && m.avatar);
                if (hit) return hit.avatar;
            } catch (er) { }
        }
        return partnerAvatar();
    }

    function renderChat(keepScroll) {
        if (!screen) return;
        const box = screen.querySelector('#hp-msgs');
        if (!box) return;

        const all = chatEntries();
        const hist = all.filter(e => !e.failed);
        const fails = all.filter(e => e.failed);
        /* 没发出去的那几条不随窗口滚走，但按时间落回它原本的位置 */
        const list = hist.slice(Math.max(0, hist.length - MAX_MSGS)).concat(fails)
            .sort((a, b) => (a.ts || 0) - (b.ts || 0));

        let html = '';
        let lastTs = 0;
        let prevFailed = false;
        list.forEach((e) => {
            if (!lastTs || e.ts - lastTs > 6 * 60 * 1000 || (e.failed && !prevFailed)) {
                html += `<div class="hp-time-div">${timeText(e.ts)}</div>`;
            }
            lastTs = e.ts;
            prevFailed = !!e.failed;

            const who = e.side === 'me' ? 'me' : 'ta';
            const ava = e.side === 'me'
                ? avatarHTML(myAvatar(), myName(), 'is-me')
                : avatarHTML(entryAvatar(e), entryName(e), 'is-ta');

            const body = e.img
                ? `<img class="hp-img" src="${esc(e.img)}" alt="">${e.text ? `<span>${esc(e.text)}</span>` : ''}`
                : `<span>${esc(e.text)}</span>`;

            html += `<div class="hp-row is-${who}${e.failed ? ' is-failed' : ''}">
                ${who === 'me' ? ava : ''}
                <div class="hp-bwrap">
                    ${e.failed ? `<i class="hp-fail" data-fail="${esc(e.id || '')}" title="没发出去，点一下清掉">!</i>` : ''}
                    <div class="hp-bubble${e.recalled ? ' is-recalled' : ''}${(e.img && !e.text) ? ' is-photo' : ''}">${body}${e.mood ? `<span class="hp-mood">${esc(e.mood)}</span>` : ''}${e.failed ? '<span class="hp-fail-tag">没发出去 · 点左边 ! 清掉</span>' : ''}</div>
                </div>
                ${who === 'ta' ? ava : ''}
            </div>`;
        });

        box.innerHTML = html || '<div class="hp-empty">还没聊过。<br>挑一张字卡，让他先说一句。</div>';
        failCursor = 0;
        renderFailJump();
        if (!keepScroll) {
            const toBottom = () => {
                if (!box.isConnected) return;
                box.scrollTop = box.scrollHeight;
            };
            requestAnimationFrame(toBottom);
            setTimeout(toBottom, 80);
            setTimeout(toBottom, 240);
        }
    }

    function cardPool() {
        try { return (window.CardPool && window.CardPool.all()) || []; } catch (e) { return []; }
    }

    function cardLineText(maxLen) {
        try {
            if (typeof window.pickCardLine === 'function') {
                const t = window.pickCardLine(maxLen || 30, null);
                if (t && String(t).trim()) return String(t).trim();
            }
        } catch (e) { }
        return '';
    }

    function renderCards() {
        if (!screen) return;
        const box = screen.querySelector('#hp-cards');
        if (!box) return;
        const pager = screen.querySelector('#hp-pager');

        const all = cardPool();
        if (!all.length) {
            box.innerHTML = '<div class="hp-cards-empty">字卡库还是空的。先去「字卡回复库」写几张，他才有话可说。</div>';
            if (pager) pager.style.display = 'none';
            return;
        }

        const total = Math.max(1, Math.ceil(all.length / CARDS_PER_PAGE));
        if (cardPage > total - 1) cardPage = total - 1;
        if (cardPage < 0) cardPage = 0;
        const start = cardPage * CARDS_PER_PAGE;
        const slice = all.slice(start, start + CARDS_PER_PAGE);

        box.innerHTML = slice.map((t, i) => {
            const idx = start + i;
            return `<button class="hp-card" data-line="${esc(t)}" title="${esc(t)}">${esc(t)}</button>`;
        }).join('');
        box.scrollTop = 0;

        if (pager) {
            pager.style.display = 'flex';
            const info = screen.querySelector('#hp-page-info');
            const count = screen.querySelector('#hp-card-count');
            if (info) info.textContent = (cardPage + 1) + ' / ' + total;
            if (count) count.textContent = '共 ' + all.length + ' 张';
            const prev = screen.querySelector('#hp-prev');
            const next = screen.querySelector('#hp-next');
            if (prev) prev.disabled = cardPage === 0;
            if (next) next.disabled = cardPage >= total - 1;
        }
    }

    function turnCards(d) {
        const total = Math.max(1, Math.ceil(cardPool().length / CARDS_PER_PAGE));
        const next = cardPage + d;
        if (next < 0 || next > total - 1) return;
        cardPage = next;
        renderCards();
    }

    /* ---------- 摸鱼 ---------- */
    /* 摸鱼这条流水账放共享层：一张表，每条写清是谁。
       这样几个梦角共用「他的手机」时不会串台，也能看出谁在走神 */
    const FISH_STORE = 'fishLog';
    let fishMem = [];   // 写不进 localStorage 时先放内存，保证这条记录不丢

    function fishKey() {
        try { return CxShared.key(FISH_STORE); } catch (e) { return ''; }
    }

    function meChar() {
        try {
            /* 群会话里「他」是群里的某个人，不是群名；主页换了人、从聊天点进来也跟着换 */
            return { id: hpSid(), name: hpName() };
        } catch (e) { }
        return { id: (typeof SESSION_ID !== 'undefined' ? SESSION_ID : ''), name: (settings && settings.partnerName) || '他' };
    }

    function fishAll() {
        const key = fishKey();
        if (!key && !fishMem.length) return [];
        let list = [];
        try { list = JSON.parse(localStorage.getItem(key) || '[]') || []; } catch (e) { list = []; }
        if (!Array.isArray(list)) list = [];
        /* 内存里那几条（写存储失败时留下的）也算数，按 id 去重 */
        if (fishMem.length) {
            const have = {};
            list.forEach(f => { if (f && f.id) have[String(f.id)] = 1; });
            fishMem.forEach(f => { if (f && !have[String(f.id)]) list.push(f); });
        }
        return list.filter(f => f && f.ts && String(f.text || '') !== '');
    }

    function fishWrite(list) {
        const key = fishKey();
        list.sort((a, b) => b.ts - a.ts);
        const cut = list.slice(0, FISH_MAX);
        if (!key) { fishMem = cut; return false; }
        try {
            localStorage.setItem(key, JSON.stringify(cut));
            fishMem = [];
            return true;
        } catch (e) {
            /* 存储满 / 被禁用：留在内存里，至少这次能看到这条记录 */
            fishMem = cut;
            return false;
        }
    }

    /* 老数据是按会话存的，第一次进他的手机时搬进共享表，顺便补上是谁 */
    function fishMigrateLegacy() {
        if (!S || !S.fish || !S.fish.length) return;
        const me = meChar();
        const list = fishAll();
        const have = {};
        list.forEach(f => { have[String(f.id)] = 1; });
        S.fish.forEach(f => {
            if (!f || !f.ts) return;
            const id = String(f.id || ('f' + f.ts.toString(36)));
            if (have[id]) return;
            have[id] = 1;
            list.push({ id: id, text: String(f.text || '').slice(0, 120), ts: f.ts, sid: f.sid || me.id, who: f.who || me.name });
        });
        fishWrite(list);
        S.fish = [];
        save();
    }

    function sameDay(a, b) {
        const da = hisDate(a), db = hisDate(b);
        return da.getFullYear() === db.getFullYear() && da.getMonth() === db.getMonth() && da.getDate() === db.getDate();
    }

    /* 一张表存所有人，但翻的时候只看主页上这一位的 */
    function fishMine() {
        const all = fishAll();
        const me = meChar();
        if (!me.id) return all;
        return all.filter(f => !f.sid || f.sid === me.id);
    }

    function fishToday() {
        const now = Date.now();
        return fishMine().filter(f => sameDay(f.ts, now)).length;
    }

    function fishDayLabel(ts) {
        if (sameDay(ts, Date.now())) return '今天';
        if (sameDay(ts, Date.now() - 86400000)) return '昨天';
        const d = hisDate(ts);
        return (d.getMonth() + 1) + '月' + d.getDate() + '日';
    }

    function addFish(line, char) {
        const c = char || meChar();
        const lib = fishLib();
        const text = line || (lib.length ? lib[Math.floor(Math.random() * lib.length)] : '走神了一会儿');
        const list = fishAll();
        const rec = {
            id: 'f' + Date.now().toString(36) + Math.floor(Math.random() * 900 + 100),
            text: String(text).slice(0, 120) || '走神了一会儿',
            ts: Date.now(),
            sid: c.id || '',
            who: c.name || '他'
        };
        list.unshift(rec);
        fishWrite(list);
        /* 不管是从哪进来的，只要摸鱼那一屏正开着就立刻刷新 */
        try {
            const el = screen && screen.querySelector('#hp-fish');
            if (el && el.classList.contains('is-on')) renderFish();
        } catch (e) { }
        if (view === 'fish') renderFish();
        try { renderHome(); } catch (e) { }
        return rec;
    }

    function maybeFish() {
        if (!S || S.fishOn === false) return;
        if (Math.random() >= p('hpFish', 0.25)) return;
        addFish('');
    }

    /* 后台也照常走神：不看他的手机、页面在后台时，按概率自己摸一次，
       摸完推一句是谁在摸 */
    function bgFishTick() {
        try {
            if (document.hidden) return;
            if (!storeKey()) return;
            if (!S) load();
            if (!S || S.fishOn === false) return;
            if (Math.random() >= p('hpFish', 0.25)) return;
            const me = meChar();
            const rec = addFish('', me);
            if (rec) notify('「' + rec.who + '」在摸鱼');
        } catch (e) { }
    }

    function renderFish() {
        if (!screen) return;
        const list = screen.querySelector('#hp-fish-list');
        if (!list) return;
        const all = fishMine();
        const cnt = screen.querySelector('#hp-fish-count');
        if (cnt) cnt.textContent = all.length ? ('今天 ' + fishToday() + ' 次 · 一共 ' + all.length + ' 次') : '他今天走神几次';
        const sw = screen.querySelector('#hp-fish-auto');
        if (sw) {
            const on = S.fishOn !== false;
            sw.classList.toggle('is-on', on);
            sw.innerHTML = `<i class="fas fa-circle-dot"></i> 自动摸鱼 ${on ? '开' : '关'}`;
        }
        if (!all.length) {
            list.innerHTML = '<div class="hp-empty">今天还没人摸鱼。<br>你可以让他摸一会儿。</div>';
            return;
        }
        list.innerHTML = all.map(f => `<div class="hp-fish-row">
            <span class="hp-fish-time">${timeText(f.ts)}</span>
            <b class="hp-fish-who">${esc(f.who || '他')}</b>
            <span class="hp-fish-text">${esc(f.text)}</span>
            <em class="hp-fish-day">${fishDayLabel(f.ts)}</em>
        </div>`).join('');
        list.scrollTop = 0;
    }

    /* ---------- 概率 ---------- */
    /* 概率按 %，可调时长按秒 */
    function pctText(v) { return Math.round(Number(v) * 100) + '%'; }
    function probText(p, v) {
        return (p && p.p === 2) ? Math.round(Number(v)) + 's' : pctText(v);
    }

    function renderProb() {
        if (!screen) return;
        const body = screen.querySelector('#hp-prob-body');
        if (!body) return;
        const all = (window.ExtraLib && window.ExtraLib.PROBS) || [];
        if (!all.length) { body.innerHTML = '<div class="hp-empty">概率表还没加载好。</div>'; return; }
        /* 面板摊开全部概率：以前只放出一部分，拍一拍、追加回复这些能调但看不见，
           现在除了被合并掉的细项（hide）以外，一律列出来自己调 */
        const list = all.filter(p => !p.hide);
        const bar = screen.querySelector('#hp-prob-bar');
        const ttl = screen.querySelector('#hp-prob .hp-chat-title span');
        if (ttl) ttl.textContent = '共 ' + list.length + ' 项';
        let html = '';
        let group = '';
        let gi = -1;
        const chips = [];
        list.forEach((p) => {
            if (p.g !== group) {
                if (group) html += '</div>';
                group = p.g;
                gi++;
                chips.push(group);
                html += `<div class="hp-prob-group" data-pg="${gi}"><div class="hp-prob-gname">${esc(p.g)}</div>`;
            }
            const v = (window.ExtraLib ? window.ExtraLib.prob(p.k, p.d) : p.d);
            const custom = (() => {
                try { return !!(settings.prob && settings.prob[p.k] != null); } catch (e) { return false; }
            })();
            html += `<div class="hp-prob-row">
                <span class="hp-prob-main">
                    <b class="hp-prob-name">${esc(p.n)}</b>
                    ${p.t ? `<em class="hp-prob-desc">${esc(p.t)}</em>` : ''}
                </span>
                <span class="hp-prob-ctl">
                    <button data-prob="${esc(p.k)}" data-step="-1" title="${p.p === 2 ? '少一秒' : '少一点'}">−</button>
                    <b class="hp-prob-val${custom ? ' is-custom' : ''}">${probText(p, v)}</b>
                    <button data-prob="${esc(p.k)}" data-step="1" title="${p.p === 2 ? '多一秒' : '多一点'}">+</button>
                </span>
            </div>`;
        });
        if (group) html += '</div>';
        body.innerHTML = html;
        body.scrollTop = 0;
        if (bar) {
            bar.innerHTML = '<div class="hp-prob-chips">' + chips.map((g, i) =>
                `<button class="hp-prob-chip" data-pgto="${i}">${esc(g)}</button>`
            ).join('') + '</div>';
        }
    }

    function stepProb(key, dir) {
        if (!window.ExtraLib) return;
        const item = (window.ExtraLib.PROBS || []).find(p => p.k === key);
        if (!item) return;
        const cur = window.ExtraLib.prob(key, item.d);
        const isSec = item.p === 2;
        let next;
        if (isSec) {
            next = Math.round(Number(cur) + (Number(dir) || 0));
            next = Math.max(1, Math.min(600, next));
        } else {
            next = Math.round((cur + (Number(dir) || 0) * 0.05) * 100) / 100;
            next = Math.max(0, Math.min(1, next));
        }
        if (next === cur) return;
        window.ExtraLib.setProb(key, next);
        /* 只改这一格，别整页重画（不然滚动位置会跳回顶上） */
        const btn = screen && screen.querySelector('[data-prob="' + key + '"][data-step="1"]');
        const row = btn ? btn.closest('.hp-prob-row') : null;
        const val = row ? row.querySelector('.hp-prob-val') : null;
        if (val) {
            val.textContent = probText(item, next);
            val.classList.add('is-custom');
        }
    }

    /* ---------- 备忘录 ---------- */
    function noteDate(ts) {
        const d = hisDate(ts);
        return (d.getMonth() + 1) + '月' + d.getDate() + '日';
    }

    function renderNotes() {
        if (!screen) return;
        const list = screen.querySelector('#hp-note-list');
        if (!list) return;
        const notes = S.notes.slice().sort((a, b) => b.at - a.at);
        if (!notes.length) {
            list.innerHTML = '<div class="hp-empty">还没有备忘录。<br>右上角 + 记一条。</div>';
            return;
        }
        list.innerHTML = notes.map(n => {
            const title = n.t || (n.b || '').slice(0, 12) || '无标题';
            const snip = (n.b || '').replace(/\s+/g, ' ').slice(0, 40);
            return `<button class="hp-note-row" data-note="${esc(n.id)}">
                <span class="hp-note-row-top"><b>${esc(title)}</b><em>${noteDate(n.at)}</em></span>
                <span class="hp-note-row-snip">${esc(snip || '（空）')}</span>
            </button>`;
        }).join('');
        list.scrollTop = 0;
    }

    function openNote(id) {
        curNote = id;
        showView('note');
    }

    function renderNote() {
        if (!screen) return;
        const n = S.notes.find(x => x.id === curNote);
        if (!n) { showView('notes'); return; }
        const t = screen.querySelector('#hp-note-v-title');
        const time = screen.querySelector('#hp-note-v-time');
        const body = screen.querySelector('#hp-note-v-body');
        if (t) t.textContent = n.t || '无标题';
        if (time) time.textContent = '记于 ' + noteDate(n.at);
        if (body) body.textContent = n.b || '（空）';
    }

    function openNoteEditor() {
        const ed = screen.querySelector('#hp-note-editor');
        if (!ed) return;
        ed.classList.add('is-open');
        const ti = screen.querySelector('#hp-note-title');
        const bo = screen.querySelector('#hp-note-body');
        if (ti) { ti.value = ''; }
        if (bo) { bo.value = ''; }
        setTimeout(() => { if (ti) ti.focus(); }, 60);
    }

    function closeNoteEditor() {
        const ed = screen.querySelector('#hp-note-editor');
        if (ed) ed.classList.remove('is-open');
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    }

    function saveNote() {
        const ti = screen.querySelector('#hp-note-title');
        const bo = screen.querySelector('#hp-note-body');
        const t = (ti ? ti.value : '').trim();
        const b = (bo ? bo.value : '').trim();
        if (!t && !b) { notify('空的，没记下来'); return; }
        S.notes.push({ id: 'n' + Date.now().toString(36), t: t.slice(0, 40), b: b.slice(0, 600), at: Date.now() });
        save();
        closeNoteEditor();
        renderNotes();
        notify('记下来了');
    }

    function deleteNote() {
        const n = S.notes.find(x => x.id === curNote);
        if (!n) return;
        S.notes = S.notes.filter(x => x.id !== curNote);
        save();
        curNote = '';
        showView('notes');
        notify('撕掉了');
    }

    /* ---------- 相册 ---------- */
    let albumManual = [];            // 我自己塞进他相册的照片（IndexedDB）
    let albumPick = {};              // 聊天照片他收没收：'m<msgId>' → 1 / 0（只掷一次，结果固定）
    let albumLoaded = false;
    let curPhoto = '';
    let albumSel = null;             // 非 null 就是在多选：Set 里是选中的照片 id

    const ALBUM_PICK_CHANCE = 0.55;  // 你在聊天里发的照片，他大概收一半

    function lfStore() {
        try { return typeof localforage !== 'undefined' ? localforage : null; } catch (e) { return null; }
    }

    function albumKey() {
        try { return hpKey('hisAlbum'); } catch (e) { return 'hisAlbum'; }
    }

    function loadAlbum() {
        const store = lfStore();
        if (!store) { albumLoaded = true; return Promise.resolve(); }
        return store.getItem(albumKey()).then((v) => {
            if (Array.isArray(v)) {
                /* 旧数据：整份都是手工加的 */
                albumManual = v.filter(p => p && p.src);
                albumPick = {};
            } else if (v && typeof v === 'object') {
                albumManual = Array.isArray(v.manual) ? v.manual.filter(p => p && p.src) : [];
                albumPick = (v.pick && typeof v.pick === 'object') ? v.pick : {};
            } else {
                albumManual = [];
                albumPick = {};
            }
            albumLoaded = true;
        }).catch(() => { albumLoaded = true; });
    }

    function saveAlbum() {
        const store = lfStore();
        if (!store) return;
        try { store.setItem(albumKey(), { manual: albumManual, pick: albumPick }); } catch (e) { }
    }

    /* 表情包不是照片：他相册只收真正的图 */
    function isStickerMsg(m) {
        if (!m || !m.image) return false;
        if (m.sticker || m.isSticker || m.stickerOnly) return true;
        var src = m.image;
        try {
            if (typeof stickerLibrary !== 'undefined' && Array.isArray(stickerLibrary) && stickerLibrary.indexOf(src) >= 0) return true;
        } catch (e) { }
        try {
            if (typeof myStickerLibrary !== 'undefined' && Array.isArray(myStickerLibrary) && myStickerLibrary.indexOf(src) >= 0) return true;
        } catch (e) { }
        return false;
    }

    /* 每张聊天照片只掷一次骰子：他可能收，也可能随手划过去（表情包不参与） */
    function syncAlbumPicks() {
        if (!albumLoaded) return;
        const list = msgList();
        let changed = false;
        list.forEach((m) => {
            if (!m || m.recalled || !m.image) return;
            if (m.sender !== 'user') return;
            if (isStickerMsg(m)) return;
            const id = 'm' + String(m.id);
            if (albumPick[id] === undefined) {
                albumPick[id] = Math.random() < p('hpAlbum', ALBUM_PICK_CHANCE) ? 1 : 0;
                changed = true;
            }
        });
        if (changed) saveAlbum();
    }

    /* 他相册里的照片 = 他从聊天里收下的 + 我自己加进去的（表情包一律不算照片）
       同一张图只留一张，不管是从聊天收的还是我自己塞的 */
    function albumPhotos() {
        syncAlbumPicks();
        const out = [];
        const seenSrc = {};
        const pushUnique = (p) => {
            const key = String(p.src || '');
            if (!key || seenSrc[key]) return;
            seenSrc[key] = 1;
            out.push(p);
        };
        const list = msgList();
        list.forEach((m) => {
            if (!m || m.recalled || !m.image) return;
            if (m.sender !== 'user') return;
            if (isStickerMsg(m)) return;
            const id = 'm' + String(m.id);
            if (albumPick[id] !== 1) return;
            pushUnique({
                id: id,
                src: m.image,
                ts: new Date(m.timestamp).getTime() || 0,
                auto: true
            });
        });
        albumManual.forEach((p) => {
            pushUnique({ id: String(p.id), src: p.src, ts: Number(p.ts || 0), auto: false });
        });
        out.sort((a, b) => b.ts - a.ts);
        return out;
    }

    function photoDate(ts) {
        const d = hisDate(ts);
        return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    }

    function gridHTML(photos, attr, sel) {
        if (!photos.length) return '<div class="hp-empty">相册还是空的。<br>你发的照片，他会挑着收几张。</div>';
        return photos.map(p => {
            const picked = !!(sel && sel.has(p.id));
            return `<button class="hp-album-cell${picked ? ' is-picked' : ''}" data-${attr}="${esc(p.id)}"><img src="${esc(p.src)}" alt="" loading="lazy">${sel ? '<i class="hp-album-check"></i>' : ''}</button>`;
        }).join('');
    }

    /* 读不出来的照片留个灰格子，不要让整格空着 */
    function bindImgErrors(box) {
        if (!box) return;
        box.querySelectorAll('img').forEach((img) => {
            const cell = img.closest('.hp-album-cell');
            const mark = () => { if (cell) cell.classList.add('is-broken'); };
            const unmark = () => { if (cell) cell.classList.remove('is-broken'); };
            img.addEventListener('error', mark);
            img.addEventListener('load', unmark);
            /* 已经加载失败的图不会再触发 error */
            if (img.complete && img.naturalWidth === 0) mark();
            /* 坏掉的数据一直卡在加载中，也要给个交代 */
            setTimeout(() => { if (!img.naturalWidth) mark(); }, 4000);
        });
    }

    function renderAlbum() {
        if (!screen) return;
        const box = screen.querySelector('#hp-album-grid');
        if (!box) return;
        const photos = albumPhotos();
        const cnt = screen.querySelector('#hp-album-count');
        if (cnt) {
            cnt.textContent = albumSel
                ? (albumSel.size ? '已选 ' + albumSel.size + ' 张' : '点照片选')
                : (photos.length ? photos.length + ' 张 · 他收着的' : '他收着的照片');
        }
        const sec = screen.querySelector('#hp-album');
        if (sec) sec.classList.toggle('is-selecting', !!albumSel);
        const btn = screen.querySelector('#hp-album-select');
        if (btn) btn.classList.toggle('is-on', !!albumSel);
        const ops = screen.querySelector('#hp-album-ops');
        if (ops) ops.classList.toggle('is-on', !!albumSel);
        box.innerHTML = gridHTML(photos, 'photo', albumSel);
        bindImgErrors(box);
    }

    /* ---------- 相册：删除 / 批量删除 ---------- */
    function removePhotoById(id) {
        const key = String(id);
        if (key.charAt(0) === 'm') {
            /* 从聊天里收下的照片：写个 0，他以后也不再收这张 */
            albumPick[key] = 0;
        } else {
            albumManual = albumManual.filter(p => String(p.id) !== key);
        }
    }

    function toggleAlbumSelect(force) {
        if (force === false) albumSel = null;
        else albumSel = albumSel ? null : new Set();
        closeAlbumConfirm();
        renderAlbum();
    }

    function albumPickCell(id) {
        if (!albumSel) return;
        if (albumSel.has(id)) albumSel.delete(id);
        else albumSel.add(id);
        renderAlbum();
    }

    function albumSelectAll() {
        if (!albumSel) return;
        const all = albumPhotos().map(p => p.id);
        albumSel = (albumSel.size === all.length && all.length) ? new Set() : new Set(all);
        renderAlbum();
    }

    function askAlbumDelete() {
        if (!albumSel || !albumSel.size) return;
        const tip = screen.querySelector('#hp-album-tip');
        if (tip) tip.textContent = '删掉这 ' + albumSel.size + ' 张？';
        const box = screen.querySelector('#hp-album-confirm');
        if (box) box.classList.add('is-on');
    }

    function closeAlbumConfirm() {
        const box = screen && screen.querySelector('#hp-album-confirm');
        if (box) box.classList.remove('is-on');
    }

    function doAlbumDelete() {
        if (!albumSel || !albumSel.size) { closeAlbumConfirm(); return; }
        const ids = Array.from(albumSel);
        ids.forEach(removePhotoById);
        saveAlbum();
        albumSel = null;
        closeAlbumConfirm();
        renderAlbum();
        notify('删掉了 ' + ids.length + ' 张');
    }

    function renderPickPhoto() {
        if (!screen) return;
        const box = screen.querySelector('#hp-pick-grid');
        if (!box) return;
        const photos = albumPhotos();
        box.innerHTML = photos.length
            ? gridHTML(photos, 'sendphoto')
            : '<div class="hp-empty">他相册里还没有照片。</div>';
        bindImgErrors(box);
    }

    function openPhoto(id) {
        const p = albumPhotos().find(x => x.id === id);
        if (!p) return;
        curPhoto = id;
        const img = screen.querySelector('#hp-photo-img');
        const date = screen.querySelector('#hp-photo-date');
        if (img) img.src = p.src;
        if (date) date.textContent = photoDate(p.ts);
        const del = screen.querySelector('#hp-photo-del');
        if (del) del.style.visibility = 'visible';
        const view = screen.querySelector('#hp-photo');
        if (view) view.classList.add('is-on');
    }

    function closePhoto() {
        const view = screen.querySelector('#hp-photo');
        if (view) view.classList.remove('is-on');
        curPhoto = '';
    }

    function deletePhoto() {
        if (!curPhoto) { closePhoto(); return; }
        removePhotoById(curPhoto);
        saveAlbum();
        closePhoto();
        renderAlbum();
        notify('删掉了');
    }

    function readFile(file) {
        return new Promise((resolve, reject) => {
            const r = new FileReader();
            r.onload = e => resolve(e.target.result);
            r.onerror = reject;
            r.readAsDataURL(file);
        });
    }

    /* 照片压到最长边 520，塞得进 IndexedDB 也不糊 */
    function shrinkPhoto(file) {
        return readFile(file).then(src => new Promise((resolve) => {
            const img = new Image();
            img.onload = () => {
                const build = (maxSide, quality) => {
                    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
                    const w = Math.max(1, Math.round(img.width * scale));
                    const h = Math.max(1, Math.round(img.height * scale));
                    const cv = document.createElement('canvas');
                    cv.width = w; cv.height = h;
                    const ctx = cv.getContext('2d');
                    ctx.drawImage(img, 0, 0, w, h);
                    try { return cv.toDataURL('image/jpeg', quality); } catch (e) { return src; }
                };
                let out = build(520, 0.82);
                if (out.length > 420000) out = build(430, 0.72);
                if (out.length > 420000) out = build(360, 0.66);
                resolve(out);
            };
            img.onerror = () => resolve(src);
            img.src = src;
        }));
    }

    function addPhotoFile(file) {
        if (!file) return;
        shrinkPhoto(file).then((src) => {
            /* 同一张图只进一次相册 */
            if (albumPhotos().some(p => String(p.src) === String(src))) {
                notify('这张已经在他相册里了');
                return;
            }
            albumManual.unshift({ id: 'p' + Date.now().toString(36), src: src, ts: Date.now() });
            saveAlbum();
            renderAlbum();
            notify('放进他相册了');
        }).catch(() => notify('这张没读出来'));
    }

    /* 他用相册里的照片发给我 */
    function sendPhoto(src) {
        if (!src) return;
        try {
            addMessage({
                id: Date.now() + Math.random(),
                sender: partnerName(),
                text: '',
                image: src,
                timestamp: new Date(),
                status: 'received',
                type: 'normal',
                favorited: false,
                note: null
            });
        } catch (e) {
            notify('照片没发出去');
            return;
        }
        closePickPhoto();
        renderChat();
        notify('他发了一张照片');
    }

    function openPickPhoto() {
        renderPickPhoto();
        const panel = screen.querySelector('#hp-photo-pick');
        if (panel) panel.classList.add('is-on');
    }

    function closePickPhoto() {
        const panel = screen.querySelector('#hp-photo-pick');
        if (panel) panel.classList.remove('is-on');
    }

    function showView(v) {
        view = v;
        if (!screen) return;
        ['lock', 'home', 'chat', 'notes', 'note', 'album', 'fish', 'prob'].forEach((name) => {
            const el = screen.querySelector('#hp-' + name);
            if (el) el.classList.toggle('is-on', name === v);
        });
        screen.classList.toggle('hp-deep', v !== 'lock' && v !== 'home');
        if (v !== 'chat') closePickPhoto();
        if (v === 'lock') renderLock();
        if (v === 'home') renderHome();
        if (v === 'chat') {
            S.seenAt = Date.now();
            save();
            cardPage = 0;
            renderChat();
            renderCards();
        }
        if (v === 'notes') renderNotes();
        if (v === 'note') renderNote();
        if (v === 'album') { renderAlbum(); if (!albumLoaded) loadAlbum().then(renderAlbum); }
        if (v === 'fish') renderFish();
        if (v === 'prob') renderProb();
    }

    /* ---------- 开锁 ---------- */
    function press(d) {
        if (buf.length >= 4) return;
        buf += d;
        renderLock();

        // 正在推荐新密码：4 位按满就先别比对，等你说「推荐给他」
        if (resetMode) {
            if (buf.length === 4) {
                const msg = screen.querySelector('#hp-lock-msg');
                if (msg) { msg.textContent = '就这 4 位？'; msg.className = 'hp-lock-msg is-ok'; }
            }
            return;
        }

        if (buf.length === 4) {
            const ok = buf === S.pin;
            const msg = screen.querySelector('#hp-lock-msg');
            if (ok) {
                unlocked = true;
                buf = '';
                const focusId = pendingFocus;
                pendingFocus = '';
                if (msg) { msg.textContent = '开了'; msg.className = 'hp-lock-msg is-ok'; }
                setTimeout(() => {
                    if (msg) { msg.textContent = ''; msg.className = 'hp-lock-msg'; }
                    /* 从主聊天点进来的：开锁后直接去聊天里那条 */
                    if (focusId) {
                        showView('chat');
                        setTimeout(() => jumpFail(focusId), 200);
                    } else {
                        showView('home');
                    }
                }, 340);
            } else {
                if (msg) { msg.textContent = '密码不对'; msg.className = 'hp-lock-msg is-bad'; }
                const keypad = screen.querySelector('#hp-lock');
                if (keypad) {
                    keypad.classList.add('is-shake');
                    setTimeout(() => keypad.classList.remove('is-shake'), 420);
                }
                setTimeout(() => {
                    buf = '';
                    renderLock();
                    if (msg) { msg.textContent = ''; msg.className = 'hp-lock-msg'; }
                }, 600);
            }
        }
    }

    function peek() {
        S.peeked = true;
        save();
        renderLock();
        notify('密码是 ' + S.pin);
    }

    /* ---------- 忘记密码：推荐一个给他 ---------- */
    function startReset() {
        resetMode = true;
        buf = '';
        const msg = screen.querySelector('#hp-lock-msg');
        if (msg) { msg.textContent = ''; msg.className = 'hp-lock-msg'; }
        const bubble = screen.querySelector('#hp-ask-reply');
        if (bubble) bubble.classList.remove('is-on');
        renderLock();
    }

    function cancelReset() {
        resetMode = false;
        buf = '';
        const msg = screen.querySelector('#hp-lock-msg');
        if (msg) { msg.textContent = ''; msg.className = 'hp-lock-msg'; }
        renderLock();
    }

    function submitReset() {
        if (!resetMode || buf.length !== 4) return;
        const now = Date.now();
        if (now - Number(S.resetAt || 0) < RESET_COOLDOWN) {
            notify('他刚说完，等一会儿再提');
            return;
        }
        S.resetAt = now;
        save();
        const want = buf;
        resetMode = false;
        buf = '';
        const msg = screen.querySelector('#hp-lock-msg');
        if (msg) { msg.textContent = ''; msg.className = 'hp-lock-msg'; }
        renderLock();

        const yes = Math.random() < p('hpResetPass', RESET_AGREE);
        const line = cardLineText(30);
        const box = screen.querySelector('#hp-ask-reply');
        if (box && line) {
            box.innerHTML = `${avatarHTML(partnerAvatar(), partnerName(), 'is-ta')}<span>${esc(line)}</span>`;
            box.classList.add('is-on');
        }
        if (yes) {
            const ok = setPin(want);
            if (ok) {
                try {
                    addMessage({
                        id: Date.now() + Math.random(),
                        sender: null,
                        type: 'system',
                        text: '锁屏密码改成 ' + want + ' 了',
                        timestamp: new Date(),
                        status: 'received',
                        favorited: false,
                        note: null
                    });
                } catch (e) { }
            } else {
                notify('这次没存上，等会儿再提一次');
            }
            setTimeout(() => {
                if (!screen) return;
                const b = screen.querySelector('#hp-ask-reply');
                if (b) b.classList.remove('is-on');
                if (!ok) return;
                unlocked = true;
                showView('home');
            }, 1100);
        } else {
            setTimeout(() => {
                const b = screen.querySelector('#hp-ask-reply');
                if (b) b.classList.remove('is-on');
            }, 2600);
        }
    }

    function askWatch() {
        const now = Date.now();
        if (now - Number(S.askedAt || 0) < ASK_COOLDOWN) {
            notify('他刚说完，等一会儿再问');
            return;
        }
        S.askedAt = now;
        save();

        const yes = Math.random() < p('hpAskPass', 0.52);
        const line = cardLineText(30);
        const box = screen.querySelector('#hp-ask-reply');
        if (box && line) {
            box.innerHTML = `${avatarHTML(partnerAvatar(), partnerName(), 'is-ta')}<span>${esc(line)}</span>`;
            box.classList.add('is-on');
        }
        if (yes) {
            setTimeout(() => {
                if (!screen) return;
                const b = screen.querySelector('#hp-ask-reply');
                if (b) b.classList.remove('is-on');
                unlocked = true;
                buf = '';
                showView('home');
            }, 900);
        } else {
            setTimeout(() => {
                const b = screen.querySelector('#hp-ask-reply');
                if (b) b.classList.remove('is-on');
            }, 2600);
        }
    }

    /* ---------- 发一张字卡 ---------- */
    /* 点掉一条没发出去的（它本来就不算聊天记录） */
    function dropFailed(id) {
        if (!id) return;
        S.failed = (S.failed || []).filter(f => String(f.id || '') !== String(id));
        if (!Array.isArray(S.dropped)) S.dropped = [];
        S.dropped.push(String(id));
        S.dropped = S.dropped.slice(-200);
        save();
        renderChat();
    }

    /* 他打了又删：内容不给我看，只在聊天记录里留一行很淡的印子 */
    function markHushed() {
        try {
            const add = (typeof addMessage === 'function') ? addMessage : window.addMessage;
            if (typeof add !== 'function') return;
            add({
                id: 'g' + Date.now() + Math.random(),
                sender: 'system',
                text: '',
                hint: '他打了句什么，又删了',
                timestamp: new Date(),
                status: 'read',
                type: 'ghost',
                favorited: false,
                note: null
            });
        } catch (e) { }
    }

    function sendCard(text) {
        const t = String(text || '').trim();
        if (!t) return;
        if (Math.random() < p('hpFail', FAIL_CHANCE)) {
            S.failed.push({ id: String(Date.now() + Math.random()), text: t.slice(0, 300), ts: Date.now(), name: partnerName(), sid: hpSid() });
            save();
            renderChat();
            markHushed();
            return;
        }
        try {
            const mood = rollMood();
            addMessage({
                id: Date.now() + Math.random(),
                sender: partnerName(),
                text: t,
                timestamp: new Date(),
                status: 'received',
                type: 'normal',
                favorited: false,
                note: null,
                fromPhone: true,
                ...(mood ? { mood: mood } : {})
            });
        } catch (e) {
            S.failed.push({ id: String(Date.now() + Math.random()), text: t.slice(0, 300), ts: Date.now(), name: partnerName(), sid: hpSid() });
            save();
        }
        renderChat();
    }

    /* ---------- 外壳 ---------- */
    function build() {
        if (screen) return screen;
        screen = document.createElement('div');
        screen.className = 'hp-mask hp-hidden';
        screen.innerHTML = `
            <div class="hp-phone">
                <div class="hp-statusbar">
                    <span id="hp-clock">${timeText(Date.now())}</span>
                    <span class="hp-sig"><i class="fas fa-signal"></i><i class="fas fa-wifi"></i><i class="fas fa-battery-three-quarters"></i></span>
                </div>

                <div class="hp-stage">
                    <section class="hp-screen hp-lock" id="hp-lock">
                        <div class="hp-lock-top">
                            <div class="hp-lock-clock" id="hp-lock-clock">${timeText(Date.now())}</div>
                            <div class="hp-lock-date" id="hp-lock-date">${dateText()}</div>
                        </div>
                        <div class="hp-lock-mid">
                            ${avatarHTML(partnerAvatar(), partnerName(), 'is-big')}
                            <div class="hp-lock-name">${esc(partnerName())}的手机</div>
                            <div class="hp-dots" id="hp-dots">${dotsHTML()}</div>
                            <div class="hp-lock-msg" id="hp-lock-msg"></div>
                            <button class="hp-lock-hint" id="hp-lock-hint"></button>
                        </div>
                        <div class="hp-keypad" id="hp-keypad">
                            ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button class="hp-key" data-key="${n}">${n}</button>`).join('')}
                            <span class="hp-key is-blank"></span>
                            <button class="hp-key" data-key="0">0</button>
                            <button class="hp-key is-del" data-del="1"><i class="fas fa-delete-left"></i></button>
                        </div>
                        <div class="hp-ask-reply" id="hp-ask-reply"></div>
                        <div class="hp-lock-acts" id="hp-lock-acts">
                            <button id="hp-peek">偷看密码</button>
                            <button id="hp-forgot">忘记密码</button>
                            <button id="hp-ask">告诉他要查手机</button>
                        </div>
                        <div class="hp-reset" id="hp-reset">
                            <div class="hp-reset-tip" id="hp-reset-tip">按 4 位，推荐给他当新密码</div>
                            <div class="hp-reset-btns">
                                <button id="hp-reset-cancel">算了</button>
                                <button id="hp-reset-go" class="is-main" disabled>推荐给他</button>
                            </div>
                        </div>
                    </section>

                    <section class="hp-screen hp-home" id="hp-home">
                        <div class="hp-home-top">
                            <span id="hp-home-clock">${timeText(Date.now())}</span>
                            <span class="hp-home-note">他的手机</span>
                        </div>
                        <div class="hp-apps">
                            <button class="hp-app" data-app="chat">
                                <span class="hp-app-ico is-chat"><i class="fas fa-comment-dots"></i></span>
                                <span class="hp-app-label">聊天</span>
                                <em class="hp-badge" id="hp-badge-chat" style="display:none"></em>
                            </button>
                            <button class="hp-app" data-app="treasure">
                                <span class="hp-app-ico is-treasure"><i class="fas fa-gem"></i></span>
                                <span class="hp-app-label">宝贝</span>
                            </button>
                            <button class="hp-app" data-app="notes">
                                <span class="hp-app-ico is-note"><i class="fas fa-note-sticky"></i></span>
                                <span class="hp-app-label">备忘录</span>
                            </button>
                            <button class="hp-app" data-app="album">
                                <span class="hp-app-ico is-album"><i class="fas fa-images"></i></span>
                                <span class="hp-app-label">相册</span>
                            </button>
                        </div>
                        <div class="hp-home-foot">${esc(partnerName())} · 主屏</div>
                    </section>

                    <section class="hp-screen hp-chat" id="hp-chat">
                        <div class="hp-chat-head">
                            <button class="hp-back" id="hp-back"><i class="fas fa-chevron-left"></i></button>
                            <div class="hp-chat-title"><b>${esc(partnerName())}</b><span>他的手机 · 聊天</span></div>
                            ${avatarHTML(partnerAvatar(), partnerName(), 'is-head')}
                            <button class="hp-close" data-close="1" title="放下手机"><i class="fas fa-xmark"></i></button>
                        </div>
                        <div class="hp-msgs" id="hp-msgs"></div>
                        <button class="hp-fail-jump" id="hp-fail-jump" title="去看看是哪几句没发出去">
                            <i class="fas fa-circle-exclamation"></i><span>没发出去 <b>0</b></span>
                        </button>
                        <div class="hp-drawer">
                            <div class="hp-drawer-head">从字卡里挑一句<em>「!」是没发出去</em></div>
                            <div class="hp-cards" id="hp-cards"></div>
                            <div class="hp-pager" id="hp-pager">
                                <span class="hp-pager-info"><b id="hp-page-info">1 / 1</b><span id="hp-card-count"></span></span>
                                <span class="hp-pager-btns">
                                    <button class="is-pick" id="hp-camera" title="发一张照片"><i class="fas fa-image"></i></button>
                                    <button class="is-pick" id="hp-pick" title="让他自己挑一句">让他挑</button>
                                    <button id="hp-prev" title="上一页"><i class="fas fa-chevron-left"></i></button>
                                    <button id="hp-next" title="下一页"><i class="fas fa-chevron-right"></i></button>
                                </span>
                            </div>
                        </div>
                        <div class="hp-photo-pick" id="hp-photo-pick">
                            <div class="hp-pick-bar"><span>他的相册 · 挑一张发给你</span><button id="hp-pick-close"><i class="fas fa-xmark"></i></button></div>
                            <div class="hp-album-grid is-pick" id="hp-pick-grid"></div>
                        </div>
                    </section>

                    <section class="hp-screen hp-notes" id="hp-notes">
                        <div class="hp-chat-head">
                            <button class="hp-back" data-go="home"><i class="fas fa-chevron-left"></i></button>
                            <div class="hp-chat-title"><b>备忘录</b><span>他记下来的事</span></div>
                            <button class="hp-note-add" id="hp-note-add" title="新记一条"><i class="fas fa-plus"></i></button>
                            <button class="hp-close" data-close="1" title="放下手机"><i class="fas fa-xmark"></i></button>
                        </div>
                        <div class="hp-note-list" id="hp-note-list"></div>
                        <div class="hp-note-editor" id="hp-note-editor">
                            <div class="hp-note-editor-head">新的一条</div>
                            <input class="hp-note-input" id="hp-note-title" maxlength="24" placeholder="标题">
                            <textarea class="hp-note-textarea" id="hp-note-body" rows="5" maxlength="300" placeholder="记点什么…"></textarea>
                            <div class="hp-note-editor-btns">
                                <button id="hp-note-cancel">算了</button>
                                <button id="hp-note-save" class="is-main">记下来</button>
                            </div>
                        </div>
                    </section>

                    <section class="hp-screen hp-album" id="hp-album">
                        <div class="hp-chat-head">
                            <button class="hp-back" data-go="home"><i class="fas fa-chevron-left"></i></button>
                            <div class="hp-chat-title"><b>相册</b><span id="hp-album-count">他收着的照片</span></div>
                            <button class="hp-note-add hp-album-select" id="hp-album-select" title="挑几张一起删"><i class="fas fa-check-double"></i></button>
                            <button class="hp-note-add" id="hp-album-add" title="往里放一张"><i class="fas fa-plus"></i></button>
                            <button class="hp-close" data-close="1" title="放下手机"><i class="fas fa-xmark"></i></button>
                        </div>
                        <div class="hp-album-grid" id="hp-album-grid"></div>
                        <div class="hp-album-ops" id="hp-album-ops">
                            <button id="hp-album-all">全选</button>
                            <button id="hp-album-del" class="is-danger">删掉</button>
                            <button id="hp-album-done">完成</button>
                        </div>
                        <div class="hp-album-confirm" id="hp-album-confirm">
                            <div class="hp-album-tip" id="hp-album-tip">删掉这些？</div>
                            <div class="hp-album-cbtns">
                                <button id="hp-album-cancel">算了</button>
                                <button id="hp-album-ok" class="is-danger">删掉</button>
                            </div>
                        </div>
                        <input type="file" accept="image/*" id="hp-album-file" style="display:none">
                        <div class="hp-photo" id="hp-photo">
                            <div class="hp-photo-bar">
                                <button class="hp-back" id="hp-photo-back"><i class="fas fa-chevron-left"></i></button>
                                <span id="hp-photo-date"></span>
                                <button class="hp-photo-del" id="hp-photo-del"><i class="fas fa-trash-can"></i></button>
                            </div>
                            <div class="hp-photo-body"><img id="hp-photo-img" alt=""></div>
                        </div>
                    </section>

                    <section class="hp-screen hp-fish" id="hp-fish">
                        <div class="hp-chat-head">
                            <button class="hp-back" data-go="home"><i class="fas fa-chevron-left"></i></button>
                            <div class="hp-chat-title"><b>摸鱼</b><span id="hp-fish-count">他今天走神几次</span></div>
                            <button class="hp-close" data-close="1" title="放下手机"><i class="fas fa-xmark"></i></button>
                        </div>
                        <div class="hp-fish-list" id="hp-fish-list"></div>
                        <div class="hp-fish-foot">
                            <button id="hp-fish-auto" class="hp-fish-switch">自动摸鱼</button>
                            <button id="hp-fish-now" class="is-main">让他摸一会儿</button>
                        </div>
                    </section>

                    <section class="hp-screen hp-prob" id="hp-prob">
                        <div class="hp-chat-head">
                            <button class="hp-back" data-go="home"><i class="fas fa-chevron-left"></i></button>
                            <div class="hp-chat-title"><b>概率</b><span>共 0 项</span></div>
                            <button class="hp-note-add" id="hp-prob-reset" title="全部恢复默认"><i class="fas fa-rotate-left"></i></button>
                            <button class="hp-close" data-close="1" title="放下手机"><i class="fas fa-xmark"></i></button>
                        </div>
                        <div class="hp-prob-bar" id="hp-prob-bar"></div>
                        <div class="hp-prob-body" id="hp-prob-body"></div>
                        <div class="hp-prob-foot">点 − + 每次调 5%，改完立刻生效</div>
                    </section>

                    <section class="hp-screen hp-note" id="hp-note">
                        <div class="hp-chat-head">
                            <button class="hp-back" data-go="notes"><i class="fas fa-chevron-left"></i></button>
                            <div class="hp-chat-title"><b id="hp-note-v-title">备忘录</b><span id="hp-note-v-time"></span></div>
                            <button class="hp-note-del" id="hp-note-del" title="撕掉这一页"><i class="fas fa-trash-can"></i></button>
                            <button class="hp-close" data-close="1" title="放下手机"><i class="fas fa-xmark"></i></button>
                        </div>
                        <div class="hp-note-view" id="hp-note-v-body"></div>
                    </section>
                </div>

                <button class="hp-x" id="hp-x" title="放下手机"><i class="fas fa-xmark"></i></button>
            </div>`;
        document.body.appendChild(screen);

        const albumFile = screen.querySelector('#hp-album-file');
        if (albumFile) {
            albumFile.addEventListener('change', () => {
                const f = albumFile.files && albumFile.files[0];
                if (f) addPhotoFile(f);
                albumFile.value = '';
            });
        }

        screen.addEventListener('click', (e) => {
            if (e.target === screen) { close(); return; }
            if (e.target.closest('#hp-x')) { close(); return; }
            if (e.target.closest('[data-close]')) { close(); return; }

            const key = e.target.closest('[data-key]');
            if (key) { press(key.dataset.key); return; }
            if (e.target.closest('[data-del]')) {
                if (buf.length) { buf = buf.slice(0, -1); renderLock(); }
                return;
            }

            if (e.target.closest('#hp-peek')) { peek(); return; }
            if (e.target.closest('#hp-lock-hint')) { if (S.peeked) notify('密码是 ' + S.pin); return; }
            if (e.target.closest('#hp-ask')) { askWatch(); return; }
            if (e.target.closest('#hp-forgot')) { startReset(); return; }
            if (e.target.closest('#hp-reset-cancel')) { cancelReset(); return; }
            if (e.target.closest('#hp-reset-go')) { submitReset(); return; }

            const bad = e.target.closest('.hp-fail');
            if (bad) { dropFailed(bad.dataset.fail); return; }

            if (e.target.closest('#hp-fail-jump')) { jumpFail(''); return; }

            const go = e.target.closest('[data-go]');
            if (go) {
                /* 从主页单独进来的摸鱼 / 概率：返回就是回主页，不落他手机主屏 */
                if (screen.classList.contains('hp-standalone')) { close(); return; }
                showView(go.dataset.go);
                return;
            }

            const app = e.target.closest('[data-app]');
            if (app) {
                if (app.dataset.app === 'chat') { showView('chat'); return; }
                if (app.dataset.app === 'notes') { showView('notes'); return; }
                if (app.dataset.app === 'album') { showView('album'); return; }
                if (app.dataset.app === 'treasure') {
                    if (window.Treasure && typeof window.Treasure.open === 'function') {
                        window.Treasure.open();
                        const el = document.getElementById('treasure-screen');
                        if (el) el.style.zIndex = '2700';
                    } else notify('宝贝还没加载好');
                    return;
                }
            }

            if (e.target.closest('#hp-back')) { showView('home'); return; }

            if (e.target.closest('#hp-prev')) { turnCards(-1); return; }
            if (e.target.closest('#hp-next')) { turnCards(1); return; }
            if (e.target.closest('#hp-pick')) {
                const all = cardPool();
                if (!all.length) return;
                sendCard(all[Math.floor(Math.random() * all.length)]);
                return;
            }

            const card = e.target.closest('[data-line]');
            if (card) { sendCard(card.dataset.line); return; }

            if (e.target.closest('#hp-note-add')) { openNoteEditor(); return; }
            if (e.target.closest('#hp-note-cancel')) { closeNoteEditor(); return; }
            if (e.target.closest('#hp-note-save')) { saveNote(); return; }
            if (e.target.closest('#hp-note-del')) { deleteNote(); return; }
            const row = e.target.closest('[data-note]');
            if (row) { openNote(row.dataset.note); return; }

            // 相册
            if (e.target.closest('#hp-album-add')) {
                const input = screen.querySelector('#hp-album-file');
                if (input) input.click();
                return;
            }
            if (e.target.closest('#hp-photo-back')) { closePhoto(); return; }
            if (e.target.closest('#hp-photo-del')) { deletePhoto(); return; }
            if (e.target.closest('#hp-album-select')) { toggleAlbumSelect(); return; }
            if (e.target.closest('#hp-album-all')) { albumSelectAll(); return; }
            if (e.target.closest('#hp-album-del')) { askAlbumDelete(); return; }
            if (e.target.closest('#hp-album-done')) { toggleAlbumSelect(false); return; }
            if (e.target.closest('#hp-album-cancel')) { closeAlbumConfirm(); return; }
            if (e.target.closest('#hp-album-ok')) { doAlbumDelete(); return; }
            const cell = e.target.closest('[data-photo]');
            if (cell) {
                if (albumSel) albumPickCell(cell.dataset.photo);
                else openPhoto(cell.dataset.photo);
                return;
            }

            // 摸鱼
            if (e.target.closest('#hp-fish-now')) {
                const me = meChar();
                const rec = addFish('', me);
                if (rec) notify('「' + rec.who + '」在摸鱼');
                return;
            }
            if (e.target.closest('#hp-fish-auto')) {
                S.fishOn = S.fishOn === false;
                save();
                renderFish();
                notify(S.fishOn ? '让他自己摸会儿鱼' : '不让他摸鱼了');
                return;
            }

            // 概率
            const pbtn = e.target.closest('[data-prob]');
            if (pbtn) { stepProb(pbtn.dataset.prob, pbtn.dataset.step); return; }
            const pgTo = e.target.closest('[data-pgto]');
            if (pgTo) {
                const idx = pgTo.dataset.pgto;
                const bodyEl = screen.querySelector('#hp-prob-body');
                const grp = bodyEl && bodyEl.querySelector('[data-pg="' + idx + '"]');
                if (bodyEl && grp) {
                    const top = grp.getBoundingClientRect().top - bodyEl.getBoundingClientRect().top + bodyEl.scrollTop;
                    bodyEl.scrollTop = Math.max(0, top - 2);
                }
                screen.querySelectorAll('.hp-prob-chip').forEach(c => c.classList.remove('is-on'));
                pgTo.classList.add('is-on');
                return;
            }
            if (e.target.closest('#hp-prob-reset')) {
                if (window.ExtraLib) window.ExtraLib.resetAllProbs();
                renderProb();
                notify('都恢复成默认的了');
                return;
            }

            // 从他相册里挑一张发给我
            if (e.target.closest('#hp-camera')) { openPickPhoto(); return; }
            if (e.target.closest('#hp-pick-close')) { closePickPhoto(); return; }
            const sendCell = e.target.closest('[data-sendphoto]');
            if (sendCell) {
                const p = albumPhotos().find(x => x.id === sendCell.dataset.sendphoto);
                if (p) sendPhoto(p.src);
                return;
            }
        });

        return screen;
    }

    /* ---------- 这台手机是谁的 ---------- */
    /* 从聊天里点「他没发出去的那句」进来时，先按对面这个人算，不管主页选的是谁；
       从主页进来则清空，用主页选的那位 */
    let sidOverride = '';

    function hpSid() {
        if (sidOverride) return sidOverride;
        return (window.cxViewSid ? window.cxViewSid() : ((typeof SESSION_ID !== 'undefined') ? SESSION_ID : ''));
    }

    function hpKey(base) {
        const sid = hpSid();
        if (!sid) return null;
        return (window.APP_PREFIX || 'CHAT_APP_V3_') + sid + '_' + base;
    }

    function hpOnChatPartner() {
        return !!sidOverride && sidOverride === ((typeof SESSION_ID !== 'undefined') ? SESSION_ID : '');
    }

    function hpName() {
        if (hpOnChatPartner() && window.cxPartnerName) return window.cxPartnerName('他');
        return (window.cxViewName ? window.cxViewName('他') : ((typeof settings !== 'undefined' && settings.partnerName) || '他'));
    }

    function hpAvatar() {
        if (hpOnChatPartner()) return (typeof settings !== 'undefined' && settings.partnerAvatar) || '';
        return (window.cxViewAvatar ? window.cxViewAvatar() : ((typeof settings !== 'undefined' && settings.partnerAvatar) || ''));
    }

    /* ---------- 开关 ---------- */
    /* 主页换了人：他手机里的聊天要显示那个人的，不是当前会话的 */
    let viewMsgs = null;

    function msgList() {
        if (viewMsgs) return viewMsgs;
        return (typeof messages !== 'undefined' && Array.isArray(messages)) ? messages : [];
    }

    function loadViewMsgs() {
        viewMsgs = null;
        const sid = hpSid();
        const cur = (typeof SESSION_ID !== 'undefined') ? SESSION_ID : '';
        if (!sid || sid === cur) return;
        try {
            const PFX = window.APP_PREFIX || 'CHAT_APP_V3_';
            localforage.getItem(PFX + sid + '_chatMessages').then(function (arr) {
                if (!Array.isArray(arr)) return;
                viewMsgs = arr;
                try { if (view === 'chat') renderChat(true); } catch (e) { }
                try { if (view === 'home') renderHome(); } catch (e) { }
            }).catch(function () { });
        } catch (e) { }
    }

    function open(keepSid) {
        /* 从主页点进来：这台手机属于主页选的那位（主页会显式传 sid）；
           没传就按「正在聊的这个人」算，别拿主页挂着的那位顶替 */
        if (!keepSid) sidOverride = (typeof SESSION_ID !== 'undefined' && SESSION_ID) ? SESSION_ID : '';
        load();
        loadViewMsgs();
        fishMigrateLegacy();
        build();
        buf = '';
        unlocked = false;
        cardPage = 0;
        resetMode = false;
        curNote = '';
        albumSel = null;
        closeAlbumConfirm();
        closeNoteEditor();
        closePhoto();
        closePickPhoto();
        loadAlbum();
        screen.classList.remove('hp-hidden');
        screen.classList.remove('hp-standalone');
        screen.querySelector('#hp-lock').classList.remove('is-shake');
        const msg = screen.querySelector('#hp-lock-msg');
        if (msg) { msg.textContent = ''; msg.className = 'hp-lock-msg'; }
        const reply = screen.querySelector('#hp-ask-reply');
        if (reply) reply.classList.remove('is-on');
        showView('lock');

        if (clockTimer) clearInterval(clockTimer);
        clockTimer = setInterval(() => {
            if (!screen || screen.classList.contains('hp-hidden')) return;
            if (view === 'lock') renderLock();
            if (view === 'home') renderHome();
            const c = screen.querySelector('#hp-clock');
            if (c) c.textContent = timeText(Date.now());
        }, 20000);

        if (refreshTimer) clearInterval(refreshTimer);
        refreshTimer = setInterval(() => {
            if (!screen || screen.classList.contains('hp-hidden')) return;
            if (view === 'chat') renderChat(true);
            if (view === 'home') renderHome();
        }, 3000);

        if (fishTimer) clearInterval(fishTimer);
        fishTimer = setInterval(() => {
            if (!screen || screen.classList.contains('hp-hidden')) return;
            maybeFish();
        }, FISH_TICK);
    }

    function close() {
        if (!screen) return;
        screen.classList.add('hp-hidden');
        if (clockTimer) { clearInterval(clockTimer); clockTimer = null; }
        if (refreshTimer) { clearInterval(refreshTimer); refreshTimer = null; }
        if (fishTimer) { clearInterval(fishTimer); fishTimer = null; }
        const el = document.getElementById('treasure-screen');
        if (el) el.style.zIndex = '';
    }

    /* 相册先读进内存：主聊天里「发张照片」要用 */
    try { loadAlbum(); } catch (e) { }

    /* 不看他手机的时候也照常过日子：每 5 分钟按概率自己摸一次 */
    const FISH_BG_TICK = 5 * 60 * 1000;
    setTimeout(bgFishTick, 60 * 1000);
    setInterval(bgFishTick, FISH_BG_TICK);

    window.HisPhone = {
        open: open,
        close: close,
        /* 指定这是谁的手机（主页换了人 / 群里选中了谁 / 主聊天点失败字卡） */
        openAs: function (sid) {
            sidOverride = String(sid || '');
            open(true);
        },
        openAppAs: function (app, sid) {
            sidOverride = String(sid || '');
            open(true);
            unlocked = true;
            buf = '';
            const ok = ['chat', 'notes', 'album', 'fish', 'prob'];
            const v = ok.indexOf(app) !== -1 ? app : 'home';
            if (v === 'fish' || v === 'prob') screen.classList.add('hp-standalone');
            showView(v);
        },
        /* 主页快捷入口：直接落到某个应用，不再走锁屏 */
        openApp: function (app) {
            open();
            unlocked = true;
            buf = '';
            const ok = ['chat', 'notes', 'album', 'fish', 'prob'];
            const v = ok.indexOf(app) !== -1 ? app : 'home';
            /* 从主页进来的摸鱼 / 概率：不进他手机的主屏，也不给「返回主屏」 */
            if (v === 'fish' || v === 'prob') screen.classList.add('hp-standalone');
            showView(v);
        },
        /* 主聊天里他「没发出去」的那句，落在他的手机 → 聊天里 */
        pushFailed: function (text, who) {
            const t = String(text || '').trim();
            if (!t) return '';
            /* 这条属于正在聊的这个人，不是主页上挂着的那位 */
            sidOverride = (typeof SESSION_ID !== 'undefined') ? SESSION_ID : '';
            load();
            const rec = { id: String(Date.now() + Math.random()), text: t.slice(0, 300), ts: Date.now() };
            /* 群聊里要知道是哪个人没发出去，不能记成另一个人的 */
            if (who && (who.name || who.sid)) {
                rec.name = String(who.name || '');
                rec.sid = String(who.sid || '');
            }
            S.failed.push(rec);
            save();
            if (screen && !screen.classList.contains('hp-hidden')) renderChat();
            return rec.id;
        },
        /* 主聊天里点那条淡提示：去他手机聊天里定位到这一条 */
        openFocus: function (id) {
            const want = String(id || '');
            pendingFocus = want;
            /* 和谁聊天就开谁的手机，哪怕主页显示的是别人 */
            sidOverride = (typeof SESSION_ID !== 'undefined') ? SESSION_ID : '';
            /* 手机正开着（已经开过锁）：直接翻到聊天里那一条 */
            if (screen && !screen.classList.contains('hp-hidden') && unlocked) {
                load();
                loadViewMsgs();
                showView('chat');
                const go = pendingFocus;
                pendingFocus = '';
                setTimeout(() => jumpFail(go), 220);
                return;
            }
            /* 锁着就照常开手机，按完密码自动进聊天定位 */
            open(true);
        },
        /* 他从相册里随手抽一张（主聊天里「发张照片」用）；avoid 传上一张的 src，免得连着发同一张 */
        randomPhoto: function (avoid) {
            try {
                if (!albumLoaded) { loadAlbum(); return null; }
                const pool = albumPhotos().filter(p => p && p.src && String(p.src).length <= 420000 && p.src !== avoid);
                if (!pool.length) {
                    const any = albumPhotos().filter(p => p && p.src && String(p.src).length <= 420000);
                    if (!any.length) return null;
                    return any[Math.floor(Math.random() * any.length)];
                }
                return pool[Math.floor(Math.random() * pool.length)];
            } catch (e) { return null; }
        }
    };
})();
