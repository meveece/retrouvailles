/**
 * typewriter.js —— 打字机
 *
 * 主页上一个复古打字机，打开是一张纸 + 一台机器。
 * 他自己会凑过来，随手在纸上敲一串字母：字一个个落下来，键跟着按下去，
 * 敲满一行纸会往左挪一点，换行时归位。轻点纸可以换一张。
 */
(function () {
    'use strict';

    const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const ROWS = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
    const MAX_LINES = 8;
    const LINE_CHARS = 24;

    let sheet = null;
    let linesBox = null;
    let paper = null;
    let keysBox = null;
    let spaceKey = null;
    let curLine = null;
    let col = 0;
    let lineCount = 0;
    let running = false;
    let timer = null;
    let keyTimer = null;
    let bound = false;

    function build() {
        if (sheet) return sheet;
        sheet = document.createElement('div');
        sheet.id = 'tw-sheet';
        sheet.className = 'tw-hidden';
        sheet.innerHTML = `
            <div class="tw-stage">
                <div class="tw-head">
                    <div class="tw-title">打 字 机</div>
                    <button class="tw-close" id="tw-close" aria-label="关闭"><i class="fas fa-times"></i></button>
                </div>
                <div class="tw-desk">
                    <div class="tw-paper" id="tw-paper">
                        <div class="tw-lines" id="tw-lines"></div>
                    </div>
                    <div class="tw-machine">
                        <div class="tw-platen">
                            <span class="tw-knob"></span>
                            <span class="tw-roller"></span>
                            <span class="tw-knob"></span>
                        </div>
                        <div class="tw-body">
                            <div class="tw-plate"></div>
                            <div class="tw-keys" id="tw-keys"></div>
                        </div>
                    </div>
                </div>
                <div class="tw-foot">
                    <button class="tw-type-btn" id="tw-type-btn">开始打字</button>
                    <div class="tw-foot-hint">轻点纸 · 换一张</div>
                </div>
            </div>`;
        document.body.appendChild(sheet);

        linesBox = document.getElementById('tw-lines');
        paper = document.getElementById('tw-paper');
        keysBox = document.getElementById('tw-keys');

        ROWS.forEach((row, i) => {
            const line = document.createElement('div');
            line.className = 'tw-krow';
            if (i === 1) line.style.paddingLeft = '10px';
            if (i === 2) line.style.paddingLeft = '20px';
            row.split('').forEach(ch => {
                const b = document.createElement('span');
                b.className = 'tw-key';
                b.dataset.k = ch;
                b.textContent = ch;
                line.appendChild(b);
            });
            keysBox.appendChild(line);
        });
        const last = document.createElement('div');
        last.className = 'tw-krow';
        spaceKey = document.createElement('span');
        spaceKey.className = 'tw-key tw-key-space';
        spaceKey.dataset.k = ' ';
        last.appendChild(spaceKey);
        keysBox.appendChild(last);

        return sheet;
    }

    /* ---------- 键盘 ---------- */
    function pressKey(ch) {
        if (!keysBox) return;
        const target = ch === ' '
            ? spaceKey
            : keysBox.querySelector('.tw-key[data-k="' + ch + '"]');
        if (target) {
            target.classList.add('is-down');
            setTimeout(() => target.classList.remove('is-down'), 110);
        }
        /* 另一只手也偶尔搭一下键 */
        if (keyTimer) clearTimeout(keyTimer);
        keyTimer = setTimeout(() => {
            const all = keysBox.querySelectorAll('.tw-key');
            const k = all[Math.floor(Math.random() * all.length)];
            if (!k || k === target) return;
            k.classList.add('is-down');
            setTimeout(() => k.classList.remove('is-down'), 90);
        }, 60);
    }

    /* ---------- 纸 ---------- */
    function resetPaper() {
        if (!linesBox) return;
        linesBox.innerHTML = '';
        curLine = null;
        col = 0;
        lineCount = 0;
        if (paper) paper.style.transform = 'translateX(0)';
    }

    function newLine() {
        curLine = document.createElement('div');
        curLine.className = 'tw-line';
        linesBox.appendChild(curLine);
        col = 0;
        lineCount++;
        if (paper) paper.style.transform = 'translateX(0)';
        if (lineCount > MAX_LINES) {
            const first = linesBox.firstChild;
            if (first) {
                first.classList.add('tw-line-out');
                setTimeout(() => { try { first.remove(); } catch (e) { } }, 260);
                lineCount--;
            }
        }
    }

    function putChar(ch) {
        if (!curLine || col >= LINE_CHARS) newLine();
        const span = document.createElement('span');
        span.className = 'tw-ch';
        span.textContent = ch;
        curLine.appendChild(span);
        col++;
        if (paper && ch !== ' ') {
            paper.style.transform = 'translateX(' + (-Math.min(col, LINE_CHARS) * 0.3).toFixed(1) + 'px)';
        }
    }

    /* ---------- 他自己敲 ---------- */
    function randomChar() {
        const last = curLine && curLine.lastChild ? curLine.lastChild.textContent : '';
        if (last !== ' ' && Math.random() < 0.14) return ' ';
        let ch = LETTERS[Math.floor(Math.random() * LETTERS.length)];
        if (Math.random() < 0.18) ch = ch.toLowerCase();
        return ch;
    }

    function step() {
        if (!running) return;
        const ch = randomChar();
        if (ch === ' ' && (!curLine || col === 0)) {
            timer = setTimeout(step, 200);
            return;
        }
        putChar(ch);
        pressKey(ch);
        let delay = 190 + Math.random() * 330;
        if (Math.random() < 0.08) delay += 600 + Math.random() * 900;   // 偶尔停下来想一下
        if (col >= LINE_CHARS) delay += 420;                            // 换行前顿一下
        timer = setTimeout(step, delay);
    }

    function hasPaper() {
        return lineCount > 0 || (curLine && curLine.childNodes.length > 0);
    }

    function kick() {
        if (timer) clearTimeout(timer);
        timer = setTimeout(step, 300 + Math.random() * 600);
    }

    function start() {
        stop();
        running = true;
        resetPaper();
        kick();
        syncBtn();
    }

    /* 接着当前这张纸继续打，不清空已有内容 */
    function resume() {
        running = true;
        kick();
        syncBtn();
    }

    function stop() {
        running = false;
        if (timer) { clearTimeout(timer); timer = null; }
        if (keyTimer) { clearTimeout(keyTimer); keyTimer = null; }
        syncBtn();
    }

    /* ---------- 触发按钮文案 ---------- */
    function syncBtn() {
        const btn = document.getElementById('tw-type-btn');
        if (!btn) return;
        if (running) btn.textContent = '停一下';
        else if (hasPaper()) btn.textContent = '继续';
        else btn.textContent = '开始打字';
        btn.classList.toggle('is-on', running);
    }

    function toggleType() {
        if (running) stop();
        else if (hasPaper()) resume();
        else start();
    }

    /* ---------- 开关 ---------- */
    function bind() {
        if (bound) return;
        bound = true;
        document.getElementById('tw-close').addEventListener('click', close);
        document.getElementById('tw-type-btn').addEventListener('click', toggleType);
        sheet.addEventListener('click', (e) => { if (e.target === sheet) close(); });
        paper.addEventListener('click', () => {
            resetPaper();
            if (running) kick();
            syncBtn();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && sheet && !sheet.classList.contains('tw-hidden')) close();
        });
    }

    function open() {
        build();
        bind();
        sheet.classList.remove('tw-hidden');
        /* 打开先不自动敲，点一下「开始打字」对方才打 */
        stop();
        resetPaper();
        syncBtn();
    }

    function close() {
        if (!sheet) return;
        sheet.classList.add('tw-hidden');
        stop();
    }

    window.Typewriter = { open: open, close: close };
})();
