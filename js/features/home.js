/**
 * home.js —— 主页（手机主屏）
 * 顶部：双方头像 + 在一起的天数（可点击设置起始日）
 * 下方：聊天 / 信箱 / 朋友圈 / 日历 / 纪念日 / 占卜 / 收藏
 *
 * 设计原则：不重写已有功能，直接触发项目原有的隐藏入口按钮，
 * 这样保持与原站逻辑完全一致。
 */
(function () {
    'use strict';

    const STORE_KEY = 'home_togetherDate';

    const PER_PAGE = 8;

    const APPS = [
        { key: 'chat', icon: 'fa-comment-dots', label: '聊天', action: () => openChatList() },
        { key: 'profile', icon: 'fa-id-card', label: '他的档案', action: () => personGate('profile', () => openPartnerProfile()) },
        { key: 'hisphone', icon: 'fa-mobile-screen-button', label: '他的手机', action: () => personGate('hisphone', () => openHisPhone()) },
        { key: 'envelope', icon: 'fa-envelope-open-text', label: '信箱', action: () => triggerLegacy('envelope-function') },
        { key: 'moments', icon: 'fa-camera-retro', label: '朋友圈', action: () => openMoments() },
        { key: 'music', icon: 'fa-music', label: '音乐', action: () => openMusicRoom() },
        { key: 'novel', icon: 'fa-book-open-reader', label: '小说', action: () => openNovelRoom() },
        { key: 'game', icon: 'fa-gamepad', label: '游戏', action: () => openGameRoom() },
        { key: 'calendar', icon: 'fa-calendar-days', label: '日历', action: () => triggerLegacy('mood-function') },
        { key: 'farm', icon: 'fa-tractor', label: '农场', action: () => personGate('farm', () => openFarm()) },
        { key: 'shop', icon: 'fa-store', label: '商城', action: () => openShop() },
        { key: 'mailbox', icon: 'fa-at', label: '留言', action: () => openMailbox() },
        { key: 'treasure', icon: 'fa-gem', label: '宝贝', action: () => openTreasure() },
        { key: 'favorites', icon: 'fa-bookmark', label: '收藏', action: () => openFavorites() },
        { key: 'replylib', icon: 'fa-comments', label: '回复库', action: () => openReplyLibrary() },
        { key: 'ledger', icon: 'fa-wallet', label: '记账', action: () => openTool('openLedger') },
        { key: 'period', icon: 'fa-droplet', label: '经期', action: () => openTool('openPeriod') },
        { key: 'survey', icon: 'fa-clipboard-list', label: '问卷', action: () => openSurvey() },
        { key: 'typewriter', icon: 'fa-keyboard', label: '打字机', action: () => openTypewriter() },
        { key: 'word', icon: 'fa-book-open', label: '单词', action: () => openWord() },
        { key: 'fish', icon: 'fa-mug-hot', label: '摸鱼', action: () => personGate('fish', () => openHisApp('fish')) },
        { key: 'prob', icon: 'fa-sliders', label: '概率', action: () => openHisApp('prob') },
        { key: 'timegap', icon: 'fa-clock', label: '时差', action: () => openTimeGap() },
        { key: 'weather', icon: 'fa-cloud-sun', label: '他的天气', action: () => personGate('weather', () => openWeather()) },
        { key: 'backup', icon: 'fa-cloud-arrow-down', label: '导出数据', action: () => openBackupAll() }
    ];

    /* 群里没有「他」：先选一个人，农场 / 他的手机 / 档案都算在这个人身上 */
    async function personGate(key, fn) {
        if (!(window.cxIsGroup && window.cxIsGroup())) { fn(); return; }
        let mem = (window.cxFocusMember && window.cxFocusMember()) || null;
        if (!mem) {
            mem = await window.cxPickMember('这是对谁的？', '群只是一个地方，这些要落到具体的某个人身上');
            if (!mem) return;
            try { renderHero(); } catch (e) { }
        }
        fn();
    }

    /* 主页显示谁：跟聊天对象分开存，切主页不动聊天 */
    /* 群是场合不是人：群名一律不能当梦角。历史数据里可能存过群名，这里顺手清掉 */
    function isGroupSid(sid) {
        if (!sid) return false;
        try {
            const gids = (window.CxShared && typeof CxShared.groupIds === 'function') ? CxShared.groupIds() : [];
            if (gids.indexOf(sid) >= 0) return true;
        } catch (e) { }
        return false;
    }

    function readHomeOwner() {
        try {
            const raw = localStorage.getItem('cxHomeOwner');
            if (!raw) return null;
            const o = JSON.parse(raw);
            if (!o || !o.name) return null;
            if (isGroupSid(o.sid)) {
                try { localStorage.removeItem('cxHomeOwner'); } catch (e) { }
                return null;
            }
            return o;
        } catch (e) { return null; }
    }

    /* 头像存在 <前缀><sid>_partnerAvatar 里，不在 chatSettings 里；
       当前这个会话还可能只在内存的 settings 里，没落盘 */
    async function partnerAvatarOf(sid) {
        if (!sid) return '';
        try {
            if (typeof SESSION_ID !== 'undefined' && sid === SESSION_ID
                && typeof settings !== 'undefined' && settings && settings.partnerAvatar) {
                return settings.partnerAvatar;
            }
        } catch (e) { }
        const PFX = window.APP_PREFIX || 'CHAT_APP_V3_';
        try {
            const av = await localforage.getItem(PFX + sid + '_partnerAvatar');
            if (av) return av;
        } catch (e) { }
        try {
            const st = await localforage.getItem(PFX + sid + '_chatSettings');
            return (st && st.partnerAvatar) || '';
        } catch (e) { return ''; }
    }

    /* 切完发现手里没头像，就去库里补一次，补到了再画一遍 */
    let ownerAvatarTrying = '';
    let ownerAvatarLastTry = 0;
    function healOwnerAvatar() {
        const o = readHomeOwner();
        if (!o || o.avatar || !o.sid) return;
        if (ownerAvatarTrying === o.sid) return;
        if (Date.now() - ownerAvatarLastTry < 8000) return;
        ownerAvatarLastTry = Date.now();
        ownerAvatarTrying = o.sid;
        partnerAvatarOf(o.sid).then(av => {
            ownerAvatarTrying = '';
            if (!av) return;
            const cur = readHomeOwner();
            if (!cur || cur.sid !== o.sid || cur.avatar) return;
            cur.avatar = av;
            try { localStorage.setItem('cxHomeOwner', JSON.stringify(cur)); } catch (e) { }
            try { renderHero(); } catch (e) { }
        }).catch(() => { ownerAvatarTrying = ''; });
    }

    function setHomeOwner(o, opt) {
        const silent = !!(opt && opt.silent);
        /* 群是场合不是人：绝不把群名放到主页上当梦角 */
        if (o && isGroupSid(o.sid)) {
            if (!silent && typeof window.showNotification === 'function') {
                window.showNotification('群是一个场合，不是梦角。要换成群里的人，请选具体成员。', 'warning', 2600);
            }
            return;
        }
        try {
            if (!o || !o.name) localStorage.removeItem('cxHomeOwner');
            else localStorage.setItem('cxHomeOwner', JSON.stringify({ sid: o.sid || '', name: o.name, avatar: o.avatar || '' }));
        } catch (e) { }
        if (o && o.name && !o.avatar && o.sid) healOwnerAvatar();
        /* 换人了，天数得重新按这个人取一遍：先重画（头像名字立刻换），再补上他的起始日 */
        try { renderHero(); } catch (e) { }
        loadDate().then(() => { try { renderHero(); } catch (e) { } }).catch(() => { });
        /* 主页上所有跟人有关的东西一起换：名字、照片、工作、档案、手机、宝贝、摸鱼、时差、天气 */
        try { renderGrid(); } catch (e) { }
        try { if (typeof refreshWidgets === 'function') refreshWidgets(); } catch (e) { }
        try { if (document.getElementById('cxw-card')) renderWeather(); } catch (e) { }
        if (!silent && typeof window.showNotification === 'function') {
            window.showNotification(o && o.name ? `主页已换成「${o.name}」` : '主页已复位', 'success', 1800);
        }
    }

    /* 换聊天对象（会话真的换了）时，主页跟着换成这个人：
       这样切到 B 就不会还挂着 A 的名字和 A 的天数。
       只有在本会话里用右上角三条杠主动选过的人，才不会被覆盖；
       一旦换了会话，这个「手动」标记就作废，按新会话的人来。 */
    const OWNER_MANUAL_FLAG = 'cxHomeOwnerManual';

    function setOwnerManual() {
        try { localStorage.setItem(OWNER_MANUAL_FLAG, '1'); } catch (e) { }
    }

    function clearOwnerManual() {
        try { localStorage.removeItem(OWNER_MANUAL_FLAG); } catch (e) { }
    }

    function syncOwnerToSession() {
        try {
            const cur = (typeof SESSION_ID !== 'undefined' && SESSION_ID) ? SESSION_ID : '';
            if (!cur) return;
            if (localStorage.getItem(OWNER_MANUAL_FLAG)) return;
            if (window.cxIsGroup && window.cxIsGroup()) return;
            const o = readHomeOwner();
            if (o && o.sid === cur) return;
            const nm = (typeof settings !== 'undefined' && settings.partnerName) || '';
            if (!nm) return;
            setHomeOwner({ sid: cur, name: nm, avatar: (settings && settings.partnerAvatar) || '' }, { silent: true });
        } catch (e) { }
    }

    /* 第一次进来：把当前这个人固定成主页的人，之后聊天怎么切主页都不动 */
    function ensureHomeOwner() {
        if (readHomeOwner()) return;
        try {
            if (window.cxIsGroup && window.cxIsGroup()) return;
        } catch (e) { }
        const nm = (typeof settings !== 'undefined' && settings.partnerName) || '';
        if (!nm) return;
        try {
            localStorage.setItem('cxHomeOwner', JSON.stringify({
                sid: (typeof SESSION_ID !== 'undefined') ? SESSION_ID : '',
                name: nm,
                avatar: (settings && settings.partnerAvatar) || ''
            }));
        } catch (e) { }
    }

    /* 右上角三条杠：只换主页是谁，不切聊天对象 */
    async function openSwitchMenu() {
        const PFX = window.APP_PREFIX || 'CHAT_APP_V3_';
        let list = [];
        try { list = (await localforage.getItem(PFX + 'sessionList')) || []; } catch (e) { list = []; }
        const members = (window.cxGroupMembers && window.cxGroupMembers()) || [];
        const ownerNow = readHomeOwner();
        const curOwnerSid = ownerNow ? ownerNow.sid : '';
        const memberSids = members.map(m => m.sid);

        const rows = [];

        for (const m of members) {
            const av = (m.avatar || '') || await partnerAvatarOf(m.sid);
            rows.push('<button data-own="1" data-sid="' + esc(m.sid) + '" data-name="' + esc(m.name) + '" data-avatar="' + esc(av) + '" class="hs-sw-row' + (m.sid === curOwnerSid ? ' is-on' : '') + '">'
                + (av ? '<img class="hs-sw-av" src="' + esc(av) + '" alt="">' : '<span class="hs-sw-ph"><i class="fas fa-user"></i></span>')
                + '<b>' + esc(m.name) + '</b>'
                + (m.sid === curOwnerSid ? '<i class="fas fa-check hs-sw-ok"></i>' : '')
                + '</button>');
        }

        for (const s of list) {
            if (!s || !s.id) continue;
            /* 群是场合不是人：群会话不进这个列表，群名绝不出现在主页上当梦角 */
            if (s.type === 'group') continue;
            if (memberSids.indexOf(s.id) >= 0) continue;
            let st = null;
            try { st = await localforage.getItem(PFX + s.id + '_chatSettings'); } catch (e) { st = null; }
            const nm = (st && st.partnerName) || s.name || '未命名';
            const av = await partnerAvatarOf(s.id);
            rows.push('<button data-own="1" data-sid="' + esc(s.id) + '" data-name="' + esc(nm) + '" data-avatar="' + esc(av) + '" class="hs-sw-row' + (s.id === curOwnerSid ? ' is-on' : '') + '">'
                + (av ? '<img class="hs-sw-av" src="' + esc(av) + '" alt="">' : '<span class="hs-sw-ph"><i class="fas fa-user"></i></span>')
                + '<b>' + esc(nm) + '</b>'
                + (s.id === curOwnerSid ? '<i class="fas fa-check hs-sw-ok"></i>' : '')
                + '</button>');
        }

        const ov = document.createElement('div');
        ov.id = 'hs-sw-modal';
        ov.innerHTML = '<div class="hs-sw-panel">'
            + '<div class="hs-sw-title">主页显示谁</div>'
            + '<div class="hs-sw-sub">只换主页上的人，聊天对象不动，也不用重新加载。</div>'
            + rows.join('')
            + '<button id="hs-sw-cancel" class="hs-sw-cancel">关闭</button>'
            + '</div>';
        document.body.appendChild(ov);

        function close() { try { ov.remove(); } catch (e) { } }
        ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
        ov.querySelector('#hs-sw-cancel').onclick = close;
        Array.prototype.forEach.call(ov.querySelectorAll('[data-own]'), function (b) {
            b.onclick = function () {
                if (b.dataset.own === 'cur') { clearOwnerManual(); setHomeOwner(null); }
                else { setOwnerManual(); setHomeOwner({ sid: b.dataset.sid || '', name: b.dataset.name || '', avatar: b.dataset.avatar || '' }); }
                close();
            };
        });
    }

    const QUOTES = [
        '把日子过成信，一封一封寄给你。',
        '所有的等待，最后都会有回音。',
        '今天也想把最好的天气留给你。',
        '人间忽晚，山河已秋，还好你在。',
        '我们有的不多，但有彼此的全部。',
        '想说很多话，最后只剩一句：在。',
        '世界很吵，你在就很安静。',
        '愿我们的故事，长到写不完。'
    ];

    let togetherDate = '';
    let icons = {};
    let iconTarget = null;
    let screen = null;
    let dateModal = null;
    let nameModal = null;
    let iconModal = null;
    let bgModal = null;
    let bg = '';
    let bgPressTimer = null;
    let bgPressStart = null;
    let bgPressFired = false;
    let built = false;

    function pad(n) { return String(n).padStart(2, '0'); }

    function esc(str) {
        return String(str == null ? '' : str).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[c]);
    }

    /* 主页外观是这台设备的，不跟人走：换梦角只该换名字和照片 */
    function sharedKey(name) {
        try { if (window.CxShared && typeof CxShared.adopt === 'function') return CxShared.adopt(name); } catch (e) { }
        return (window.APP_PREFIX || 'CHAT_APP_V3_') + 'SHARED_' + name;
    }

    /* 起始日属于「这一对」：每人各存各的，换梦角天数才会跟着变。
       这里不能用 core 里那个 getStorageKey——它在闭包里，外面的文件拿不到，
       以前一取就报错退回到「全站同一个键」，所以换人永远不变。
       也不能用 SESSION_ID：主页显示谁跟聊天对象是分开的，换主页人时 SESSION_ID 不动，
       所以天数一直卡在同一个数上。这里一律按「主页上这个人」来存。 */
    function ownerSid() {
        try {
            const o = readHomeOwner();
            if (o && o.sid) return o.sid;
        } catch (e) { }
        return (typeof SESSION_ID !== 'undefined' && SESSION_ID) ? SESSION_ID : 'noSid';
    }

    function storageKey(sidIn) {
        const pfx = window.APP_PREFIX || 'CHAT_APP_V3_';
        const sid = sidIn || ownerSid();
        return pfx + sid + '_home_togetherDate';
    }

    function sidHash(s) {
        let h = 0;
        s = String(s || '');
        for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
        return h;
    }

    /* 同一天建的一批角色，起始日会撞在一起、天数一模一样。
       给每个人一个固定的偏移（按 sid 算，永远不变），天数就各是各的。 */
    function sidShiftDays(sid) {
        return sidHash(sid) % 31;
    }

    function shiftDay(iso, days) {
        if (!iso || !days) return iso;
        const d = new Date(iso + 'T00:00:00');
        if (isNaN(d.getTime())) return iso;
        d.setDate(d.getDate() - days);
        return isoDay(d.getTime());
    }

    function isoDay(ts) {
        const d = new Date(ts);
        if (isNaN(d.getTime())) return '';
        return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    }

    /* 这个会话是哪天建的：没设过起始日的人，就用建会话那天当第一天 */
    async function sessionStartDay(sidIn) {
        const sid = sidIn || ownerSid();
        try {
            const list = (await localforage.getItem((window.APP_PREFIX || 'CHAT_APP_V3_') + 'sessionList')) || [];
            const me = list.find(s => s && s.id === sid);
            if (me && me.createdAt) return isoDay(me.createdAt);
        } catch (e) { }
        return '';
    }

    async function loadDate() {
        const sid = ownerSid();
        /* 换人时先清掉上一个人的日期，免得他没设过日期却顶着别人的天数 */
        togetherDate = '';
        try {
            const v = await localforage.getItem(storageKey(sid));
            if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) { togetherDate = v; return; }
        } catch (e) {
            console.warn('[home] 读取起始日失败', e);
        }
        /* 老数据只有一份共用日期：只给第一个进来的人继承，其他人各自按建会话那天算 */
        try {
            const flag = (window.APP_PREFIX || 'CHAT_APP_V3_') + 'SHARED_togetherSplit2';
            if (!localStorage.getItem(flag)) {
                let legacy = '';
                try { if (window.CxShared && CxShared.adoptLA) await CxShared.adoptLA(STORE_KEY); } catch (e) { }
                try { legacy = (await localforage.getItem(sharedKey(STORE_KEY))) || ''; } catch (e) { }
                /* 上一版误写到共用常量键上的那份也认回来 */
                try {
                    if (!legacy) legacy = (await localforage.getItem((window.APP_PREFIX || 'CHAT_APP_V3_') + STORE_KEY)) || '';
                } catch (e) { }
                localStorage.setItem(flag, '1');
                if (typeof legacy === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(legacy)) {
                    togetherDate = legacy;
                    try { await localforage.setItem(storageKey(sid), legacy); } catch (e) { }
                    return;
                }
            }
        } catch (e) { }
        try {
            const d = await sessionStartDay(sid);
            if (d) {
                /* 每人一个固定错开，避免同天建的一批角色天数全都一样 */
                togetherDate = shiftDay(d, sidShiftDays(sid));
                try { await localforage.setItem(storageKey(sid), togetherDate); } catch (e) { }
            }
        } catch (e) { }
    }

    async function saveDate(v) {
        togetherDate = v;
        try {
            await localforage.setItem(storageKey(), v);
        } catch (e) {
            console.warn('[home] 保存起始日失败', e);
        }
    }

    /* ---------------- 自定义图标 ---------------- */
    function iconsKey() {
        return sharedKey('homeIcons');
    }

    function loadIcons() {
        try {
            const raw = localStorage.getItem(iconsKey());
            icons = raw ? JSON.parse(raw) : {};
            if (!icons || typeof icons !== 'object') icons = {};
        } catch (e) {
            icons = {};
        }
    }

    function saveIcons() {
        try {
            localStorage.setItem(iconsKey(), JSON.stringify(icons));
            return true;
        } catch (e) {
            console.warn('[home] 保存图标失败', e);
            showNotification('图标没存下，换张小一点的图片试试', 'warning', 2600);
            return false;
        }
    }

    function compressToIcon(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (e) => {
                const img = new Image();
                img.onload = () => {
                    const size = 200;
                    const canvas = document.createElement('canvas');
                    canvas.width = size;
                    canvas.height = size;
                    const ctx = canvas.getContext('2d');
                    const side = Math.min(img.width, img.height);
                    const sx = (img.width - side) / 2;
                    const sy = (img.height - side) / 2;
                    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
                    try {
                        resolve(canvas.toDataURL('image/jpeg', 0.86));
                    } catch (err) {
                        resolve(e.target.result);
                    }
                };
                img.onerror = () => resolve(e.target.result);
                img.src = e.target.result;
            };
            reader.onerror = reject;
            reader.readAsDataURL(file);
        });
    }

    /* ---------------- 主页背景 ---------------- */
    function bgKey() {
        return sharedKey('homeBg');
    }

    function loadBg() {
        try {
            const raw = localStorage.getItem(bgKey());
            bg = (typeof raw === 'string' && raw.indexOf('data:image') === 0) ? raw : '';
        } catch (e) {
            bg = '';
        }
        /* 大图可能被放进了 IndexedDB：先拿小图占位，再异步换成大图 */
        try {
            if (typeof localforage !== 'undefined') {
                (async function () {
                    try {
                        /* 共享键里没有就先去老会话键里搬一张（换过人的背景不会丢） */
                        if (window.CxShared && CxShared.adoptLA) await CxShared.adoptLA('homeBg_big');
                    } catch (e) { }
                    localforage.getItem(bgKey() + '_big').then((v) => {
                        if (typeof v === 'string' && v.indexOf('data:image') === 0 && v !== bg) {
                            bg = v;
                            applyBg();
                        }
                    }).catch(() => { });
                })();
            }
        } catch (e) { }
    }

    function applyBg() {
        if (!screen) return;
        if (bg) {
            screen.style.backgroundImage = `url("${bg}")`;
            screen.style.backgroundSize = 'cover';
            screen.style.backgroundPosition = 'center center';
            screen.style.backgroundRepeat = 'no-repeat';
            screen.classList.add('hs-has-bg');
        } else {
            screen.style.backgroundImage = '';
            screen.classList.remove('hs-has-bg');
        }
    }

    /* ---------- 图片先压到存得下，再谈「太大」 ---------- */
    /* 从大到小逐档试：宽 1080→340，质量 .80→.46 */
    const BG_LADDER = [
        [1080, 0.80], [900, 0.72], [768, 0.66],
        [640, 0.60], [540, 0.55], [440, 0.50], [340, 0.46],
        [300, 0.44], [260, 0.42], [220, 0.40]
    ];

    function readImageFile(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onerror = () => reject(new Error('read'));
            reader.onload = (e) => {
                const img = new Image();
                img.onerror = () => reject(new Error('decode'));
                img.onload = () => resolve(img);
                img.src = e.target.result;
            };
            reader.readAsDataURL(file);
        });
    }

    function encodeJpeg(img, maxW, q) {
        const scale = Math.min(1, maxW / (img.width || maxW));
        const w = Math.max(1, Math.round((img.width || maxW) * scale));
        const h = Math.max(1, Math.round((img.height || maxW) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        return canvas.toDataURL('image/jpeg', q);
    }

    /* 一直往下压，直到 localStorage 收得下；一档都收不下就返回 '' */
    function fitIntoLocal(img, key) {
        for (let i = 0; i < BG_LADDER.length; i++) {
            let data = '';
            try { data = encodeJpeg(img, BG_LADDER[i][0], BG_LADDER[i][1]); } catch (e) { continue; }
            if (!data) continue;
            try {
                localStorage.setItem(key, data);
                return data;
            } catch (e) { /* 这一档还是大，继续 */ }
        }
        return '';
    }

    /* localStorage 实在满了：把这张图放进 IndexedDB，不吃那 5MB */
    function saveBigImage(key, data) {
        try {
            if (typeof localforage === 'undefined') return Promise.resolve(false);
            return localforage.setItem(key, data).then(() => true).catch(() => false);
        } catch (e) { return Promise.resolve(false); }
    }

    function readFileAsDataURL(file) {
        return new Promise((resolve) => {
            try {
                const reader = new FileReader();
                reader.onerror = () => resolve('');
                reader.onload = (e) => resolve(String(e.target.result || ''));
                reader.readAsDataURL(file);
            } catch (e) { resolve(''); }
        });
    }

    /* 主页背景：先按原清晰度存 localStorage；收不下就整张挪进 IndexedDB；
       两边都不行才一路压小；实在一点空间都没有，也先把图显示上。
       任何一步都不再把人挡在「图片太大」这句话前面。 */
    async function applyBgFromFile(file) {
        let img = null;
        try { img = await readImageFile(file); } catch (e) { img = null; }

        /* 浏览器解不出像素（HEIC 之类）：按原图直接上，先能换才是头等事 */
        if (!img) {
            const raw = await readFileAsDataURL(file);
            if (!raw || raw.indexOf('data:image') !== 0) throw new Error('read');
            const okBig = await saveBigImage(bgKey() + '_big', raw);
            let okLocal = false;
            if (!okBig) {
                try { localStorage.setItem(bgKey(), raw); okLocal = true; } catch (e) { okLocal = false; }
            }
            bg = raw;
            applyBg();
            closeBgModal();
            if (okBig || okLocal) showNotification('背景换好了', 'success', 1800);
            else showNotification('先给你换上了，但存储满了存不住，刷新会回去', 'warning', 3200);
            return true;
        }

        const full = encodeJpeg(img, 1080, 0.82);
        let data = full;
        let persisted = false;

        /* 1. localStorage 放得下：最省事，刷新立刻就有 */
        try { localStorage.setItem(bgKey(), full); persisted = true; } catch (e) { persisted = false; }

        /* 2. 放不下就整张挪进 IndexedDB，清晰度一点不降；顺手留张小图当首屏占位 */
        if (!persisted) {
            try { localStorage.removeItem(bgKey()); } catch (e) { }
            const okBig = await saveBigImage(bgKey() + '_big', full);
            if (okBig) {
                persisted = true;
                try { fitIntoLocal(img, bgKey()); } catch (e) { }
            }
        }

        /* 3. IndexedDB 也没有：一路往下压，压到塞得进 localStorage 为止 */
        if (!persisted) {
            try {
                const small = fitIntoLocal(img, bgKey());
                if (small) { data = small; persisted = true; }
            } catch (e) { }
        }

        /* 4. 真的一点空间都没有：这一版至少先显示出来，只是刷新会回去 */
        if (!persisted) {
            try { data = encodeJpeg(img, 420, 0.40); } catch (e) { data = ''; }
            if (!data) {
                showNotification('浏览器存储彻底满了，先清点他手机/农场里的东西再换', 'warning', 2800);
                return false;
            }
            bg = data;
            applyBg();
            closeBgModal();
            showNotification('先给你换上了，但存储满了存不住，刷新会回去', 'warning', 3400);
            return true;
        }

        bg = data;
        applyBg();
        closeBgModal();
        showNotification('背景换好了', 'success', 1800);
        return true;
    }

    function buildBgModal() {
        if (bgModal) return bgModal;
        bgModal = document.createElement('div');
        bgModal.className = 'hs-modal hs-hidden';
        bgModal.id = 'hs-bg-modal';
        bgModal.innerHTML = `
            <div class="hs-modal-card">
                <div class="hs-modal-title">主页背景</div>
                <div class="hs-modal-desc">长按主页空白处也能打开这里。图片只存在这台设备的浏览器里。</div>
                <div class="hs-bg-preview" id="hs-bg-preview"></div>
                <input type="file" accept="image/*" id="hs-bg-file" style="display:none">
                <div class="hs-modal-actions">
                    <button class="hs-btn" id="hs-bg-reset">恢复默认</button>
                    <button class="hs-btn hs-btn-primary" id="hs-bg-pick">选择图片</button>
                </div>
                <button class="hs-icon-cancel" id="hs-bg-cancel">取消</button>
            </div>`;
        document.body.appendChild(bgModal);

        bgModal.addEventListener('click', (e) => { if (e.target === bgModal) closeBgModal(); });
        document.getElementById('hs-bg-cancel').addEventListener('click', closeBgModal);

        document.getElementById('hs-bg-pick').addEventListener('click', () => {
            const input = document.getElementById('hs-bg-file');
            input.value = '';
            input.click();
        });

        document.getElementById('hs-bg-file').addEventListener('change', async (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            if (!/^image\//.test(file.type)) {
                showNotification('请选择图片文件', 'warning', 2200);
                return;
            }
            try {
                await applyBgFromFile(file);
            } catch (err) {
                console.warn('[home] 背景处理失败', err);
                showNotification('这张图片读不出来，换一张试试', 'warning', 2400);
            }
            e.target.value = '';
        });

        document.getElementById('hs-bg-reset').addEventListener('click', () => {
            bg = '';
            try { localStorage.removeItem(bgKey()); } catch (e) { }
            try { if (typeof localforage !== 'undefined') localforage.removeItem(bgKey() + '_big'); } catch (e) { }
            applyBg();
            closeBgModal();
            showNotification('已恢复默认背景', 'success', 1800);
        });

        return bgModal;
    }

    function openBgModal() {
        buildBgModal();
        const preview = document.getElementById('hs-bg-preview');
        if (preview) {
            preview.style.backgroundImage = bg ? `url("${bg}")` : '';
            preview.classList.toggle('has-img', !!bg);
            preview.innerHTML = bg ? '' : '<span>当前是默认背景</span>';
        }
        const reset = document.getElementById('hs-bg-reset');
        if (reset) reset.style.opacity = bg ? '1' : '.45';
        bgModal.classList.remove('hs-hidden');
    }

    function closeBgModal() {
        if (bgModal) bgModal.classList.add('hs-hidden');
    }

    /* ---------------- 头像 ---------------- */
    function domAvatar(id) {
        const el = document.getElementById(id);
        const img = el && el.querySelector('img');
        return img ? img.src : '';
    }

    /* 「我」的头像是我这个人的，不该跟着主页换梦角一起换：
       共享层存一份（SHARED_myAvatar），换谁都在；没有就回落到当前会话那张 */
    function myAvatarKey() { return (window.APP_PREFIX || 'CHAT_APP_V3_') + 'SHARED_myAvatar'; }

    function myAvatarGlobal() {
        try {
            const v = localStorage.getItem(myAvatarKey());
            if (v) return v;
        } catch (e) { }
        try {
            const s = (typeof settings !== 'undefined' && settings && settings.myAvatar) || '';
            if (s) {
                try { localStorage.setItem(myAvatarKey(), s); } catch (e) { }
                return s;
            }
        } catch (e) { }
        return '';
    }

    let myAvatarTryAt = 0;
    let myAvatarBusy = false;
    /* 共享库里也没有：去各会话的 <前缀><sid>_myAvatar 里找一张最完整的，补上再重画 */
    async function healMyAvatar() {
        if (myAvatarGlobal()) return;
        if (myAvatarBusy || Date.now() - myAvatarTryAt < 10000) return;
        myAvatarBusy = true;
        myAvatarTryAt = Date.now();
        const PFX = window.APP_PREFIX || 'CHAT_APP_V3_';
        try {
            /* 老版本把头像存在各会话的 <前缀><sid>_myAvatar 里：先让共享层搬一张到 SHARED_myAvatar */
            try { if (window.CxShared && CxShared.adopt) CxShared.adopt('myAvatar'); } catch (e) { }
            let v = '';
            try { v = localStorage.getItem(myAvatarKey()) || ''; } catch (e) { v = ''; }
            try { if (!v) v = (await localforage.getItem(PFX + ownerSid() + '_myAvatar')) || ''; } catch (e) { }
            if (!v) {
                const list = (await localforage.getItem(PFX + 'sessionList')) || [];
                let bestLen = -1;
                for (const s of list) {
                    if (!s || !s.id) continue;
                    let a = '';
                    try { a = (await localforage.getItem(PFX + s.id + '_myAvatar')) || ''; } catch (e) { a = ''; }
                    if (a && a.length > bestLen) { v = a; bestLen = a.length; }
                }
            }
            if (v) {
                try { localStorage.setItem(myAvatarKey(), v); } catch (e) { }
                try { renderHero(); } catch (e) { }
            }
        } catch (e) { }
        myAvatarBusy = false;
    }

    function clickLegacyAvatar(id) {
        const el = document.getElementById(id);
        if (el && typeof el.click === 'function') {
            el.click();
        } else {
            showNotification('头像入口还没准备好', 'warning', 2200);
        }
    }

    function watchAvatars() {
        ['partner-avatar', 'my-avatar'].forEach(id => {
            const el = document.getElementById(id);
            if (!el || el.dataset.hsWatched === '1') return;
            el.dataset.hsWatched = '1';
            try {
                const ob = new MutationObserver(() => { try { renderHero(); } catch (e) { } });
                ob.observe(el, { childList: true, subtree: true, attributes: true });
            } catch (e) { }
        });
    }

    function todayStr() {
        const d = new Date();
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    }

    function daysTogether() {
        if (!togetherDate) return 1;
        const start = new Date(togetherDate + 'T00:00:00');
        if (isNaN(start.getTime())) return 1;
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const diff = Math.floor((today - start) / 86400000);
        return diff >= 0 ? diff + 1 : 0;
    }

    function prettyDate(str) {
        if (!str) return '';
        const [y, m, d] = str.split('-');
        return `${y}.${m}.${d}`;
    }

    /* ---------------- 结构 ---------------- */
    function build() {
        if (built) return;

        screen = document.createElement('div');
        screen.id = 'home-screen';
        screen.className = 'hs-hidden';
        screen.innerHTML = `
            <div class="hs-inner">
                <div class="hs-statusbar">
                    <span id="hs-clock">--:--</span>
                    <span class="hs-sb-mid">重 逢</span>
                    <span class="hs-sb-right">
                        <span id="hs-date-label"></span>
                        <button id="hs-switch-btn" title="主页显示谁"><i class="fas fa-bars"></i></button>
                    </span>
                </div>

                <div class="hs-widget hs-hero" id="hs-hero">
                    <div class="hs-hero-bg" id="hs-hero-bg"></div>
                    <div class="hs-hero-inner">
                        <div class="hs-couple">
                            <div class="hs-avatar hs-avatar-me" id="hs-avatar-me"><i class="fas fa-user"></i></div>
                            <div class="hs-heart"><i class="fas fa-heart"></i></div>
                            <div class="hs-avatar hs-avatar-ta" id="hs-avatar-ta"><i class="fas fa-user"></i></div>
                        </div>

                        <div class="hs-names">
                            <b id="hs-name-me">我</b><i>×</i><b id="hs-name-ta">梦角</b>
                        </div>

                        <button class="hs-days" id="hs-days-btn" title="点击设置在一起的第一天">
                            <span class="hs-days-label">在一起的第</span>
                            <span class="hs-days-num" id="hs-days-num">1</span>
                            <span class="hs-days-label">天</span>
                        </button>
                        <div class="hs-days-sub" id="hs-days-sub"></div>
                        <div class="hs-days-tip" id="hs-days-tip" style="display:none">点击上方数字，设置你们开始的那一天</div>
                    </div>
                </div>

                <div class="hs-widget hs-care" id="hs-care-widget">
                    <button class="hs-care-row" id="hs-care-water">
                        <span class="hs-care-ic"><i class="fas fa-mug-hot"></i></span>
                        <span class="hs-care-main"><b>喝水</b><em data-ht="water">--</em></span>
                    </button>
                    <span class="hs-care-split"></span>
                    <button class="hs-care-row" id="hs-care-meal">
                        <span class="hs-care-ic"><i class="fas fa-utensils"></i></span>
                        <span class="hs-care-main"><b>吃饭</b><em data-ht="meal">--</em></span>
                    </button>
                </div>

                <button class="hs-widget hs-steps" id="hs-steps-widget" title="看看今天走了多少步">
                    <span class="hs-w-ic"><i class="fas fa-shoe-prints"></i></span>
                    <span class="hs-w-main">
                        <span class="hs-w-title">今日步数</span>
                        <span class="hs-w-big"><b data-ht="steps-ta">0</b><span>步</span></span>
                    </span>
                    <span class="hs-w-side"><em data-ht="steps-me">我 0</em><i class="fas fa-chevron-right"></i></span>
                </button>
                <div id="hs-work-slot"></div>

                <div class="hs-pager" id="hs-pager">
                    <div class="hs-track" id="hs-track"></div>
                    <div class="hs-dots" id="hs-dots"></div>
                </div>
                <div class="hs-grid-tip">长按图标换图 · 长按头像组件换背景 · 长按空白处换壁纸</div>

                <div class="hs-quote" id="hs-quote"></div>
            </div>`;
        document.body.appendChild(screen);

        renderGrid();
        bind();
        built = true;
    }

    function appHTML(app) {
        const custom = icons[app.key];
        const inner = custom
            ? `<img src="${esc(custom)}" alt="">`
            : `<i class="fas ${app.icon}"></i>`;
        return `
                <button class="hs-app" data-app="${app.key}">
                    <span class="hs-app-icon${custom ? ' hs-app-icon-custom' : ''}">${inner}</span>
                    <span class="hs-app-label">${app.label}</span>
                </button>`;
    }

    /* 每页 8 个，多出来的往后顺延 */
    function renderGrid() {
        const track = document.getElementById('hs-track');
        const dots = document.getElementById('hs-dots');
        if (!track) return;

        const pages = [];
        for (let i = 0; i < APPS.length; i += PER_PAGE) pages.push(APPS.slice(i, i + PER_PAGE));

        track.innerHTML = pages.map(list => `
            <div class="hs-page"><div class="hs-grid">${list.map(appHTML).join('')}</div></div>`).join('');

        if (dots) dots.innerHTML = pages.map((_, i) => `<i${i === 0 ? ' class="active"' : ''}></i>`).join('');

        currentPage = 1;
        const pager = document.getElementById('hs-pager');
        if (pager) pager.scrollLeft = 0;
    }

    function openFarm() {
        if (window.Farm && typeof window.Farm.open === 'function') {
            window.Farm.open();
        } else {
            showNotification('农场还没加载好', 'warning', 2200);
        }
    }

    function openPartnerProfile() {
        if (window.PartnerProfile && typeof window.PartnerProfile.open === 'function') {
            window.PartnerProfile.open();
        } else {
            showNotification('他的档案还没加载好', 'warning', 2200);
        }
    }

    function openShop() {        if (window.Shop && typeof window.Shop.open === 'function') {
            window.Shop.open();
        } else {
            showNotification('商城还没加载好', 'warning', 2200);
        }
    }

    function openSurvey() {
        if (window.Survey && typeof window.Survey.open === 'function') {
            window.Survey.open();
        } else {
            showNotification('问卷还没加载好', 'warning', 2200);
        }
    }

    function openTimeGap() {
        if (window.TimeGap && typeof window.TimeGap.open === 'function') {
            window.TimeGap.open();
        } else {
            showNotification('时差还没加载好', 'warning', 2200);
        }
    }

    function openTypewriter() {
        if (window.Typewriter && typeof window.Typewriter.open === 'function') {
            window.Typewriter.open();
        } else {
            showNotification('打字机还没加载好', 'warning', 2200);
        }
    }

    function openWord() {
        if (window.WordRoom && typeof window.WordRoom.open === 'function') {
            window.WordRoom.open();
        } else {
            showNotification('单词本还没加载好', 'warning', 2200);
        }
    }

    function openMailbox() {
        if (window.Mailbox && typeof window.Mailbox.open === 'function') {
            window.Mailbox.open();
        } else {
            showNotification('留言箱还没加载好', 'warning', 2200);
        }
    }

    function openTreasure() {
        if (window.Treasure && typeof window.Treasure.open === 'function') {
            window.Treasure.open();
        } else {
            showNotification('宝贝还没加载好', 'warning', 2200);
        }
    }

    /* 群里先选中了谁，就开谁的手机；一个人一部，互不相干 */
    function groupFocusSid() {
        try {
            if (!(window.cxIsGroup && window.cxIsGroup())) return '';
            const m = (window.cxFocusMember && window.cxFocusMember()) || null;
            return (m && m.sid) ? m.sid : '';
        } catch (e) { return ''; }
    }

    function openHisPhone() {
        /* 一台手机只在一个人名下：主页选的是谁就开谁的；群里刚选的人也认 */
        const sid = groupFocusSid() || (readHomeOwner() && readHomeOwner().sid) || '';
        if (window.HisPhone && typeof window.HisPhone.openAs === 'function' && sid) {
            window.HisPhone.openAs(sid);
        } else if (window.HisPhone && typeof window.HisPhone.open === 'function') {
            window.HisPhone.open();
        } else {
            showNotification('他的手机还没加载好', 'warning', 2200);
        }
    }

    /* 主页直达：他的手机 → 摸鱼 / 概率 */
    function openHisApp(app) {
        const sid = groupFocusSid() || (readHomeOwner() && readHomeOwner().sid) || '';
        if (window.HisPhone && typeof window.HisPhone.openAppAs === 'function' && sid) {
            window.HisPhone.openAppAs(app, sid);
        } else if (window.HisPhone && typeof window.HisPhone.openApp === 'function') {
            window.HisPhone.openApp(app);
        } else {
            showNotification('他的手机还没加载好', 'warning', 2200);
        }
    }

    function openTool(name) {        if (window.HomeTools && typeof window.HomeTools[name] === 'function') {
            window.HomeTools[name]();
        } else {
            showNotification('这个小工具还没加载好', 'warning', 2200);
        }
    }

    /* 一键导出全局全部数据（聊天记录 / 设置 / 字卡 / 纪念日 / 主题 / 表情 / 运势等，IDB + localStorage 全量打包） */
    async function openBackupAll() {
        if (window.ChatBackup && typeof window.ChatBackup.exportBackupToFile === 'function') {
            try {
                await window.ChatBackup.exportBackupToFile({
                    inclMsgs: true, inclSet: true, inclCustom: true, inclAnn: true,
                    inclThemes: true, inclDg: true, inclStickers: true
                });
            } catch (e) {
                console.error('[home] 导出失败', e);
                showNotification('导出失败，请重试', 'error');
            }
        } else {
            showNotification('备份模块还没加载好', 'warning', 2200);
        }
    }

    /* ---------------- 他的天气 ---------------- */
    const WEATHER_STYLE_ID = 'cx-weather-style';
    let weatherMask = null;

    /* 没有手动改过时，按「谁 + 哪天」挑一个，同一天固定不变 */
    const SKY_POOL = [
        '晴空万里', '多云转晴', '阴天有云', '细雨蒙蒙', '清风徐徐', '雨后初晴',
        '晴间多云', '雾气朦胧', '阳光明媚', '小雪纷飞', '微风拂面', '飘着薄云'
    ];

    /* 黑白：只留图标区分晴雨，底色一律灰阶 */
    const SKY_STYLE = {
        sun: { icon: 'fa-sun', bg: 'linear-gradient(160deg,#ffffff 0%,#f0f0f0 56%,#dedede 100%)', fg: '#1c1c1c', sub: 'rgba(0,0,0,.48)' },
        cloud: { icon: 'fa-cloud-sun', bg: 'linear-gradient(160deg,#fafafa 0%,#ececec 56%,#d8d8d8 100%)', fg: '#1c1c1c', sub: 'rgba(0,0,0,.48)' },
        rain: { icon: 'fa-cloud-showers-heavy', bg: 'linear-gradient(160deg,#f6f6f6 0%,#e4e4e4 56%,#cbcbcb 100%)', fg: '#1c1c1c', sub: 'rgba(0,0,0,.48)' },
        snow: { icon: 'fa-snowflake', bg: 'linear-gradient(160deg,#ffffff 0%,#f2f2f2 56%,#e2e2e2 100%)', fg: '#1c1c1c', sub: 'rgba(0,0,0,.48)' },
        night: { icon: 'fa-moon', bg: 'linear-gradient(160deg,#e8e8e8 0%,#d6d6d6 56%,#bdbdbd 100%)', fg: '#1c1c1c', sub: 'rgba(0,0,0,.5)' },
        fog: { icon: 'fa-smog', bg: 'linear-gradient(160deg,#f7f7f7 0%,#e9e9e9 56%,#d5d5d5 100%)', fg: '#1c1c1c', sub: 'rgba(0,0,0,.48)' },
        wind: { icon: 'fa-wind', bg: 'linear-gradient(160deg,#f4f4f4 0%,#e6e6e6 56%,#d2d2d2 100%)', fg: '#1c1c1c', sub: 'rgba(0,0,0,.48)' }
    };

    function weatherHash(str) {
        let h = 2166136261;
        for (let i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return Math.abs(h);
    }

    function weatherKind(text) {
        if (/雪|霜|冰/.test(text)) return 'snow';
        if (/雨|雷|滂沱/.test(text)) return 'rain';
        if (/星|月|夜色/.test(text)) return 'night';
        if (/雾|霾/.test(text)) return 'fog';
        if (/风/.test(text)) return 'wind';
        if (/云|阴/.test(text)) return 'cloud';
        if (/晴|霞|夕|阳/.test(text)) return 'sun';
        const h = new Date().getHours();
        return (h >= 19 || h < 6) ? 'night' : 'cloud';
    }

    /* 一天只变一次：按「谁 + 哪天」定死，当天反复打开都一样 */
    function weatherFor(name, when) {
        const now = when ? new Date(when) : new Date();
        const y = now.getFullYear();
        const m = now.getMonth() + 1;
        const d = now.getDate();
        const seed = weatherHash('sky|' + (name || '') + '|' + y + m + d);

        const td = new Date();
        const isToday = td.getFullYear() === y && td.getMonth() + 1 === m && td.getDate() === d;

        let text = '';
        if (isToday) {
            try { text = localStorage.getItem('customWeather_' + y + '_' + m + '_' + d) || ''; } catch (e) { }
        }
        if (!text) text = SKY_POOL[seed % SKY_POOL.length];

        /* 先按季节给区间，再按天气词把温度掰回合理范围 */
        let lo, hi;
        if (m === 12 || m <= 2) { lo = -5; hi = 9; }
        else if (m <= 5) { lo = 9; hi = 23; }
        else if (m <= 8) { lo = 23; hi = 35; }
        else { lo = 10; hi = 25; }

        if (/雪|霜|冰/.test(text)) { lo = -8; hi = 2; }
        else if (/雨|雷|滂沱/.test(text)) { lo = Math.max(lo, 4); hi = Math.min(hi, 27); }
        else if (/寒|凉/.test(text)) { lo = 0; hi = 12; }

        const r1 = (seed % 997) / 997;
        const r2 = (Math.floor(seed / 128) % 991) / 991;
        const span = 4 + Math.round(r2 * 6);          /* 当天温差 4~10 度 */
        const mid = lo + (hi - lo) * r1;
        let high = Math.round(mid + span * 0.45);
        if (high > hi + 2) high = hi + 2;
        let low = high - span;
        if (low < lo - 2) low = lo - 2;               /* 别掉出季节范围太远，免得十二月蹦出零下十几度 */
        if (low > high - 3) low = high - 3;

        return {
            text: text,
            kind: weatherKind(text),
            temp: Math.round(mid),
            hi: high,
            lo: low,
            date: new Date(y, m - 1, d)
        };
    }

    /* 今天往后 7 天 */
    function weekWeather(name) {
        const out = [];
        const base = new Date();
        for (let i = 0; i < 7; i++) {
            out.push(weatherFor(name, new Date(base.getFullYear(), base.getMonth(), base.getDate() + i)));
        }
        return out;
    }

    function injectWeatherStyle() {
        if (document.getElementById(WEATHER_STYLE_ID)) return;
        const st = document.createElement('style');
        st.id = WEATHER_STYLE_ID;
        st.textContent = [
            '.cxw-mask{position:fixed;inset:0;z-index:99998;display:none;align-items:center;justify-content:center;',
            'background:rgba(12,12,12,.42);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);opacity:0;transition:opacity .2s ease}',
            '.cxw-mask.on{display:flex;opacity:1}',
            '.cxw-card{position:relative;width:min(90vw,346px);max-height:88vh;overflow-y:auto;overflow-x:hidden;border-radius:28px;padding:20px 18px 16px;text-align:center;',
            'color:var(--cxw-fg,#1c1c1c);box-shadow:0 20px 54px rgba(0,0,0,.22);',
            'transform:translateY(14px) scale(.96);transition:transform .28s cubic-bezier(.22,.9,.3,1)}',
            '.cxw-card::-webkit-scrollbar{display:none}',
            '.cxw-card{scrollbar-width:none}',
            '.cxw-mask.on .cxw-card{transform:none}',
            '.cxw-close{position:absolute;top:12px;right:12px;width:30px;height:30px;border:0;border-radius:50%;',
            'background:rgba(255,255,255,.55);color:inherit;font-size:13px;display:flex;align-items:center;justify-content:center;cursor:pointer}',
            '.cxw-close:active{transform:scale(.92)}',
            '.cxw-top{display:flex;align-items:center;justify-content:space-between;padding-right:28px;',
            'font-size:11.5px;letter-spacing:.05em;color:var(--cxw-sub,rgba(60,73,86,.56))}',
            '.cxw-who{font-weight:600;letter-spacing:.07em}',
            '.cxw-temp{display:flex;align-items:flex-start;justify-content:center;gap:2px;margin:12px 0 2px;',
            'font-variant-numeric:tabular-nums;line-height:1}',
            '.cxw-temp b{font-size:66px;font-weight:200;letter-spacing:-2px}',
            '.cxw-temp i{font-style:normal;font-size:22px;font-weight:300;margin-top:7px;opacity:.72}',
            '.cxw-sky{display:inline-flex;align-items:center;gap:7px;margin-top:2px;padding:6px 14px;border:0;border-radius:999px;',
            'background:rgba(255,255,255,.55);color:inherit;font-size:13.5px;letter-spacing:.05em;cursor:pointer;',
            'font-family:inherit;-webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px)}',
            '.cxw-sky i{font-size:12px;opacity:.85}',
            '.cxw-sky:active{transform:scale(.97)}',
            '.cxw-range{display:flex;align-items:center;justify-content:center;gap:10px;margin-top:9px;',
            'font-size:12px;letter-spacing:.04em;color:var(--cxw-sub,rgba(0,0,0,.5));font-variant-numeric:tabular-nums}',
            '.cxw-range i{width:1px;height:9px;background:currentColor;opacity:.4}',
            '.cxw-week{margin-top:18px;padding-top:14px;border-top:1px solid rgba(0,0,0,.09);display:flex;align-items:stretch;gap:0}',
            '.cxw-day{flex:1 1 0;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:6px;',
            'padding:0;color:var(--cxw-fg,#1c1c1c)}',
            '.cxw-day-n{opacity:.74;font-size:11.5px;letter-spacing:.02em;line-height:1;white-space:nowrap}',
            '.cxw-day i{font-size:14px;opacity:.8;line-height:1;margin:1px 0}',
            '.cxw-day-h{font-size:13px;opacity:.96;line-height:1;font-variant-numeric:tabular-nums;letter-spacing:-.2px;white-space:nowrap}',
            '.cxw-day-l{font-size:11px;opacity:.5;line-height:1;font-variant-numeric:tabular-nums;letter-spacing:-.2px;white-space:nowrap}',
            '.cxw-day.is-today .cxw-day-n{opacity:1;font-weight:600}',
            '.cxw-day.is-today .cxw-day-h{font-weight:600}',
            '.cxw-hint{margin-top:15px;font-size:10px;letter-spacing:.1em;color:var(--cxw-sub,rgba(0,0,0,.5));opacity:.8}',
            '#cxw-input{width:132px;border:0;border-bottom:1px solid currentColor;background:transparent;color:inherit;',
            'font-size:17px;text-align:center;outline:none;font-family:inherit;letter-spacing:.05em}'
        ].join('');
        document.head.appendChild(st);
    }

    function weatherOwnerName() {
        const owner = readHomeOwner();
        const mem = (window.cxFocusMember && window.cxFocusMember()) || null;
        return (owner && owner.name) || (mem && mem.name) || settings.partnerName || '梦角';
    }

    function renderWeather() {
        if (!weatherMask) return;
        const name = weatherOwnerName();
        const w = weatherFor(name);
        const sk = SKY_STYLE[w.kind] || SKY_STYLE.cloud;
        const now = new Date();
        const wk = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][now.getDay()];

        const card = document.getElementById('cxw-card');
        if (card) {
            card.style.background = sk.bg;
            card.style.setProperty('--cxw-fg', sk.fg);
            card.style.setProperty('--cxw-sub', sk.sub);
        }
        const who = document.getElementById('cxw-who');
        const date = document.getElementById('cxw-date');
        const num = document.getElementById('cxw-num');
        const ic = document.getElementById('cxw-ic');
        const text = document.getElementById('cxw-text');
        if (who) who.textContent = name + ' 那边的天气';
        if (date) date.textContent = (now.getMonth() + 1) + '月' + now.getDate() + '日 ' + wk;
        if (num) num.textContent = w.temp;
        if (ic) ic.className = 'fas ' + sk.icon;
        if (text) text.textContent = w.text;

        const range = document.getElementById('cxw-range');
        if (range) {
            range.innerHTML = '<span>最高 ' + w.hi + '°</span><i></i><span>最低 ' + w.lo + '°</span>';
        }

        const week = document.getElementById('cxw-week');
        if (week) {
            const WD = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
            week.innerHTML = weekWeather(name).map(function (d, i) {
                const s2 = SKY_STYLE[d.kind] || SKY_STYLE.cloud;
                return '<div class="cxw-day' + (i === 0 ? ' is-today' : '') + '">'
                    + '<span class="cxw-day-n">' + (i === 0 ? '今天' : WD[d.date.getDay()]) + '</span>'
                    + '<i class="fas ' + s2.icon + '"></i>'
                    + '<span class="cxw-day-h">' + d.hi + '°</span>'
                    + '<span class="cxw-day-l">' + d.lo + '°</span>'
                    + '</div>';
            }).join('');
        }
    }

    function closeWeather() {
        if (!weatherMask) return;
        weatherMask.classList.remove('on');
        setTimeout(() => { if (weatherMask) weatherMask.style.display = 'none'; }, 200);
    }

    function editWeather() {
        const box = document.getElementById('cxw-sky');
        if (!box || box.querySelector('input')) return;
        const cur = (document.getElementById('cxw-text') || {}).textContent || '';
        const old = box.innerHTML;
        box.innerHTML = '<input id="cxw-input" maxlength="12" value="' + esc(cur) + '">';
        const inp = document.getElementById('cxw-input');
        if (!inp) { box.innerHTML = old; return; }
        inp.focus();
        inp.select();
        let done = false;
        const finish = (save) => {
            if (done) return;
            done = true;
            const v = (inp.value || '').trim();
            if (save && v) {
                const now = new Date();
                try {
                    localStorage.setItem('customWeather_' + now.getFullYear() + '_' + (now.getMonth() + 1) + '_' + now.getDate(), v);
                } catch (e) { }
            }
            box.innerHTML = old;
            renderWeather();
        };
        inp.addEventListener('blur', () => finish(true));
        inp.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); finish(true); }
            else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
        });
    }

    function openWeather() {
        injectWeatherStyle();
        if (!weatherMask) {
            weatherMask = document.createElement('div');
            weatherMask.className = 'cxw-mask';
            weatherMask.id = 'cxw-mask';
            weatherMask.innerHTML = [
                '<div class="cxw-card" id="cxw-card">',
                '<button class="cxw-close" id="cxw-close" aria-label="关闭"><i class="fas fa-xmark"></i></button>',
                '<div class="cxw-top"><span class="cxw-who" id="cxw-who"></span><span class="cxw-date" id="cxw-date"></span></div>',
                '<div class="cxw-temp"><b id="cxw-num">--</b><i>°</i></div>',
                '<button class="cxw-sky" id="cxw-sky"><i class="fas fa-cloud" id="cxw-ic"></i><span id="cxw-text"></span></button>',
                '<div class="cxw-range" id="cxw-range"></div>',
                '<div class="cxw-week" id="cxw-week"></div>',
                '<div class="cxw-hint">点天气可以改</div>',
                '</div>'
            ].join('');
            document.body.appendChild(weatherMask);
            weatherMask.addEventListener('click', (e) => { if (e.target === weatherMask) closeWeather(); });
            const cb = weatherMask.querySelector('#cxw-close');
            if (cb) cb.addEventListener('click', closeWeather);
            const sky = weatherMask.querySelector('#cxw-sky');
            if (sky) sky.addEventListener('click', editWeather);
        }
        renderWeather();
        weatherMask.style.display = 'flex';
        requestAnimationFrame(() => { if (weatherMask) weatherMask.classList.add('on'); });
    }

    /* ---------------- 头像组件的背景 ---------------- */
    const HERO_PRESETS = [
        'linear-gradient(135deg, #fdf4e9 0%, #f7dfca 100%)',
        'linear-gradient(135deg, #eef4fc 0%, #cfe0f6 100%)',
        'linear-gradient(135deg, #f6f0fc 0%, #dfd3f4 100%)',
        'linear-gradient(135deg, #eef8f2 0%, #cfe8da 100%)',
        'linear-gradient(135deg, #fdf1f4 0%, #f6d3de 100%)',
        'linear-gradient(160deg, #2f2b28 0%, #55483f 100%)'
    ];

    let heroBg = '';
    let heroBgModal = null;

    function heroBgKey() {
        return sharedKey('homeHeroBg');
    }

    function loadHeroBg() {
        try {
            const v = localStorage.getItem(heroBgKey());
            heroBg = v && /^(data:image|linear-gradient|#|rgb)/.test(v) ? v : '';
        } catch (e) { heroBg = ''; }
        /* 大图可能在 IndexedDB 里：先占位再升级 */
        try {
            if (typeof localforage !== 'undefined') {
                (async function () {
                    try { if (window.CxShared && CxShared.adoptLA) await CxShared.adoptLA('homeHeroBg_big'); } catch (e) { }
                    localforage.getItem(heroBgKey() + '_big').then((v) => {
                        if (typeof v === 'string' && v.indexOf('data:image') === 0 && v !== heroBg) {
                            heroBg = v;
                            applyHeroBg();
                        }
                    }).catch(() => { });
                })();
            }
        } catch (e) { }
    }

    function applyHeroBg() {
        const layer = document.getElementById('hs-hero-bg');
        const hero = document.getElementById('hs-hero');
        if (!layer) return;
        if (heroBg && /^data:image/.test(heroBg)) {
            layer.style.backgroundImage = `url(${heroBg})`;
            layer.style.backgroundSize = 'cover';
            layer.style.backgroundPosition = 'center';
            layer.style.background = `linear-gradient(rgba(0,0,0,0),rgba(0,0,0,0)), url(${heroBg}) center/cover no-repeat`;
            if (hero) {
                hero.classList.add('hs-hero-has-img');
                hero.classList.remove('hs-hero-has-tint');
            }
        } else if (heroBg) {
            layer.style.background = heroBg;
            if (hero) {
                hero.classList.remove('hs-hero-has-img');
                hero.classList.add('hs-hero-has-tint');
            }
        } else {
            layer.style.background = '';
            layer.style.backgroundImage = '';
            layer.style.backgroundSize = '';
            if (hero) {
                hero.classList.remove('hs-hero-has-img');
                hero.classList.remove('hs-hero-has-tint');
            }
        }
    }

    function saveHeroBg(v) {
        heroBg = v || '';
        try {
            if (heroBg) localStorage.setItem(heroBgKey(), heroBg);
            else {
                localStorage.removeItem(heroBgKey());
                try { if (typeof localforage !== 'undefined') localforage.removeItem(heroBgKey() + '_big'); } catch (e3) { }
            }
        } catch (e) {
            if (heroBg && /^data:image/.test(heroBg)) {
                /* 换仓到 IndexedDB，别为了 5MB 把人拦在门外 */
                applyHeroBg();   /* 先让它显示出来 */
                saveBigImage(heroBgKey() + '_big', heroBg).then((ok) => {
                    if (ok) {
                        try { localStorage.removeItem(heroBgKey()); } catch (e2) { }
                    } else {
                        showNotification('先给你换上了，但存储满了存不住，刷新会回去', 'warning', 3200);
                    }
                });
                return;
            }
            applyHeroBg();
            showNotification('先给你换上了，但存储满了存不住，刷新会回去', 'warning', 3200);
        }
        applyHeroBg();
    }

    async function compressToHeroBg(file) {
        const img = await readImageFile(file);
        let best = '';
        for (let i = 0; i < BG_LADDER.length; i++) {
            let data = '';
            try { data = encodeJpeg(img, BG_LADDER[i][0], BG_LADDER[i][1]); } catch (e) { continue; }
            if (!data) continue;
            best = data;
            if (data.length <= 600 * 1024) return data;   /* 够小就不压了 */
        }
        return best;
    }

    function buildHeroBgModal() {
        if (heroBgModal) return heroBgModal;
        heroBgModal = document.createElement('div');
        heroBgModal.className = 'hs-modal hs-hidden';
        heroBgModal.id = 'hs-hero-bg-modal';
        heroBgModal.innerHTML = `
            <div class="hs-modal-card">
                <div class="hs-modal-title">头像组件背景</div>
                <div class="hs-modal-desc">选一个底色，或者放一张你们俩的照片</div>
                <div class="hs-bg-presets" id="hs-hero-presets">
                    ${HERO_PRESETS.map((g, i) => `<button class="hs-bg-dot" data-hp="${i}" style="background:${g}"></button>`).join('')}
                    <button class="hs-bg-dot hs-bg-none" data-hp="none" title="恢复默认"><i class="fas fa-ban"></i></button>
                </div>
                <div class="hs-bg-preview" id="hs-hero-preview">当前：默认</div>
                <div class="hs-modal-actions">
                    <button class="hs-btn" id="hs-hero-reset">恢复默认</button>
                    <button class="hs-btn hs-btn-primary" id="hs-hero-pick">选择图片</button>
                </div>
                <button class="hs-modal-cancel" id="hs-hero-cancel">取消</button>
                <input type="file" id="hs-hero-file" accept="image/*" style="display:none">
            </div>`;
        document.body.appendChild(heroBgModal);

        const close = () => heroBgModal.classList.add('hs-hidden');
        heroBgModal.querySelector('#hs-hero-cancel').addEventListener('click', close);
        heroBgModal.addEventListener('click', (e) => { if (e.target === heroBgModal) close(); });

        heroBgModal.querySelector('#hs-hero-presets').addEventListener('click', (e) => {
            const btn = e.target.closest('[data-hp]');
            if (!btn) return;
            const v = btn.dataset.hp;
            saveHeroBg(v === 'none' ? '' : HERO_PRESETS[Number(v)]);
            updateHeroPreview();
        });

        heroBgModal.querySelector('#hs-hero-reset').addEventListener('click', () => {
            saveHeroBg('');
            updateHeroPreview();
        });

        const fileInput = heroBgModal.querySelector('#hs-hero-file');
        heroBgModal.querySelector('#hs-hero-pick').addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', async (e) => {
            const f = e.target.files && e.target.files[0];
            if (!f) return;
            try {
                const data = await compressToHeroBg(f);
                saveHeroBg(data);
                updateHeroPreview();
                showNotification('头像组件背景换好了', 'success', 1800);
            } catch (err) {
                showNotification('这张图读不出来，换一张试试', 'warning', 2400);
            }
            e.target.value = '';
        });

        return heroBgModal;
    }

    function updateHeroPreview() {
        const p = document.getElementById('hs-hero-preview');
        if (!p) return;
        p.textContent = heroBg ? '当前：自定义' : '当前：默认';
    }

    function openHeroBgModal() {
        buildHeroBgModal();
        updateHeroPreview();
        heroBgModal.classList.remove('hs-hidden');
    }

    function closeHeroBgModal() {
        if (heroBgModal) heroBgModal.classList.add('hs-hidden');
    }

    function renderHero() {
        const meAvatar = myAvatarGlobal() || domAvatar('my-avatar') || (settings && settings.myAvatar) || '';
        const owner = readHomeOwner();
        const focusMem = (window.cxFocusMember && window.cxFocusMember()) || null;
        /* 主页换成了谁，头像就跟着谁；那个人没有头像就留空位，绝不借用别人的脸 */
        const taAvatar = owner ? (owner.avatar || '') : ((focusMem && focusMem.avatar) || domAvatar('partner-avatar') || settings.partnerAvatar || '');

        const meBox = document.getElementById('hs-avatar-me');
        const taBox = document.getElementById('hs-avatar-ta');
        if (meBox) meBox.innerHTML = meAvatar ? `<img src="${esc(meAvatar)}" alt="">` : '<i class="fas fa-user"></i>';
        if (taBox) taBox.innerHTML = taAvatar ? `<img src="${esc(taAvatar)}" alt="">` : '<i class="fas fa-user"></i>';

        const nameMe = document.getElementById('hs-name-me');
        const nameTa = document.getElementById('hs-name-ta');
        if (nameMe) nameMe.textContent = settings.myName || '我';
        if (nameTa) nameTa.textContent = owner ? owner.name : (focusMem ? focusMem.name : (settings.partnerName || '梦角'));
        const num = document.getElementById('hs-days-num');
        if (num) num.textContent = daysTogether();

        const sub = document.getElementById('hs-days-sub');
        if (sub) sub.textContent = togetherDate ? `始于 ${prettyDate(togetherDate)}` : '还未设置起始日';

        const tip = document.getElementById('hs-days-tip');
        if (tip) tip.style.display = togetherDate ? 'none' : 'block';

        const quote = document.getElementById('hs-quote');
        if (quote) quote.textContent = QUOTES[Math.floor(Math.random() * QUOTES.length)];

        /* 换过人但头像还没落到手：补一次，补到就会自己重画 */
        healOwnerAvatar();
        healMyAvatar();
    }

    function tickClock() {
        const now = new Date();
        const clock = document.getElementById('hs-clock');
        const dateLabel = document.getElementById('hs-date-label');
        if (clock) clock.textContent = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
        if (dateLabel) {
            const w = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][now.getDay()];
            dateLabel.textContent = `${now.getMonth() + 1}月${now.getDate()}日 ${w}`;
        }
    }

    /* ---------------- 入口动作 ---------------- */
    function triggerLegacy(id) {
        const el = document.getElementById(id);
        if (el && typeof el.click === 'function') {
            el.click();
        } else {
            showNotification('这个功能入口还没接上，稍后再试', 'warning', 2600);
            console.warn('[home] 未找到入口:', id);
        }
    }

    function openFavorites() {
        triggerLegacy('stats-function');
        setTimeout(() => {
            if (typeof window.switchStatsTab === 'function') window.switchStatsTab('favorites');
        }, 140);
    }

    /* 回复库：先选要给哪个梦角加字卡，再进入他的回复库 */
    function _pickReplyPeer(peers) {
        return new Promise(function (resolve) {
            const ov = document.createElement('div');
            ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(20,16,14,.46);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:20px;';
            const rows = peers.map(function (m, i) {
                const av = m.avatar
                    ? '<img src="' + m.avatar + '" style="width:34px;height:34px;border-radius:50%;object-fit:cover;flex:0 0 auto;">'
                    : '<div style="width:34px;height:34px;border-radius:50%;background:rgba(0,0,0,.06);display:flex;align-items:center;justify-content:center;flex:0 0 auto;"><i class="fas fa-user" style="font-size:13px;opacity:.5;"></i></div>';
                const cur = m.mine ? '<span style="font-size:10px;color:var(--accent-color);margin-left:4px;">当前</span>' : '';
                return '<button data-i="' + i + '" style="display:flex;align-items:center;gap:10px;padding:9px 12px;border:1px solid rgba(0,0,0,.08);border-radius:14px;background:#fff;cursor:pointer;width:100%;text-align:left;font-family:inherit;">'
                    + av + '<span style="flex:1;font-size:13px;color:#2c2622;">' + String(m.name) + cur + '</span>'
                    + '<i class="fas fa-chevron-right" style="font-size:10px;opacity:.3;"></i></button>';
            }).join('');
            ov.innerHTML = '<div style="background:#fbf7f2;border-radius:20px;padding:18px;width:100%;max-width:340px;box-shadow:0 24px 70px rgba(0,0,0,.32);">'
                + '<div style="font-size:14.5px;font-weight:700;color:#2c2622;margin-bottom:5px;">回复库</div>'
                + '<div style="font-size:11.5px;color:#8a8078;margin-bottom:13px;line-height:1.65;">选择要给哪位梦角添加字卡，卡片会存进他自己的库。</div>'
                + '<div style="display:flex;flex-direction:column;gap:7px;max-height:50vh;overflow-y:auto;margin-bottom:12px;">' + rows + '</div>'
                + '<button id="cxrl-cancel" style="width:100%;padding:10px;border:1px solid rgba(0,0,0,.08);border-radius:14px;background:transparent;color:#8a8078;font-size:13px;cursor:pointer;font-family:inherit;">取消</button>'
                + '</div>';
            function done(v) { try { ov.remove(); } catch (e) { } resolve(v || null); }
            ov.addEventListener('click', function (e) { if (e.target === ov) done(null); });
            document.body.appendChild(ov);
            ov.querySelector('#cxrl-cancel').onclick = function () { done(null); };
            Array.prototype.forEach.call(ov.querySelectorAll('button[data-i]'), function (b) {
                b.onclick = function () { done(peers[Number(b.dataset.i)] || null); };
            });
        });
    }

    async function openReplyLibrary() {
        let peers = [];
        try { peers = (window.CxShared && await CxShared.peers()) || []; } catch (e) { peers = []; }
        if (!peers.length) { showNotification('还没有梦角，先建一个会话', 'warning', 2400); return; }
        const picked = await _pickReplyPeer(peers);
        if (!picked) return;
        const cur = (typeof SESSION_ID !== 'undefined' && SESSION_ID) || '';
        if (picked.id === cur) {
            triggerLegacy('custom-replies-function');
        } else if (typeof window.__rlOpenForSession === 'function') {
            // 不切全站、不刷新：直接在弹窗里载入所选梦角的回复库数据
            window.__rlOpenForSession(picked.id);
        } else {
            try { sessionStorage.setItem('cxEnterReplyLib', '1'); } catch (e) { }
            if (typeof window.cxGoSession === 'function') window.cxGoSession(picked.id);
            else { location.hash = picked.id; location.reload(); }
        }
    }

    function openMoments() {
        if (typeof window.openMoments === 'function') {
            window.openMoments();
        } else {
            showNotification('朋友圈模块未加载', 'warning', 2400);
        }
    }

    function enterChat() {
        hide();
    }

    function openMusicRoom() {
        if (typeof window.openMusicRoom === 'function') {
            window.openMusicRoom();
        } else {
            showNotification('音乐模块未加载', 'warning', 2400);
        }
    }

    function openNovelRoom() {
        if (typeof window.openNovelRoom === 'function') {
            window.openNovelRoom();
        } else {
            showNotification('小说模块未加载', 'warning', 2400);
        }
    }

    function openGameRoom() {
        if (typeof window.openGameRoom === 'function') {
            window.openGameRoom();
        } else {
            showNotification('游戏模块未加载', 'warning', 2400);
        }
    }

    function openChatList() {
        if (typeof window.openChatList === 'function') {
            window.openChatList();
        } else {
            enterChat();
        }
    }

    /* ---------------- 日期设置 ---------------- */
    function buildDateModal() {
        if (dateModal) return dateModal;
        dateModal = document.createElement('div');
        dateModal.className = 'hs-modal hs-hidden';
        dateModal.id = 'hs-date-modal';
        dateModal.innerHTML = `
            <div class="hs-modal-card">
                <div class="hs-modal-title">在一起的第一天</div>
                <div class="hs-modal-desc" id="hs-date-desc">选一个开始的日子，主页会替你们数着。</div>
                <input type="date" class="hs-date-input" id="hs-date-input">
                <div class="hs-modal-actions">
                    <button class="hs-btn" id="hs-date-cancel">取消</button>
                    <button class="hs-btn hs-btn-primary" id="hs-date-save">保存</button>
                </div>
            </div>`;
        document.body.appendChild(dateModal);

        dateModal.addEventListener('click', (e) => {
            if (e.target === dateModal) closeDateModal();
        });
        document.getElementById('hs-date-cancel').addEventListener('click', closeDateModal);
        document.getElementById('hs-date-save').addEventListener('click', async () => {
            const val = document.getElementById('hs-date-input').value;
            if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) {
                showNotification('请选择一个有效日期', 'warning', 2200);
                return;
            }
            await saveDate(val);
            renderHero();
            closeDateModal();
            showNotification('已保存，重新数起', 'success', 2000);
        });
        return dateModal;
    }

    function openDateModal() {
        buildDateModal();
        const input = document.getElementById('hs-date-input');
        if (input) input.value = togetherDate || todayStr();
        /* 写清楚这是谁的天数：每个人各存各的，改这个人不会动别人 */
        const who = (readHomeOwner() || {}).name || (settings && settings.partnerName) || '梦角';
        const desc = document.getElementById('hs-date-desc');
        if (desc) desc.textContent = `这是「${who}」的天数，只有他自己会用；换成别人各自记各自的。`;
        dateModal.classList.remove('hs-hidden');
    }

    function closeDateModal() {
        if (dateModal) dateModal.classList.add('hs-hidden');
    }

    /* ---------------- 我的名字 ---------------- */
    function buildNameModal() {
        if (nameModal) return nameModal;
        nameModal = document.createElement('div');
        nameModal.className = 'hs-modal hs-hidden';
        nameModal.id = 'hs-name-modal';
        nameModal.innerHTML = `
            <div class="hs-modal-card">
                <div class="hs-modal-title">我叫什么</div>
                <div class="hs-modal-desc">这是主页上「我」这一边的名字，聊天里也跟着一起改。</div>
                <input type="text" class="hs-date-input" id="hs-name-input" maxlength="16" placeholder="写个名字">
                <div class="hs-modal-actions">
                    <button class="hs-btn" id="hs-name-cancel">取消</button>
                    <button class="hs-btn hs-btn-primary" id="hs-name-save">保存</button>
                </div>
            </div>`;
        document.body.appendChild(nameModal);

        nameModal.addEventListener('click', (e) => { if (e.target === nameModal) closeNameModal(); });
        document.getElementById('hs-name-cancel').addEventListener('click', closeNameModal);
        document.getElementById('hs-name-save').addEventListener('click', saveNameModal);
        document.getElementById('hs-name-input').addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); saveNameModal(); }
        });
        return nameModal;
    }

    function openNameModal() {
        buildNameModal();
        const input = document.getElementById('hs-name-input');
        if (input) {
            input.value = (typeof settings !== 'undefined' && settings.myName) || '';
            input.placeholder = (typeof settings !== 'undefined' && settings.myName) || '我';
        }
        nameModal.classList.remove('hs-hidden');
        setTimeout(() => { try { input.focus(); input.select(); } catch (e) { } }, 60);
    }

    function closeNameModal() {
        if (nameModal) nameModal.classList.add('hs-hidden');
    }

    function saveNameModal() {
        const input = document.getElementById('hs-name-input');
        const val = input ? input.value.trim() : '';
        if (!val) {
            showNotification('名字别空着', 'warning', 1800);
            return;
        }
        try {
            settings.myName = val;
            if (typeof throttledSaveData === 'function') throttledSaveData();
            else if (typeof saveData === 'function') saveData();
        } catch (e) { console.warn('[home] 保存名字失败', e); }
        try { if (typeof updateUI === 'function') updateUI(); } catch (e) { }
        renderHero();
        closeNameModal();
        showNotification('名字改好了', 'success', 1600);
    }

    /* ---------------- 图标设置 ---------------- */
    function buildIconModal() {
        if (iconModal) return iconModal;
        iconModal = document.createElement('div');
        iconModal.className = 'hs-modal hs-hidden';
        iconModal.id = 'hs-icon-modal';
        iconModal.innerHTML = `
            <div class="hs-modal-card">
                <div class="hs-modal-title" id="hs-icon-title">更换图标</div>
                <div class="hs-modal-desc">选一张图片做这个入口的图标，只存在这台设备的浏览器里。</div>
                <div class="hs-icon-preview"><span class="hs-app-icon" id="hs-icon-preview"></span></div>
                <input type="file" accept="image/*" id="hs-icon-file" style="display:none">
                <div class="hs-modal-actions">
                    <button class="hs-btn" id="hs-icon-reset">恢复默认</button>
                    <button class="hs-btn hs-btn-primary" id="hs-icon-pick">选择图片</button>
                </div>
                <button class="hs-icon-cancel" id="hs-icon-cancel">取消</button>
            </div>`;
        document.body.appendChild(iconModal);

        iconModal.addEventListener('click', (e) => { if (e.target === iconModal) closeIconModal(); });
        document.getElementById('hs-icon-cancel').addEventListener('click', closeIconModal);

        document.getElementById('hs-icon-pick').addEventListener('click', () => {
            const input = document.getElementById('hs-icon-file');
            input.value = '';
            input.click();
        });

        document.getElementById('hs-icon-file').addEventListener('change', async (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file || !iconTarget) return;
            if (!/^image\//.test(file.type)) {
                showNotification('请选择图片文件', 'warning', 2200);
                return;
            }
            try {
                const data = await compressToIcon(file);
                icons[iconTarget] = data;
                if (saveIcons()) {
                    renderGrid();
                    closeIconModal();
                    showNotification('图标换好了', 'success', 1800);
                }
            } catch (err) {
                console.warn('[home] 处理图片失败', err);
                showNotification('这张图片读不出来，换一张试试', 'warning', 2400);
            }
        });

        document.getElementById('hs-icon-reset').addEventListener('click', () => {
            if (!iconTarget) return;
            delete icons[iconTarget];
            saveIcons();
            renderGrid();
            closeIconModal();
            showNotification('已恢复默认图标', 'success', 1800);
        });

        return iconModal;
    }

    function openIconModal(key) {
        const app = APPS.find(a => a.key === key);
        if (!app) return;
        iconTarget = key;
        buildIconModal();
        const title = document.getElementById('hs-icon-title');
        if (title) title.textContent = '更换图标 · ' + app.label;
        const box = document.getElementById('hs-icon-preview');
        if (box) {
            const custom = icons[key];
            box.className = 'hs-app-icon' + (custom ? ' hs-app-icon-custom' : '');
            box.innerHTML = custom ? `<img src="${esc(custom)}" alt="">` : `<i class="fas ${app.icon}"></i>`;
        }
        const reset = document.getElementById('hs-icon-reset');
        if (reset) reset.style.opacity = icons[key] ? '1' : '.45';
        iconModal.classList.remove('hs-hidden');
    }

    function closeIconModal() {
        if (iconModal) iconModal.classList.add('hs-hidden');
    }

    /* ---------------- 事件 ---------------- */
    let pressTimer = null;
    let pressStart = null;
    let pressApp = null;
    let longPressFired = false;

    /* ---------------- 分页 ---------------- */
    let currentPage = 1;
    let swipeStart = null;

    function updateDots() {
        const dots = document.getElementById('hs-dots');
        if (!dots) return;
        Array.prototype.forEach.call(dots.children, (d, i) => {
            d.classList.toggle('active', i === currentPage - 1);
        });
    }

    // 改成原生横向滚动：手机上跟手、有惯性，不用整层位移做动画
    function setPage(n, smooth) {
        const pages = document.querySelectorAll('#hs-pager .hs-page').length || 1;
        currentPage = Math.min(Math.max(Number(n) || 1, 1), pages);
        const pager = document.getElementById('hs-pager');
        if (pager) {
            const left = (currentPage - 1) * pager.clientWidth;
            if (smooth === false) pager.scrollLeft = left;
            else if (typeof pager.scrollTo === 'function') {
                try { pager.scrollTo({ left: left, behavior: 'smooth' }); }
                catch (e) { pager.scrollLeft = left; }
            } else {
                pager.scrollLeft = left;
            }
        }
        updateDots();
    }

    function syncPageFromScroll() {
        const pager = document.getElementById('hs-pager');
        if (!pager) return;
        const w = pager.clientWidth;
        if (!w) return;
        const n = Math.round(pager.scrollLeft / w) + 1;
        const pages = document.querySelectorAll('#hs-pager .hs-page').length || 1;
        const page = Math.min(Math.max(n, 1), pages);
        if (page !== currentPage) {
            currentPage = page;
            updateDots();
        }
    }

    function startSwipe(e) {
        swipeStart = { x: e.clientX, y: e.clientY, t: Date.now() };
    }

    function endSwipe(e) {
        // 滚动交给浏览器原生处理，这里只在松手后对齐一次，防止停在两页中间
        if (!swipeStart) return;
        const dx = e.clientX - swipeStart.x;
        const dy = e.clientY - swipeStart.y;
        swipeStart = null;
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        setTimeout(() => {
            const pager = document.getElementById('hs-pager');
            if (!pager || !pager.clientWidth) return;
            const page = Math.round(pager.scrollLeft / pager.clientWidth) + 1;
            setPage(page);
        }, 120);
    }

    function cancelPress() {
        if (pressTimer) clearTimeout(pressTimer);
        pressTimer = null;
        pressStart = null;
    }

    function bind() {
        const swBtn = document.getElementById('hs-switch-btn');
        if (swBtn) swBtn.addEventListener('click', () => { openSwitchMenu(); });

        const grid = document.getElementById('hs-pager');
        grid.addEventListener('click', (e) => {
            if (longPressFired) { longPressFired = false; return; }
            const btn = e.target.closest('[data-app]');
            if (!btn) return;
            const app = APPS.find(a => a.key === btn.dataset.app);
            if (app) {
                try {
                    const r = app.action();
                    if (r && typeof r.catch === 'function') r.catch(err => console.error('[home] 打开失败', err));
                } catch (err) { console.error('[home] 打开失败', err); }
            }
        });

        // 长按 / 右键 → 换图标
        grid.addEventListener('pointerdown', (e) => {
            startSwipe(e);
            const btn = e.target.closest('[data-app]');
            if (!btn) return;
            cancelPress();
            pressApp = btn.dataset.app;
            pressStart = { x: e.clientX, y: e.clientY };
            longPressFired = false;
            pressTimer = setTimeout(() => {
                longPressFired = true;
                if (pressApp) openIconModal(pressApp);
            }, 550);
        });

        grid.addEventListener('pointermove', (e) => {
            if (!pressStart) return;
            if (Math.abs(e.clientX - pressStart.x) > 10 || Math.abs(e.clientY - pressStart.y) > 10) cancelPress();
        });

        ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => {
            grid.addEventListener(ev, cancelPress);
        });

        // 左右滑动换页（原生滚动，这里只同步圆点）
        grid.addEventListener('scroll', syncPageFromScroll, { passive: true });
        grid.addEventListener('pointerup', endSwipe);
        grid.addEventListener('pointercancel', () => { swipeStart = null; });
        grid.addEventListener('pointerleave', () => { swipeStart = null; });

        const dots = document.getElementById('hs-dots');
        if (dots) {
            dots.addEventListener('click', (e) => {
                const i = Array.prototype.indexOf.call(dots.children, e.target);
                if (i >= 0) setPage(i + 1);
            });
        }

        grid.addEventListener('contextmenu', (e) => {
            const btn = e.target.closest('[data-app]');
            if (!btn) return;
            e.preventDefault();
            openIconModal(btn.dataset.app);
        });

        // 头像组件：长按换背景
        const hero = document.getElementById('hs-hero');
        if (hero) {
            let heroTimer = null;
            hero.addEventListener('pointerdown', (e) => {
                if (e.target.closest('#hs-days-btn, .hs-avatar, .hs-names')) return;
                if (heroTimer) clearTimeout(heroTimer);
                heroTimer = setTimeout(() => {
                    heroTimer = null;
                    openHeroBgModal();
                }, 600);
            });
            ['pointerup', 'pointercancel', 'pointerleave', 'pointermove'].forEach(ev => {
                hero.addEventListener(ev, (e) => {
                    if (ev === 'pointermove' && e.target.closest('#hs-days-btn, .hs-avatar')) return;
                    if (heroTimer) { clearTimeout(heroTimer); heroTimer = null; }
                });
            });
            hero.addEventListener('contextmenu', (e) => {
                if (e.target.closest('#hs-days-btn, .hs-avatar')) return;
                e.preventDefault();
                openHeroBgModal();
            });
        }

        const stepsW = document.getElementById('hs-steps-widget');
        if (stepsW) stepsW.addEventListener('click', () => openTool('openSteps'));
        const careW = document.getElementById('hs-care-widget');
        if (careW) careW.addEventListener('click', () => openTool('openCare'));

        const daysBtn = document.getElementById('hs-days-btn');
        if (daysBtn) daysBtn.addEventListener('click', openDateModal);

        // 名字：点「我」改自己的名字
        const nameMeEl = document.getElementById('hs-name-me');
        if (nameMeEl) {
            nameMeEl.classList.add('hs-name-editable');
            nameMeEl.title = '点一下改我的名字';
            nameMeEl.addEventListener('click', openNameModal);
        }

        // 头像：点一下走原来的头像上传弹窗
        const meBox = document.getElementById('hs-avatar-me');
        const taBox = document.getElementById('hs-avatar-ta');
        if (meBox) {
            meBox.title = '点击更换我的头像';
            meBox.classList.add('hs-avatar-clickable');
            meBox.addEventListener('click', () => clickLegacyAvatar('my-avatar'));
        }
        if (taBox) {
            taBox.title = '点击更换梦角的头像';
            taBox.classList.add('hs-avatar-clickable');
            taBox.addEventListener('click', () => clickLegacyAvatar('partner-avatar'));
        }
        watchAvatars();

        // 长按主页空白处 / 右键 → 换背景
        screen.addEventListener('pointerdown', (e) => {
            if (e.target.closest('button, input, .hs-modal, .hs-app, .hs-avatar, .hs-days, .hs-widget')) return;
            if (bgPressTimer) clearTimeout(bgPressTimer);
            bgPressStart = { x: e.clientX, y: e.clientY };
            bgPressFired = false;
            bgPressTimer = setTimeout(() => {
                bgPressFired = true;
                openBgModal();
            }, 600);
        });
        screen.addEventListener('pointermove', (e) => {
            if (!bgPressStart) return;
            if (Math.abs(e.clientX - bgPressStart.x) > 12 || Math.abs(e.clientY - bgPressStart.y) > 12) {
                if (bgPressTimer) clearTimeout(bgPressTimer);
                bgPressTimer = null;
                bgPressStart = null;
            }
        });
        ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => {
            screen.addEventListener(ev, () => {
                if (bgPressTimer) clearTimeout(bgPressTimer);
                bgPressTimer = null;
                bgPressStart = null;
            });
        });
        screen.addEventListener('contextmenu', (e) => {
            if (e.target.closest('button, input, .hs-app, .hs-avatar, .hs-days, .hs-widget')) return;
            e.preventDefault();
            openBgModal();
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                closeDateModal();
                closeNameModal();
                closeIconModal();
                closeBgModal();
                closeHeroBgModal();
            }
        });

        // 头部“主页”按钮
        ensureHeaderButton();
    }

    function ensureHeaderButton() {
        if (document.getElementById('home-btn')) return;
        const actions = document.querySelector('.header-actions');
        if (!actions) return;
        const btn = document.createElement('button');
        btn.id = 'home-btn';
        btn.className = 'action-btn';
        btn.title = '主页';
        btn.innerHTML = '<i class="fas fa-house"></i>';
        btn.addEventListener('click', () => show());
        actions.insertBefore(btn, actions.firstChild);
    }

    /* ---------------- 对外 ---------------- */
    function refreshWidgets() {
        if (window.HomeTools && typeof window.HomeTools.refresh === 'function') {
            try { window.HomeTools.refresh(); } catch (e) {}
        }
    }

    function show() {
        if (!screen) return;
        loadIcons();
        loadBg();
        loadHeroBg();
        applyBg();
        applyHeroBg();
        renderGrid();
        renderHero();
        setPage(1);
        watchAvatars();
        tickClock();
        refreshWidgets();
        screen.classList.remove('hs-hidden');
    }

    function hide() {
        if (!screen) return;
        screen.classList.add('hs-hidden');
    }

    async function initHomeScreen() {
        loadIcons();
        loadBg();
        loadHeroBg();
        build();
        applyBg();
        applyHeroBg();
        ensureHomeOwner();
        /* 换过聊天对象就先跟过去，再按这个人取天数，别拿上一个人的 */
        syncOwnerToSession();
        await loadDate();
        renderHero();
        setPage(1);
        watchAvatars();
        tickClock();
        setInterval(tickClock, 30000);
        setInterval(refreshWidgets, 30000);

        // 立即挂出主页：欢迎屏 / 开屏声明层级更高，会自然盖住它
        show();
    }

    window.initHomeScreen = initHomeScreen;
    window.showHome = show;
    window.hideHome = hide;
    window.HomeScreen = {
        show,
        hide,
        refresh: renderHero,
        /* 切聊天对象不再动主页：主页是谁只由右上角三条杠决定 */
        refreshSession: async () => {
            ensureHomeOwner();
            syncOwnerToSession();
            await loadDate();
            renderHero();
        },
        bindHeaderButton: ensureHeaderButton
    };
})();
