/**
 * moments.js —— 朋友圈
 * 纯前端本地存储，按会话隔离（依赖 core.js 的 getStorageKey / SESSION_ID）
 * 数据键：{APP_PREFIX}{SESSION_ID}_home_moments
 */
(function () {
    'use strict';

    const MAX_IMAGES = 3;
    let moments = [];
    let draftImages = [];
    let draftAuthor = 'me';
    let sheet = null;
    let bound = false;
    let loaded = false;

    /* ---------- 工具 ---------- */
    function storageKey() {
        try { if (window.CxShared) return CxShared.key('home_moments'); } catch (e) { }
        try {
            return getStorageKey('home_moments');
        } catch (e) {
            return (window.APP_PREFIX || 'CHAT_APP_V3_') + 'home_moments';
        }
    }

    async function keyForLoad() {
        try { if (window.CxShared) return await CxShared.adoptLA('home_moments'); } catch (e) { }
        return storageKey();
    }

    function esc(str) {
        return String(str == null ? '' : str).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[c]);
    }

    function pad(n) { return String(n).padStart(2, '0'); }

    function fmtTime(iso) {
        const d = new Date(iso);
        if (isNaN(d.getTime())) return '';
        const now = new Date();
        const md = `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
        const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
        return d.getFullYear() === now.getFullYear() ? `${md} ${hm}` : `${d.getFullYear()}-${md} ${hm}`;
    }

    const avatarCache = { ta: '', me: '' };

    function avatarOf(author) {
        const who = author === 'ta' ? 'ta' : 'me';
        if (avatarCache[who]) return avatarCache[who];
        // settings 里有时没有，退回聊天界面正在用的那张
        try {
            const live = author === 'ta' ? (settings.partnerAvatar || '') : (settings.myAvatar || '');
            if (live) return live;
        } catch (e) { }
        const el = document.querySelector(author === 'ta' ? '#partner-avatar img' : '#my-avatar img');
        return el ? el.src : '';
    }

    // 头像存在 localforage 里（和聊天用的是同一份）
    function loadAvatars() {
        try {
            const pTa = localforage.getItem(getStorageKey('partnerAvatar'));
            const pMe = localforage.getItem(getStorageKey('myAvatar'));
            Promise.all([pTa, pMe]).then(v => {
                avatarCache.ta = v[0] || '';
                avatarCache.me = v[1] || '';
                paintCover();
                renderList();
            }).catch(() => { });
        } catch (e) { }
    }

    function nameOf(author) {
        return author === 'ta'
            ? (window.cxPartnerName ? window.cxPartnerName('梦角') : (settings.partnerName || '梦角'))
            : (settings.myName || '我');
    }

    /* 共用朋友圈之后，每条动态 / 留言都带自己的署名，不再只有「我」和「TA」两种身份 */
    function myLabel() {
        try { if (window.CxShared) return CxShared.myName(); } catch (e) { }
        try { return (settings.myName || '我'); } catch (e) { return '我'; }
    }

    function authorName(o) {
        if (!o) return '';
        if (o.name) return o.name;
        if (o.author === 'me') return myLabel();
        try { return CxShared.currentName(); } catch (e) { return nameOf('ta'); }
    }

    function authorAvatar(o) {
        if (!o) return '';
        if (o.author === 'me') return avatarOf('me');
        if (o.avatar) return o.avatar;
        const sid = o.sid || '';
        if (sid) {
            /* 只有「就是他本人」才借当前聊天的头像，别的角色绝不共用同一张 */
            try { if (sid === CxShared.sid()) return avatarOf('ta'); } catch (e) { }
            try {
                const av = CxShared.avatarOfSid(sid);
                if (av) return av;
            } catch (e) { }
        }
        return '';
    }

    /* 没设头像的人：用名字首字 + 固定色，保证一人一个样子，不跟别人混 */
    function hueOf(seed) {
        let h = 0;
        const s = String(seed || '');
        for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
        return h;
    }

    function avatarHTML(o) {
        const av = authorAvatar(o);
        if (av) return `<img src="${esc(av)}" alt="">`;
        const nm = authorName(o) || '?';
        const seed = (o && (o.sid || o.name)) || nm;
        return `<span class="mm-av-letter" style="background:hsl(${hueOf(seed)} 30% 62%)">${esc(nm.slice(0, 1))}</span>`;
    }

    /* 这条动态属于哪个角色（用于「让谁说一句」和 AI 选择说话人） */
    function charOf(o) {
        try {
            if (window.CxShared) {
                if (o && o.author === 'ta' && o.sid) {
                    const p = CxShared.byId(o.sid);
                    if (p) return p;
                    return { id: o.sid, name: o.name || CxShared.currentName(), avatar: o.avatar || '' };
                }
                return CxShared.current();
            }
        } catch (e) { }
        return { id: '', name: nameOf('ta'), avatar: avatarOf('ta') };
    }

    function lastComment(m) {
        const cs = (m && Array.isArray(m.comments)) ? m.comments : [];
        return cs.length ? cs[cs.length - 1] : null;
    }

    /* ---------- 梦角之间互相搭话 ---------- */
    async function peerList() {
        try {
            const p = await CxShared.peers();
            return (p || []).filter(Boolean);
        } catch (e) { return []; }
    }

    function otherChar(pool, exclude) {
        const ex = exclude || [];
        const cand = (pool || []).filter(p => p && p.id && ex.indexOf(p.id) < 0);
        if (!cand.length) return null;
        return cand[Math.floor(Math.random() * cand.length)];
    }

    /* 发布时「仅指定人」下拉的梦角候选 */
    async function fillVisToOptions() {
        const sel = document.getElementById('mm-vis-to');
        if (!sel) return;
        const pool = await peerList();
        sel.innerHTML = pool.map(p => `<option value="${esc(p.id || '')}">${esc(p.name || '?')}</option>`).join('');
    }

    async function persist() {
        try {
            await localforage.setItem(storageKey(), moments);
        } catch (e) {
            console.warn('[moments] 保存失败', e);
            showNotification('朋友圈保存失败，可能是本地空间已满', 'warning', 3000);
        }
    }

    async function load() {
        if (loaded) return;
        try {
            const data = await localforage.getItem(await keyForLoad());
            if (Array.isArray(data)) {
                moments = data.map(m => {
                    if (!m || typeof m !== 'object') return null;
                    if (!Array.isArray(m.comments)) m.comments = [];
                    /* 老动态没有可见范围，默认公开 */
                    if (!m.vis) m.vis = 'public';
                    /* 老动态只有 me / ta 两种身份，补上署名，别在列表里变成空白 */
                    if (!m.name) m.name = m.author === 'me' ? myLabel() : nameOf('ta');
                    if (!m.sid && m.author === 'ta') { try { m.sid = CxShared.sid(); } catch (e) { } }
                    m.comments.forEach(c => {
                        if (!c || typeof c !== 'object') return;
                        if (!c.name) c.name = c.author === 'me' ? myLabel() : nameOf('ta');
                        if (!c.sid && c.author === 'ta') { try { c.sid = CxShared.sid(); } catch (e) { } }
                        /* 老数据里梦角接过梦角的腔，把「回复 XXX」的引线摘掉，只当一句普通留言 */
                        if (c.replyTo && c.replyTo !== myLabel() && c.author === 'ta') c.replyTo = '';
                    });
                    return m;
                }).filter(Boolean);
            }
        } catch (e) {
            console.warn('[moments] 读取失败', e);
        }
        loaded = true;
    }

    /* ---------- 结构 ---------- */
    function buildSheet() {
        if (sheet) return sheet;
        sheet = document.createElement('div');
        sheet.id = 'moments-sheet';
        sheet.className = 'mm-hidden';
        sheet.innerHTML = `
            <div class="mm-panel">
                <div class="mm-cover" id="mm-cover">
                    <div class="mm-cover-img" id="mm-cover-img"></div>
                    <div class="mm-cover-fade"></div>
                    <div class="mm-cover-me">
                        <div class="mm-cover-sign" id="mm-cover-sign"></div>
                        <div class="mm-cover-name" id="mm-cover-name">我</div>
                        <div class="mm-cover-av" id="mm-cover-av"><i class="fas fa-user"></i></div>
                    </div>
                </div>
                <input type="file" id="mm-cover-file" accept="image/*" style="display:none">
                <div class="mm-header">
                    <div class="mm-title">朋友圈</div>
                    <button class="mm-close" id="mm-close-btn" title="关闭"><i class="fas fa-times"></i></button>
                </div>
                <div class="mm-compose">
                    <textarea class="mm-input" id="mm-input" placeholder="此刻想说点什么…"></textarea>
                    <div class="mm-vis-row">
                        <select class="mm-vis-select" id="mm-vis">
                            <option value="public">🌐 公开可见</option>
                            <option value="only">👤 仅指定人可见</option>
                            <option value="self">🔒 仅自己可见</option>
                        </select>
                        <select class="mm-vis-to" id="mm-vis-to" hidden></select>
                    </div>
                    <div class="mm-tools">
                        <div class="mm-thumbs" id="mm-thumbs"></div>
                        <div class="mm-actions">
                            <button class="mm-icon-btn" id="mm-pick-img" title="添加图片"><i class="fas fa-image"></i></button>
                            <button class="mm-send-btn" id="mm-send" disabled>发 布</button>
                        </div>
                    </div>
                    <input type="file" id="mm-file" accept="image/*" multiple style="display:none">
                </div>
                <div class="mm-list" id="mm-list"></div>
            </div>`;
        document.body.appendChild(sheet);
        return sheet;
    }

    /* 顶上那块：封面（长按可换）、头像、名字、个性签名 */
    function coverShareKey() { return (window.APP_PREFIX || 'CHAT_APP_V3_') + 'SHARED_home_moments_cover'; }
    function signShareKey() { return (window.APP_PREFIX || 'CHAT_APP_V3_') + 'SHARED_home_moments_sign'; }

    function paintSign() {
        const el = document.getElementById('mm-cover-sign');
        if (!el) return;
        let v = '';
        try { v = localStorage.getItem(signShareKey()) || ''; } catch (e) { }
        el.textContent = v;
    }

    async function paintCoverBg() {
        const bg = document.getElementById('mm-cover-img');
        if (!bg) return;
        const put = (v) => {
            if (typeof v !== 'string' || !v) return false;
            if (/^data:image/.test(v)) { bg.style.backgroundImage = 'url("' + v + '")'; return true; }
            if (/url\(|linear-gradient|radial-gradient/.test(v)) { bg.style.background = v; return true; }
            return false;
        };
        const PFX = window.APP_PREFIX || 'CHAT_APP_V3_';
        /* 1. 自己长按换过的那张 */
        try {
            const own = await localforage.getItem(coverShareKey());
            if (put(own)) return;
        } catch (e) { }
        try { const ls = localStorage.getItem(coverShareKey()); if (put(ls)) return; } catch (e) { }
        /* 2. 没换过就跟主页封面走 */
        for (const k of ['homeHeroBg', 'homeHeroBg_big', 'homeBg', 'homeBg_big']) {
            try {
                const v = await localforage.getItem(PFX + 'SHARED_' + k);
                if (put(v)) return;
            } catch (e) { }
        }
    }

    function paintCover() {
        const nm = document.getElementById('mm-cover-name');
        if (nm) nm.textContent = myLabel();

        const av = document.getElementById('mm-cover-av');
        if (av) {
            const src = avatarOf('me');
            av.innerHTML = src ? `<img src="${esc(src)}" alt="">` : '<i class="fas fa-user"></i>';
        }

        paintSign();
        paintCoverBg();
    }

    /* 长按封面：换一张 */
    function pickCover() {
        const inp = document.getElementById('mm-cover-file');
        if (!inp) return;
        inp.value = '';
        inp.onchange = async () => {
            const f = inp.files && inp.files[0];
            if (!f) return;
            try {
                const b64 = await optimizeImage(f, 1400, 0.82);
                if (!b64) return;
                try { await localforage.setItem(coverShareKey(), b64); } catch (e) { }
                try { localStorage.setItem(coverShareKey(), b64); } catch (e) { }
                const bg = document.getElementById('mm-cover-img');
                if (bg) bg.style.backgroundImage = 'url("' + b64 + '")';
                try { showNotification('封面换好了', 'success', 1600); } catch (e) { }
            } catch (e) {
                console.warn('[moments] 换封面失败', e);
            }
        };
        inp.click();
    }

    /* 长按 / 右键 / 双击都先弹一个极简小条。
       原因：iOS 不允许在定时器回调里直接打开文件选择，必须借一次真实点击，
       否则长按看起来毫无反应。 */
    function askCover() {
        const old = document.getElementById('mm-cover-ask');
        if (old) { old.remove(); return; }
        const box = document.createElement('div');
        box.id = 'mm-cover-ask';
        box.innerHTML = '<button type="button" data-act="pick">更换封面</button>' +
            '<button type="button" data-act="cancel">取消</button>';
        (sheet || document.body).appendChild(box);
        box.addEventListener('click', (e) => {
            const b = e.target.closest('[data-act]');
            if (!b) return;
            const act = b.dataset.act;
            box.remove();
            if (act === 'pick') pickCover();
        });
    }

    function bindCover() {
        const coverEl = document.getElementById('mm-cover');
        if (!coverEl || coverEl.dataset.bound) return;
        coverEl.dataset.bound = '1';

        let lp = null;
        const clearLp = () => { if (lp) { clearTimeout(lp); lp = null; } };
        const startLp = (e) => {
            const t = e.target;
            if (!t || !t.tagName) return;
            if (t.closest && (t.closest('#mm-cover-av') || t.closest('#mm-cover-sign') || t.closest('#mm-cover-ask'))) return;
            if (t.tagName === 'INPUT' || t.tagName === 'BUTTON') return;
            clearLp();
            lp = setTimeout(() => { lp = null; askCover(); }, 420);
        };
        coverEl.addEventListener('pointerdown', startLp);
        coverEl.addEventListener('touchstart', startLp, { passive: true });
        ['pointerup', 'pointercancel', 'pointerleave', 'touchend', 'touchcancel'].forEach(ev => {
            coverEl.addEventListener(ev, clearLp, { passive: true });
        });
        coverEl.addEventListener('contextmenu', (e) => { e.preventDefault(); askCover(); });
        coverEl.addEventListener('dblclick', (e) => { e.preventDefault(); askCover(); });

        const signEl = document.getElementById('mm-cover-sign');
        if (signEl) signEl.addEventListener('click', editSign);
    }

    /* 点签名：就地改 */
    function editSign() {
        const el = document.getElementById('mm-cover-sign');
        if (!el || el.querySelector('input')) return;
        const cur = el.textContent || '';
        el.innerHTML = '<input id="mm-sign-input" maxlength="40" value="' + esc(cur) + '" placeholder="写一句个性签名">';
        const inp = document.getElementById('mm-sign-input');
        if (!inp) { el.textContent = cur; return; }
        inp.focus();
        inp.select();
        let done = false;
        const finish = (save) => {
            if (done) return;
            done = true;
            if (save) {
                const v = (inp.value || '').trim().slice(0, 40);
                try { localStorage.setItem(signShareKey(), v); } catch (e) { }
                try { if (window.localforage) localforage.setItem(signShareKey(), v); } catch (e) { }
            }
            el.innerHTML = '';
            paintSign();
        };
        inp.addEventListener('blur', () => finish(true));
        inp.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); finish(true); }
            else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
        });
        inp.addEventListener('pointerdown', (e) => e.stopPropagation());
    }

    /* 可见范围徽章：公开 / 仅你可见（对方发的）/ 仅某人（我发的）/ 仅自己 */
    function visBadge(m) {
        const vis = m.vis || 'public';
        if (vis === 'self') return '<span class="mm-vis-tag is-self">🔒 仅自己可见</span>';
        if (vis === 'only') {
            if (m.author === 'ta') return '<span class="mm-vis-tag is-only">🔒 仅你可见</span>';
            const who = (m.visTo && m.visTo.name) ? m.visTo.name : '';
            return `<span class="mm-vis-tag is-only">👤 仅 ${esc(who)}</span>`;
        }
        return '<span class="mm-vis-tag is-public">🌐 公开</span>';
    }

    function renderList() {
        const list = document.getElementById('mm-list');
        if (!list) return;

        if (!moments.length) {
            list.innerHTML = `<div class="mm-empty">还没有人发过动态<br><span style="font-size:10.5px;opacity:.8">写下第一句，这里就有了生活的痕迹</span></div>`;
            return;
        }

        list.innerHTML = moments.map(m => {
            const avHtml = avatarHTML(m);
            const imgs = (m.images && m.images.length)
                ? `<div class="mm-item-imgs">${m.images.map(src => `<img src="${esc(src)}" alt="">`).join('')}</div>`
                : '';
            const comments = Array.isArray(m.comments) ? m.comments : [];
            /* 仅自己可见的动态不开放留言，别人也不能评价 */
            const locked = m.vis === 'self';
            const commentBar = locked
                ? `<div class="mm-comment-bar"><span class="mm-comment-locked">仅自己可见 · 不可留言</span></div>`
                : `<div class="mm-comment-bar">
                        <button class="mm-comment-add" data-comment="${esc(m.id)}"><i class="fas fa-comment-dots"></i> 留言</button>
                    </div>`;
            const commentHtml = `
                <div class="mm-comments">
                    ${comments.map(c => {
                        const replyable = c.author === 'ta';
                        return `<div class="mm-comment${replyable ? ' is-ta' : ''}" data-cid="${esc(c.id || '')}"${replyable ? ` data-reply="${esc(authorName(c))}" data-rsid="${esc(c.sid || '')}"` : ''}>
                            <span class="mm-c-av">${avatarHTML(c)}</span>
                            <b>${esc(authorName(c))}</b>${c.replyTo ? `<i class="mm-re">回复 ${esc(c.replyTo)}：</i>` : ''}<span class="mm-c-text">${esc(c.text)}</span>
                        </div>`;
                    }).join('')}
                    ${commentBar}
                </div>`;
            return `
            <div class="mm-item" data-id="${esc(m.id)}">
                <div class="mm-item-head">
                    <div class="mm-item-avatar">${avHtml}</div>
                    <div class="mm-item-meta">
                        <div class="mm-item-name">${esc(authorName(m))}</div>
                        <div class="mm-item-time">${esc(fmtTime(m.time))}${visBadge(m)}</div>
                    </div>
                    <button class="mm-item-del" data-del="${esc(m.id)}" title="删除"><i class="fas fa-trash-can"></i></button>
                </div>
                ${m.text ? `<div class="mm-item-text">${esc(m.text)}</div>` : ''}
                ${imgs}
                ${commentHtml}
            </div>`;
        }).join('');
    }

    function renderThumbs() {
        const box = document.getElementById('mm-thumbs');
        if (!box) return;
        box.innerHTML = draftImages.map((src, i) => `
            <div class="mm-thumb">
                <img src="${esc(src)}" alt="">
                <button class="mm-thumb-del" data-thumb="${i}">×</button>
            </div>`).join('');
    }

    function refreshSendState() {
        const input = document.getElementById('mm-input');
        const btn = document.getElementById('mm-send');
        if (!input || !btn) return;
        btn.disabled = !(input.value.trim() || draftImages.length);
    }

    /* ---------- 交互 ---------- */
    function bindOnce() {
        if (bound) return;
        bound = true;

        document.getElementById('mm-close-btn').addEventListener('click', close);

        sheet.addEventListener('click', (e) => {
            if (e.target === sheet) close();
        });

        const input = document.getElementById('mm-input');
        input.addEventListener('input', () => {
            input.style.height = 'auto';
            input.style.height = Math.min(input.scrollHeight, 140) + 'px';
            refreshSendState();
        });

        document.getElementById('mm-pick-img').addEventListener('click', () => {
            if (draftImages.length >= MAX_IMAGES) {
                showNotification(`最多只能加 ${MAX_IMAGES} 张图`, 'warning', 2200);
                return;
            }
            document.getElementById('mm-file').click();
        });

        document.getElementById('mm-file').addEventListener('change', async (e) => {
            const files = Array.from(e.target.files || []);
            e.target.value = '';
            if (!files.length) return;
            const room = MAX_IMAGES - draftImages.length;
            const use = files.slice(0, room);
            if (files.length > room) showNotification(`最多 ${MAX_IMAGES} 张，已取前 ${room} 张`, 'warning', 2400);
            for (const f of use) {
                try {
                    const b64 = await optimizeImage(f, 900, 0.72);
                    draftImages.push(b64);
                    renderThumbs();
                    refreshSendState();
                } catch (err) {
                    console.warn('[moments] 图片处理失败', err);
                }
            }
        });

        document.getElementById('mm-thumbs').addEventListener('click', (e) => {
            const btn = e.target.closest('[data-thumb]');
            if (!btn) return;
            draftImages.splice(Number(btn.dataset.thumb), 1);
            renderThumbs();
            refreshSendState();
        });

        document.getElementById('mm-send').addEventListener('click', publish);

        document.getElementById('mm-vis').addEventListener('change', function () {
            const to = document.getElementById('mm-vis-to');
            if (to) to.hidden = this.value !== 'only';
        });

        document.getElementById('mm-list').addEventListener('click', async (e) => {
            const delBtn = e.target.closest('[data-del]');
            if (delBtn) {
                const id = delBtn.dataset.del;
                if (!confirm('确定删除这条动态？')) return;
                moments = moments.filter(m => m.id !== id);
                await persist();
                renderList();
                return;
            }
            const cBtn = e.target.closest('[data-comment]');
            const cHit = e.target.closest('.mm-comment[data-reply]');
            if (!cBtn && !cHit) return;
            const holder = (cBtn || cHit).closest('.mm-item');
            const item = holder ? moments.find(m => m.id === holder.dataset.id) : null;
            if (!item) return;
            const box = (cBtn || cHit).closest('.mm-comments');
            if (!box) return;
            const openRow = box.querySelector('.mm-cinput-row');
            if (openRow) { openRow.querySelector('.mm-cinput').focus(); return; }
            /* 点谁的留言就回谁：输入框里写明称呼 */
            const replyTo = cHit ? (cHit.dataset.reply || '') : '';
            const replySid = cHit ? (cHit.dataset.rsid || '') : '';
            const replyCid = cHit ? (cHit.dataset.cid || '') : '';
            box.querySelectorAll('.mm-comment.is-target').forEach(n => n.classList.remove('is-target'));
            if (cHit) cHit.classList.add('is-target');
            const row = document.createElement('div');
            row.className = 'mm-cinput-row';
            row.innerHTML = `<input class="mm-cinput" type="text" maxlength="80" placeholder="${replyTo ? '回复 ' + esc(replyTo) + '…' : '留一句…'}">
                <button class="mm-csend">发送</button>`;
            box.insertBefore(row, box.querySelector('.mm-comment-bar'));
            const inp = row.querySelector('.mm-cinput');
            inp.focus();
            const commit = async () => {
                const text = (inp.value || '').trim();
                if (!text) { row.remove(); return; }
                if (!Array.isArray(item.comments)) item.comments = [];
                item.comments.push({
                    id: 'c' + Date.now().toString(36),
                    author: 'me',
                    name: myLabel(),
                    text,
                    replyTo: replyTo,
                    replyToCid: replyCid,
                    time: new Date().toISOString()
                });
                await persist();
                renderList();
                schedulePartnerReply(item.id, replySid);
            };
            row.querySelector('.mm-csend').addEventListener('click', commit);
            inp.addEventListener('keydown', (ev) => {
                if (ev.key === 'Enter') { ev.preventDefault(); commit(); }
                if (ev.key === 'Escape') row.remove();
            });
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && sheet && !sheet.classList.contains('mm-hidden')) close();
        });
    }

    async function publish() {
        const input = document.getElementById('mm-input');
        const text = (input.value || '').trim();
        if (!text && !draftImages.length) return;

        const visSel = document.getElementById('mm-vis');
        const visToSel = document.getElementById('mm-vis-to');
        let vis = visSel ? visSel.value : 'public';
        if (['public', 'only', 'self'].indexOf(vis) < 0) vis = 'public';
        let visTo = null;
        if (vis === 'only') {
            const sid = visToSel ? visToSel.value : '';
            const opt = visToSel && sid ? visToSel.querySelector(`option[value="${esc(sid)}"]`) : null;
            const name = opt ? opt.textContent.trim() : '';
            if (!sid) { vis = 'public'; }
            else { visTo = { sid, name }; }
        }

        const item = {
            id: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
            author: 'me',
            name: myLabel(),
            text,
            images: draftImages.slice(),
            comments: [],
            vis,
            visTo,
            time: new Date().toISOString()
        };
        moments.unshift(item);

        input.value = '';
        input.style.height = 'auto';
        draftImages = [];
        if (visSel) visSel.value = 'public';
        if (visToSel) { visToSel.hidden = true; }
        renderThumbs();
        renderList();
        refreshSendState();
        document.getElementById('mm-list').scrollTop = 0;

        await persist();
        showNotification('已发布', 'success', 1600);

        // 我发的动态，TA 有概率过一会儿来留言；仅自己可见的不召唤
        if (item.author === 'me' && item.vis !== 'self') schedulePartnerReply(item.id);
    }

    /* ---------- 梦角自己的动静 ---------- */
    /* 他的朋友圈只用自己的字卡：库里没有就不发，不用系统自带的句子凑 */
    const TA_POST_FALLBACK = [];
    const TA_REPLY_FALLBACK = [];

    let aiStarted = false;
    let autoPosted = 0;
    let lastAutoAt = 0;
    const AI_POST_CD = 25 * 60 * 1000;   // 自动发动态的最小间隔
    const AI_POST_MAX = 3;               // 一次打开页面最多自动发几条

    function cardLine(maxLen, fallback) {
        try {
            /* 朋友圈正文不砍句：字卡多长就发多长 */
            if (typeof window.pickCardLine === 'function') {
                const t = window.pickCardLine(maxLen == null ? 0 : maxLen, fallback);
                if (t) return t;
            }
        } catch (e) { }
        return (Array.isArray(fallback) && fallback.length)
            ? fallback[Math.floor(Math.random() * fallback.length)]
            : '';
    }

    /* 这位梦角说一句：只抽他自己的字卡库，不用别人的卡 */
    async function cardLineFor(sid, maxLen, fallback) {
        if (sid && window.CardPool && typeof window.CardPool.pickFor === 'function') {
            try {
                const t = await window.CardPool.pickFor(sid, maxLen || 48, fallback);
                if (t) return t;
            } catch (e) { }
        }
        return cardLine(maxLen, fallback);
    }

    function taNewId(prefix) {
        return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    }

    function repaintIfOpen() {
        const isOpen = sheet && !sheet.classList.contains('mm-hidden');
        if (isOpen) renderList();
    }

    async function taPost(char) {
        await load();
        const c = char || charOf(null);
        const text = await cardLineFor(c.id || '', 52, TA_POST_FALLBACK);
        /* 梦角也会从自己相册挑张照片发圈：约四成概率带图，相册空就不带 */
        let photo = null;
        if (Math.random() < 0.45) {
            try {
                if (window.HisPhone && typeof window.HisPhone.randomPhoto === 'function') {
                    photo = window.HisPhone.randomPhoto();
                }
            } catch (e) { photo = null; }
        }
        const photos = (photo && photo.src) ? [photo.src] : [];
        if (!text && !photos.length) return;
        const mid = taNewId('m');
        /* 对方发圈：大多公开，小概率仅你（我）可见 */
        const onlyMe = Math.random() < 0.3;
        moments.unshift({
            id: mid,
            author: 'ta',
            sid: c.id || '',
            name: c.name || '',
            avatar: c.avatar || '',
            text,
            images: photos,
            comments: [],
            vis: onlyMe ? 'only' : 'public',
            visTo: onlyMe ? { side: 'me', name: myLabel() } : null,
            time: new Date().toISOString()
        });
        autoPosted++;
        lastAutoAt = Date.now();
        await persist();
        repaintIfOpen();
        try { showNotification(`「${c.name}」发了一条朋友圈`, 'success', 2600); } catch (e) { }
        /* 梦角只跟我说话，别人发的帖底下不搭话 */
    }

    /* 某个角色来留一句：只回我，绝不接别的梦角的话 */
    async function taComment(momentId, char, forceSid) {
        await load();
        const item = moments.find(m => m.id === momentId);
        if (!item) return false;
        /* 仅自己可见的动态，别人不留言 */
        if (item.vis === 'self') return false;
        if (!Array.isArray(item.comments)) item.comments = [];

        const last = lastComment(item);

        /* 轮次必须在我这儿：我发了帖还没人说话，或者最后一句是我说的。
           梦角发的帖没人说话、最后一句是梦角，都直接不接 */
        const mineTurn = last ? last.author === 'me' : item.author === 'me';
        if (!mineTurn) return false;

        /* 没指定谁说话：挑一个不是发帖本人的梦角，免得自己给自己留言 */
        let c = char;
        if (!c) {
            const ex = [];
            if (item.author === 'ta' && item.sid) ex.push(item.sid);
            c = otherChar(await peerList(), ex) || charOf(item);
        }
        /* 同一个角色不连着说两句（被点名回复时例外） */
        if (!forceSid && last && last.author === 'ta' && (last.sid || '') === (c.id || '')) return false;

        const replyTo = last ? (last.author === 'me' ? myLabel() : '') : '';

        const text = await cardLineFor(c.id || '', 44, TA_REPLY_FALLBACK);

        item.comments.push({
            id: taNewId('c'),
            author: 'ta',
            sid: c.id || '',
            name: c.name || '',
            text,
            replyTo: (replyTo && replyTo !== c.name) ? replyTo : '',
            time: new Date().toISOString()
        });
        await persist();
        repaintIfOpen();
        try {
            if (replyTo && replyTo !== c.name) {
                showNotification(`「${c.name}」回复了「${replyTo}」`, 'success', 2800);
            } else {
                const brief = String(item.text || '').slice(0, 10);
                showNotification(`「${c.name}」留言了${brief ? '：' + brief + '…' : ''}`, 'success', 2800);
            }
        } catch (e) { }
        return true;
    }

    function schedulePartnerReply(momentId, preferSid) {
        // 同一条动态短时间只排一次
        if (!window.__mmReplyTimers) window.__mmReplyTimers = {};
        if (window.__mmReplyTimers[momentId]) return;
        if (Math.random() > (typeof window.prob === 'function' ? window.prob('momentsReply', 0.55) : 0.55)) return;
        const delay = 45000 + Math.random() * 135000;
        window.__mmReplyTimers[momentId] = true;
        setTimeout(() => {
            delete window.__mmReplyTimers[momentId];
            let c = null;
            try {
                /* 点名回了谁，就由谁来接话；没点名就随便一个别的梦角 */
                if (preferSid) c = CxShared.byId(preferSid);
                if (!c) c = CxShared.pickOther([]) || CxShared.current();
            } catch (e) { }
            taComment(momentId, c, preferSid).catch(() => { });
        }, delay);
    }

    /* 轮次在我这儿才算有话可说：我发的帖还没人说话，或最后一句是我说的 */
    function needsReply(m) {
        if (m.vis === 'self') return false;
        const last = lastComment(m);
        if (!last) return m.author === 'me';
        return last.author === 'me';
    }

    function notifyVisChange(name, to) {
        try {
            if (to === 'public') showNotification(`「${name}」把你这条朋友圈改成了公开可见`, 'success', 3000);
            else showNotification(`「${name}」把这条朋友圈改成了仅他可见`, 'success', 3000);
        } catch (e) { }
    }

    /* 梦角调整我发的动态可见范围：
       1. 仅自己可见 → 有概率改成公开，或改成仅他可见；
       2. 仅某梦角可见 → 其他梦角有概率改成仅自己可见。
       改完即解锁留言。 */
    async function taAdjustVis(pool) {
        await load();
        const chance = typeof window.prob === 'function' ? window.prob('momentsAdjustVis', 0.12) : 0.12;
        if (Math.random() >= chance) return;

        const selfCand = moments.filter(m => m.author === 'me' && m.vis === 'self');
        const onlyCand = moments.filter(m => m.author === 'me' && m.vis === 'only' && m.visTo && m.visTo.sid);
        if (!selfCand.length && !onlyCand.length) return;

        let target = null;
        let mode = '';
        if (selfCand.length && (!onlyCand.length || Math.random() < 0.6)) {
            target = selfCand[Math.floor(Math.random() * selfCand.length)];
            mode = 'self';
        } else if (onlyCand.length) {
            target = onlyCand[Math.floor(Math.random() * onlyCand.length)];
            mode = 'only';
        }
        if (!target) return;

        if (mode === 'self') {
            let c = otherChar(pool, []) || charOf(target);
            if (!c) return;
            if (!c.id) { try { c.id = CxShared.sid(); } catch (e) { } }
            if (!c.id) return;
            const goPublic = Math.random() < 0.5;
            if (goPublic) {
                target.vis = 'public';
                target.visTo = null;
                notifyVisChange(c.name || '', 'public');
            } else {
                target.vis = 'only';
                target.visTo = { sid: c.id, name: c.name || '' };
                notifyVisChange(c.name || '', 'only');
            }
        } else {
            const curSid = target.visTo.sid;
            const others = (pool || []).filter(p => p && p.id && p.id !== curSid);
            if (!others.length) return;
            const c = others[Math.floor(Math.random() * others.length)];
            target.visTo = { sid: c.id, name: c.name || '' };
            notifyVisChange(c.name || '', 'only');
        }

        await persist();
        repaintIfOpen();
        /* 解锁后若轮次在我这儿，安排一次留言 */
        if (needsReply(target)) schedulePartnerReply(target.id);
    }

    async function aiTick() {
        let pool = [];
        try { pool = await CxShared.peers(); } catch (e) { }
        pool = (pool || []).filter(Boolean);
        if (!pool.length) return;

        // 一、随便哪个梦角发一条
        if (autoPosted < AI_POST_MAX && Date.now() - lastAutoAt > AI_POST_CD && Math.random() < (typeof window.prob === 'function' ? window.prob('momentsPost', 0.18) : 0.18)) {
            const c = pool[Math.floor(Math.random() * pool.length)];
            taPost(c).catch(() => { });
            return;
        }
        // 二、挑一条「轮到我」的动态，找个梦角回我；梦角之间不接话
        if (Math.random() < (typeof window.prob === 'function' ? window.prob('momentsCatch', 0.16) : 0.16)) {
            const cand = moments.filter(needsReply).slice(0, 8);
            if (!cand.length) return;
            const pick = cand[Math.floor(Math.random() * cand.length)];
            const last = lastComment(pick);
            const lastSid = last ? (last.author === 'ta' ? (last.sid || '') : 'me') : '';
            const speakers = pool.filter(p => p.id !== lastSid);
            if (!speakers.length) return;
            const c = speakers[Math.floor(Math.random() * speakers.length)];
            taComment(pick.id, c).catch(() => { });
        }
        // 三、梦角有概率调整我动态的可见范围（仅自己 → 公开/仅他；仅某梦角 → 换别的梦角）
        taAdjustVis(pool).catch(() => { });
    }

    function startAi() {
        if (aiStarted) return;
        aiStarted = true;
        setInterval(() => {
            try { aiTick(); } catch (e) { }
        }, 60000);
        // 打开页面 90 秒后先给一次机会
        setTimeout(() => { try { aiTick(); } catch (e) { } }, 90000);
    }

    /* ---------- 开关 ---------- */
    async function open() {
        buildSheet();
        bindOnce();
        bindCover();
        /* 先把所有梦角的名字和头像拿回来，列表里才认得出是谁发的 */
        try { if (window.CxShared) await CxShared.peers(); } catch (e) { }
        await fillVisToOptions();
        await load();
        paintCover();
        renderList();
        loadAvatars();
        renderThumbs();
        refreshSendState();
        sheet.classList.remove('mm-hidden');
        startAi();
        setTimeout(() => {
            const input = document.getElementById('mm-input');
            if (input && window.innerWidth > 700) input.focus();
        }, 320);
    }

    function close() {
        if (!sheet) return;
        sheet.classList.add('mm-hidden');
    }

    window.openMoments = open;
    window.closeMoments = close;
    // 朋友圈是公共的：切会话时不丢内容，只把草稿和身份收回来，重新读一遍再画
    window.reloadMomentsForSession = function () {
        draftImages = [];
        loaded = false;
        draftAuthor = 'me';
        const list = document.getElementById('mm-list');
        if (list) list.innerHTML = '';
        const isOpen = sheet && !sheet.classList.contains('mm-hidden');
        if (isOpen) {
            load().then(() => {
                paintCover();
                renderList();
                renderThumbs();
                refreshSendState();
            }).catch(() => { });
        }
    };
    window.MomentsFeature = {
        open,
        close,
        refresh: () => { paintCover(); renderList(); },
        taPost,
        taComment,
        taAdjustVis,
        startAi
    };
})();
