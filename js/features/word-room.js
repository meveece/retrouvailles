/**
 * word-room.js —— 背单词
 *
 * 主页上的单词本：卡片翻词，标认识 / 不熟，只刷不熟的词，可自己加词。
 * 一轮过完后，梦角按这轮的掌握度发一条评价到聊天里。
 * 词库纯本地存储（会话隔离，IndexedDB 优先、localStorage 兜底），不联网。
 */
(function () {
    'use strict';

    /* 内置示例词：回复库没加词时先有一批四级高频可以背 */
    var DEFAULT_LIB = [
        { id: 'w1',  word: 'abandon',  phonetic: '/əˈbændən/',      meaning: 'v. 放弃；抛弃',       example: 'He abandoned his plan at last.' },
        { id: 'w2',  word: 'benefit',  phonetic: '/ˈbenɪfɪt/',      meaning: 'n. 益处；v. 有益于',   example: 'Exercise benefits your health.' },
        { id: 'w3',  word: 'concept',  phonetic: '/ˈkɒnsept/',      meaning: 'n. 概念；观念',       example: 'The concept of freedom is hard to explain.' },
        { id: 'w4',  word: 'despite',  phonetic: '/dɪˈspaɪt/',       meaning: 'prep. 尽管',          example: 'Despite the rain, they went out.' },
        { id: 'w5',  word: 'efficient',phonetic: '/ɪˈfɪʃnt/',       meaning: 'adj. 高效的',          example: 'This system is much more efficient.' },
        { id: 'w6',  word: 'familiar',  phonetic: '/fəˈmɪliə(r)/',   meaning: 'adj. 熟悉的',          example: 'His face looks familiar to me.' },
        { id: 'w7',  word: 'genuine',   phonetic: '/ˈdʒenjuɪn/',     meaning: 'adj. 真正的；真诚的', example: 'She showed genuine interest.' },
        { id: 'w8',  word: 'hesitate',   phonetic: '/ˈhezɪteɪt/',     meaning: 'v. 犹豫',              example: 'Don’t hesitate to ask me.' },
        { id: 'w9',  word: 'intense',   phonetic: '/ɪnˈtens/',        meaning: 'adj. 强烈的；紧张的', example: 'The pain was intense.' },
        { id: 'w10', word: 'justify',    phonetic: '/ˈdʒʌstɪfaɪ/',    meaning: 'v. 证明…正当',         example: 'Nothing can justify this rudeness.' },
        { id: 'w11', word: 'knowledge', phonetic: '/ˈnɒlɪdʒ/',       meaning: 'n. 知识；了解',        example: 'Knowledge comes from practice.' },
        { id: 'w12', word: 'lecture',   phonetic: '/ˈlektʃə(r)/',     meaning: 'n. 讲座；讲课',        example: 'The lecture was very interesting.' }
    ];

    var PRAISE = [
        '今天这组词你记得很牢，看得出来是认真背了，继续保持。',
        '几乎全认识，挺厉害的，明天我们再加点新词。',
        '背得不错，这些词已经进你脑子里啦，我替你高兴。',
        '全对嘛，看来昨晚没少下功夫，真棒。',
        '这组词掌握得很稳，抽哪个你都认得，继续保持这个状态。',
        '记这么熟，要不要再来一组？我陪着你。'
    ];
    var ENCOURAGE = [
        '还可以，有几个容易混的，回头再看一眼就稳了。',
        '大部分都记住了，剩下的别着急，明天再过一遍。',
        '还行，错的那几个我帮你记着，下次重点考你。',
        '差一点点就全对了，把混的那两个分清就好。',
        '记住大半了，错的几个多读两遍就补上。'
    ];
    var COMFORT = [
        '今天有点吃力也没关系，我们慢慢背，一天记几个也是进步。',
        '别灰心，这些词本来就难，多看几次自然就熟了。',
        '今天先到这儿，休息一下，明天我陪你重新过一遍。',
        '记住的不多，但能坐下来背就已经不错了，别急。',
        '这组偏难，混个脸熟也算数，明天再巩固一轮。'
    ];
    var LOW = [
        '这组词你基本都没认出来，是不是刚才分心了？别急，我们再看一遍。',
        '错得有点多，先别背新的，把这几个词多读几次再说。',
        '今天这些词难为你了，几乎都没记住，明天我陪你重头来过。',
        '看来这组词还没进脑子，别灰心，先混个眼熟也是进步。',
        '大部分都选错了，没关系，我们放慢速度，一个一个来。'
    ];

    var LIB = null;
    var LIB_DIRTY = false;
    var LIB_KEY = null;

    var mask = null;
    var queue = [];          /* 本轮要过的词（引用 LIB 里的对象） */
    var cur = 0;
    var knowCount = 0;
    var unknownCount = 0;
    var filter = 'all';      /* all / unknown / new */
    var flipped = false;
    var finished = false;

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    function clone(x) { return JSON.parse(JSON.stringify(x)); }

    function libKey() {
        try { return getStorageKey('wordLib') || null; } catch (e) { return null; }
    }

    function idb() {
        try { return (typeof localforage !== 'undefined') ? localforage : null; } catch (e) { return null; }
    }

    function idbKey() {
        var k = libKey();
        return (k || 'wordLib') + '__idb';
    }

    function readLocal() {
        var k = libKey();
        if (!k) return null;
        try {
            var r = JSON.parse(localStorage.getItem(k) || 'null');
            return Array.isArray(r) ? r : null;
        } catch (e) { return null; }
    }

    function loadLib() {
        var k = libKey();
        if (LIB && LIB_KEY !== k) { LIB = null; LIB_DIRTY = false; }
        if (LIB) return clone(LIB);
        var local = readLocal();
        if (local) { LIB = local; LIB_KEY = k; return clone(local); }
        if (!k) return clone(DEFAULT_LIB);
        LIB = clone(DEFAULT_LIB);
        LIB_KEY = k;
        return clone(DEFAULT_LIB);
    }

    function saveLib(list) {
        var data = clone(list);
        LIB = data;
        LIB_DIRTY = true;
        var k = libKey();
        LIB_KEY = k;
        var localOk = false;
        if (k) {
            var text = JSON.stringify(data);
            try {
                localStorage.setItem(k, text);
                localOk = localStorage.getItem(k) === text;
            } catch (e) { localOk = false; }
        }
        var store = idb();
        if (store) {
            try { store.setItem(idbKey(), data); return true; } catch (e) { }
        }
        return localOk;
    }

    function partnerName() {
        try { if (typeof settings !== 'undefined' && settings.partnerName) return settings.partnerName; } catch (e) { }
        return '对方';
    }

    function notify(t) {
        try {
            if (typeof showNotification === 'function') showNotification(t, 'info', 2200);
            else if (window.showNotification) window.showNotification(t, 'info', 2200);
        } catch (e) { }
    }

    function addMsg(msg) {
        try {
            if (typeof addMessage === 'function') addMessage(msg);
            else if (typeof window.addMessage === 'function') window.addMessage(msg);
        } catch (e) { }
    }

    function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

    /* 按认识率分四档挑评语池：夸 / 鼓励 / 督促 / 都不对 */
    function pickPool(rate) {
        if (rate >= 0.85) return PRAISE;
        if (rate >= 0.6) return ENCOURAGE;
        if (rate >= 0.3) return COMFORT;
        return LOW;
    }

    function refreshStore() {
        try { if (typeof saveData === 'function') saveData(); } catch (e) { }
    }

    /* ---------- 队列 ---------- */
    function buildQueue() {
        var lib = loadLib();
        var pool = lib.filter(function (w) {
            if (filter === 'unknown') return w.status === 'unknown';
            if (filter === 'new') return !w.status || w.status === 'new';
            return true;
        });
        /* 洗牌：每次进来顺序不一样 */
        for (var i = pool.length - 1; i > 0; i--) {
            var j = Math.floor(Math.random() * (i + 1));
            var t = pool[i]; pool[i] = pool[j]; pool[j] = t;
        }
        queue = pool;
        cur = 0;
        knowCount = 0;
        unknownCount = 0;
        finished = false;
    }

    function currentWord() { return queue[cur] || null; }

    /* ---------- 渲染 ---------- */
    function el(id) { return mask.querySelector('#' + id); }

    function renderCard() {
        var card = el('wd-card');
        var progress = el('wd-progress');
        var actRow = el('wd-actions');
        var finish = el('wd-finish');
        var list = el('wd-list');

        if (finished) {
            card.style.display = 'none';
            actRow.style.display = 'none';
            finish.style.display = 'flex';
            list.style.display = 'none';
            var rate = queue.length ? knowCount / queue.length : 0;
            var pool = pickPool(rate);
            var line = pick(pool);
            el('wd-finish-count').textContent = '认识 ' + knowCount + ' / 共 ' + queue.length;
            el('wd-finish-line').textContent = line;
            return;
        }

        finish.style.display = 'none';
        list.style.display = 'flex';

        var w = currentWord();
        if (!w) {
            card.style.display = 'none';
            actRow.style.display = 'none';
            el('wd-empty').style.display = 'flex';
            progress.textContent = '没有要背的词';
            return;
        }
        el('wd-empty').style.display = 'none';
        card.style.display = 'block';
        actRow.style.display = 'flex';
        progress.textContent = (cur + 1) + ' / ' + queue.length;

        flipped = false;
        card.classList.remove('is-flipped');
        el('wd-front-word').textContent = w.word;
        el('wd-front-phonetic').textContent = w.phonetic || '';
        el('wd-back-meaning').textContent = w.meaning || '';
        el('wd-back-example').textContent = w.example || '';
    }

    function renderList() {
        var list = el('wd-list');
        var lib = loadLib();
        if (!lib.length) { list.innerHTML = '<div class="wd-empty-inline">词库是空的，点下面「加词」自己添几个。</div>'; return; }
        list.innerHTML = lib.map(function (w) {
            var tag = w.status === 'know' ? '已认识' : (w.status === 'unknown' ? '不熟' : '新学');
            var tagCls = w.status === 'know' ? 'wd-tag-know' : (w.status === 'unknown' ? 'wd-tag-unknown' : 'wd-tag-new');
            return '<div class="wd-item" data-id="' + esc(w.id) + '">' +
                '<div class="wd-item-main"><b>' + esc(w.word) + '</b><em>' + esc(w.meaning || '') + '</em></div>' +
                '<span class="wd-tag ' + tagCls + '">' + tag + '</span>' +
                '<button class="wd-mini wd-x" data-del="' + esc(w.id) + '" title="删除"><i class="fas fa-xmark"></i></button>' +
                '</div>';
        }).join('');
    }

    function renderAll() {
        renderCard();
        renderList();
    }

    /* ---------- 标记 ---------- */
    function mark(status) {
        var w = currentWord();
        if (!w) return;
        w.status = status;
        if (status === 'know') knowCount++; else unknownCount++;
        var lib = loadLib();
        var mine = lib.filter(function (x) { return x.id === w.id; })[0];
        if (mine) mine.status = status;
        saveLib(lib);
        cur++;
        if (cur >= queue.length) finishRound();
        else renderCard();
    }

    function finishRound() {
        finished = true;
        renderCard();
        /* 梦角把这轮评价发到聊天 */
        var rate = queue.length ? knowCount / queue.length : 0;
        var pool = pickPool(rate);
        var line = pick(pool);
        setTimeout(function () {
            addMsg({
                id: Date.now() + Math.random(),
                sender: partnerName(),
                text: line,
                timestamp: new Date(),
                status: 'received',
                type: 'normal',
                favorited: false,
                note: null
            });
            refreshStore();
        }, 900 + Math.random() * 800);
    }

    /* ---------- 加词 ---------- */
    function submitAdd() {
        var word = el('wd-in-word').value.trim();
        if (!word) { notify('先写单词'); return; }
        var phonetic = el('wd-in-phonetic').value.trim();
        var meaning = el('wd-in-meaning').value.trim();
        var example = el('wd-in-example').value.trim();
        var lib = loadLib();
        var id = 'u' + Date.now().toString(36) + Math.floor(Math.random() * 1000);
        lib.push({ id: id, word: word, phonetic: phonetic, meaning: meaning, example: example, status: 'new' });
        saveLib(lib);
        el('wd-in-word').value = '';
        el('wd-in-phonetic').value = '';
        el('wd-in-meaning').value = '';
        el('wd-in-example').value = '';
        el('wd-add-form').style.display = 'none';
        notify('已加入词库');
        buildQueue();
        renderAll();
    }

    /* ---------- 批量导入 ---------- */
    function parseBatch(text) {
        var rows = String(text || '').split(/\r?\n/);
        var out = [];
        rows.forEach(function (line) {
            line = line.trim();
            if (!line) return;
            var parts = line.split(/[|｜,，、;；\t]/).map(function (s) { return s.trim(); });
            var word = parts[0] || '';
            if (!word) return;
            out.push({
                word: word,
                phonetic: parts[1] || '',
                meaning: parts[2] || '',
                example: parts[3] || ''
            });
        });
        return out;
    }

    function importBatch() {
        var text = el('wd-batch-text').value;
        var rows = parseBatch(text);
        if (!rows.length) { notify('先粘贴要导入的单词'); return; }
        var lib = loadLib();
        var exist = {};
        lib.forEach(function (w) { exist[w.word.toLowerCase()] = true; });
        var added = 0, skipped = 0;
        rows.forEach(function (r) {
            var key = r.word.toLowerCase();
            if (exist[key]) { skipped++; return; }
            exist[key] = true;
            lib.push({
                id: 'u' + Date.now().toString(36) + Math.floor(Math.random() * 100000) + added,
                word: r.word, phonetic: r.phonetic, meaning: r.meaning, example: r.example, status: 'new'
            });
            added++;
        });
        saveLib(lib);
        el('wd-batch-text').value = '';
        el('wd-batch-form').style.display = 'none';
        notify('新增 ' + added + ' 条' + (skipped ? '，跳过重复 ' + skipped + ' 条' : ''));
        buildQueue();
        renderAll();
    }

    function delWord(id) {
        var lib = loadLib().filter(function (w) { return w.id !== id; });
        saveLib(lib);
        buildQueue();
        renderAll();
        notify('删掉了');
    }

    /* ---------- 面板 ---------- */
    function build() {
        if (mask) return mask;
        mask = document.createElement('div');
        mask.className = 'wd-mask';
        mask.innerHTML =
            '<div class="wd-card">' +
                '<div class="wd-head">' +
                    '<div class="wd-title">单词本</div>' +
                    '<button class="wd-close" id="wd-close" aria-label="关闭"><i class="fas fa-times"></i></button>' +
                '</div>' +
                '<div class="wd-chips" id="wd-chips">' +
                    '<button class="wd-chip is-on" data-f="all">全部</button>' +
                    '<button class="wd-chip" data-f="unknown">不熟</button>' +
                    '<button class="wd-chip" data-f="new">新学</button>' +
                '</div>' +
                '<div class="wd-progress" id="wd-progress"></div>' +

                '<div class="wd-card-flip" id="wd-card">' +
                    '<div class="wd-face wd-front">' +
                        '<div class="wd-front-word" id="wd-front-word"></div>' +
                        '<div class="wd-front-phonetic" id="wd-front-phonetic"></div>' +
                        '<div class="wd-flip-hint">点卡片看释义</div>' +
                    '</div>' +
                    '<div class="wd-face wd-back">' +
                        '<div class="wd-back-meaning" id="wd-back-meaning"></div>' +
                        '<div class="wd-back-example" id="wd-back-example"></div>' +
                    '</div>' +
                '</div>' +
                '<div class="wd-empty" id="wd-empty"></div>' +

                '<div class="wd-actions" id="wd-actions">' +
                    '<button class="wd-btn wd-btn-unknown" id="wd-btn-unknown">不熟</button>' +
                    '<button class="wd-btn wd-btn-know" id="wd-btn-know">认识</button>' +
                '</div>' +

                '<div class="wd-finish" id="wd-finish">' +
                    '<div class="wd-finish-count" id="wd-finish-count"></div>' +
                    '<div class="wd-finish-line" id="wd-finish-line"></div>' +
                    '<div class="wd-finish-acts">' +
                        '<button class="wd-btn wd-btn-ghost" id="wd-btn-again">再来一组</button>' +
                        '<button class="wd-btn wd-btn-know" id="wd-btn-done">关闭</button>' +
                    '</div>' +
                '</div>' +

                '<div class="wd-list" id="wd-list"></div>' +

                '<div class="wd-foot">' +
                    '<button class="wd-add" id="wd-btn-add"><i class="fas fa-plus"></i> 加词</button>' +
                    '<button class="wd-add" id="wd-btn-batch"><i class="fas fa-list-ul"></i> 批量导入</button>' +
                '</div>' +
                '<div class="wd-add-form" id="wd-add-form">' +
                    '<input class="wd-input" id="wd-in-word" placeholder="单词，如 abandon">' +
                    '<input class="wd-input" id="wd-in-phonetic" placeholder="音标（可留空）">' +
                    '<input class="wd-input" id="wd-in-meaning" placeholder="中文释义">' +
                    '<input class="wd-input" id="wd-in-example" placeholder="例句（可留空）">' +
                    '<div class="wd-row"><button class="wd-btn wd-btn-know" id="wd-in-save">保存</button></div>' +
                '</div>' +
                '<div class="wd-add-form" id="wd-batch-form">' +
                    '<textarea class="wd-input wd-textarea" id="wd-batch-text" rows="6" placeholder="每行一条，用 | 分隔：单词 | 音标 | 释义 | 例句&#10;音标、例句可留空，例如：&#10;abandon | /əˈbændən/ | v. 放弃；抛弃 | He abandoned his plan.&#10;benefit | /ˈbenɪfɪt/ | n. 益处 | Exercise benefits your health."></textarea>' +
                    '<div class="wd-batch-hint">重复的单词会自动跳过；只填了单词也能导入。</div>' +
                    '<div class="wd-row"><button class="wd-btn wd-btn-know" id="wd-batch-save">导入</button></div>' +
                '</div>' +
            '</div>';
        document.body.appendChild(mask);
        return mask;
    }

    function bind() {
        el('wd-close').addEventListener('click', close);
        mask.addEventListener('click', function (e) { if (e.target === mask) close(); });

        el('wd-card').addEventListener('click', function () {
            flipped = !flipped;
            el('wd-card').classList.toggle('is-flipped', flipped);
        });

        el('wd-btn-know').addEventListener('click', function () { mark('know'); });
        el('wd-btn-unknown').addEventListener('click', function () { mark('unknown'); });

        Array.prototype.forEach.call(mask.querySelectorAll('.wd-chip'), function (c) {
            c.addEventListener('click', function () {
                filter = c.dataset.f;
                Array.prototype.forEach.call(mask.querySelectorAll('.wd-chip'), function (x) { x.classList.remove('is-on'); });
                c.classList.add('is-on');
                buildQueue();
                renderAll();
            });
        });

        el('wd-list').addEventListener('click', function (e) {
            var del = e.target.closest('[data-del]');
            if (del) { delWord(del.dataset.del); }
        });

        el('wd-btn-add').addEventListener('click', function () {
            var form = el('wd-add-form');
            form.style.display = form.style.display === 'none' ? 'flex' : 'none';
            el('wd-batch-form').style.display = 'none';
        });
        el('wd-in-save').addEventListener('click', submitAdd);

        el('wd-btn-batch').addEventListener('click', function () {
            var form = el('wd-batch-form');
            form.style.display = form.style.display === 'none' ? 'flex' : 'none';
            el('wd-add-form').style.display = 'none';
        });
        el('wd-batch-save').addEventListener('click', importBatch);

        el('wd-btn-again').addEventListener('click', function () { buildQueue(); renderAll(); });
        el('wd-btn-done').addEventListener('click', close);

        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && mask && mask.style.display !== 'none') close();
        });
    }

    function open() {
        build();
        bind();
        mask.style.display = 'flex';
        buildQueue();
        renderAll();
    }

    function close() {
        if (!mask) return;
        mask.style.display = 'none';
    }

    window.WordRoom = { open: open, close: close };
})();
