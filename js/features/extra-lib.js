/**
 * extra-lib.js —— 摸鱼 / 情绪两本小册子 + 全站概率表
 *
 * 1) 情绪：他发字卡时按概率在右下角挂一个词（回复库 → 情绪 里可增删 + 总开关）
 * 2) 摸鱼：他在他的手机里偶尔走神（回复库 → 摸鱼 里可增删）
 * 3) 概率：全站所有「他会不会做这件事」的随机都收在这一张表里，他的手机 → 概率 里逐项调
 *
 * 概率优先读 settings.prob[key]，没设过就用这里的默认值。
 * 各功能模块用 BindProb(CFG, { 字段: '键' }) 把自己的常量接进来，
 * 之后只要读 CFG.字段，拿到的就是调过的值，业务代码不用改。
 */
(function () {
    'use strict';

    const DEFAULT_MOODS = ['心虚', '嘴硬', '走神', '有点困', '心软', '不太高兴', '忍着笑', '在忙别的'];
    const DEFAULT_FISH = [
        '刷了会儿短视频',
        '去接水，站窗边发了会儿呆',
        '趴在桌上睡了十分钟',
        '偷偷看比分',
        '下楼买了杯咖啡',
        '把桌面上的东西挨个摆了一遍',
        '在群里跟同事扯淡',
        '看了半小时猫的视频'
    ];

    function clean(arr) {
        return Array.isArray(arr)
            ? arr.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim())
            : [];
    }

    function libOf(name) {
        try { return clean(window[name]); } catch (e) { return []; }
    }

    function pick(arr) {
        if (!arr || !arr.length) return '';
        return arr[Math.floor(Math.random() * arr.length)];
    }

    function moodOn() {
        try { return settings.moodOn !== false; } catch (e) { return true; }
    }

    function setMoodOn(on) {
        try {
            settings.moodOn = !!on;
            if (typeof saveData === 'function') saveData();
        } catch (e) { }
    }

    /* 聊天里他的每条话，按 hpMood 掷一次要不要带情绪 */
    function rollMood() {
        try {
            if (!moodOn()) return '';
            if (Math.random() >= prob('hpMood', 0.45)) return '';
            return pick((typeof customMoods !== 'undefined' && Array.isArray(customMoods) && customMoods.length) ? customMoods : DEFAULT_MOODS);
        } catch (e) { return ''; }
    }

    /* ---------- 概率表 ---------- */
    /* k 是键，g 是分组，n 是名字，d 是默认值，t 是一句说明 */
    const PROBS = [
        /* 聊天 */
        { k: 'chatExtra', g: '聊天', n: '追加回复', d: 0.25, t: '回完一句，再补一条', p: 1 },
        { k: 'chatNoSend', g: '聊天', n: '他这句没发出去', d: 0.08, t: '打好了又没发，你这边只留一行淡字' },
        { k: 'chatMyMissed', g: '聊天', n: '我这句他没收到', d: 0.05, t: '你发出去的话，对方那边没收到' },
        { k: 'chatThird', g: '聊天', n: '一次回三条', d: 0.05, t: '已经多回一条时，再多回一条' },
        { k: 'chatQuote', g: '聊天', n: '引用你的话', d: 0.30, t: '把你上一句引在回复上面' },
        { k: 'chatPoke', g: '聊天', n: '拍一拍你', d: 0.03, t: '回着回着，顺手拍一拍' },
        { k: 'chatSticker', g: '聊天', n: '夹一张表情', d: 0.20, t: '用你表情包里的图回你' },
        { k: 'chatEmoji', g: '聊天', n: '夹一个 emoji', d: 0.20, t: '回话里带一个表情符号' },
        { k: 'chatReadNoReply', g: '聊天', n: '已读不回', d: 0.20, t: '看了不回；要先打开已读不回开关', p: 1 },
        { k: 'chatCompose', g: '聊天', n: '拼好卡', d: 0.14, t: '把两句话拼成一张卡发过来' },
        { k: 'chatMoney', g: '聊天', n: '红包或转账', d: 0.09, t: '回完话给你发个红包或转账', p: 1 },
        { k: 'chatPhoto', g: '聊天', n: '图片消息', d: 0.05, t: '从他手机相册里挑一张发给你', p: 1 },

        /* 他的手机 */
        { k: 'hpFail', g: '他的手机', n: '字卡没发出去', d: 0.14, t: '挑好一句，卡在半路没发出来' },
        { k: 'hpAlbum', g: '他的手机', n: '收藏照片', d: 0.55, t: '你在聊天里发的照片，他收进相册', p: 1 },
        { k: 'hpMood', g: '他的手机', n: '情绪标注', d: 0.45, t: '他发出来的字卡，右下角挂一个词', p: 1 },
        { k: 'hpFish', g: '他的手机', n: '摸鱼', d: 0.25, t: '过一会儿，他会不会又走神一次', p: 1 },
        { k: 'hpAskPass', g: '他的手机', n: '同意给你看手机', d: 0.52, t: '你说想看他手机，他点头' },
        { k: 'hpResetPass', g: '他的手机', n: '同意换锁屏密码', d: 0.55, t: '你给他一串密码，他愿意换' },

        /* 朋友圈 */
        { k: 'momentsPost', g: '朋友圈', n: '主动发布动态', d: 0.18, t: '每次刷新，他新发一条', p: 1 },
        { k: 'momentsReply', g: '朋友圈', n: '评论我的动态', d: 0.55, t: '你发了动态，他来留一句', p: 1 },
        { k: 'momentsCatch', g: '朋友圈', n: '顺手补一句', d: 0.16, t: '没被安排，也时不时来一句' },
        { k: 'momentsAdjustVis', g: '朋友圈', n: '改你的可见范围', d: 0.12, t: '仅自己可见的动态，他有概率改成公开或仅他可见', p: 1 },

        /* 邮箱 */
        { k: 'mailBack', g: '邮箱', n: '回信', d: 0.62, t: '你寄出去一封信，他回你', p: 1 },
        { k: 'mailNew', g: '邮箱', n: '主动写信', d: 0.50, t: '他主动写信过来', p: 1 },
        { k: 'mailBoot', g: '邮箱', n: '进站先寄一封', d: 0.06, t: '刚进来，他那边就有信到' },
        { k: 'mailTick', g: '邮箱', n: '隔一会儿再寄', d: 0.08, t: '之后每隔一阵，再来一封' },

        /* 来电 */
        { k: 'callIn', g: '来电', n: '主动来电', d: 0.25, t: '排到一次来电，他真的拨出来', p: 1 },
        { k: 'callHangup', g: '来电', n: '主动挂断', d: 0.10, t: '通话连上后，每一分多钟他有一次想挂', p: 1 },
        { k: 'callNoAnswer', g: '来电', n: '他没接你的', d: 0.35, t: '你打过去，他接不接' },
        { k: 'callMissed', g: '来电', n: '你自动未接', d: 0.30, t: '他打过来，你没接到' },

        /* 在线 */
        { k: 'presenceBoot', g: '在线', n: '进站他在线', d: 0.50, t: '刚进来时，他是不是亮着' },
        { k: 'presenceTick', g: '在线', n: '在线状态切换', d: 0.10, t: '过一阵，在线和离线换一下', p: 1 },

        /* 查岗与锁屏：面板只留四个总开关，细项全走默认值 */
        { k: 'patrolChance', g: '查岗与锁屏', n: '查岗概率', d: 0.05, t: '进站后掷一次，之后每隔一阵再掷一次；中了就来查你在干嘛', p: 1 },
        { k: 'lockChance', g: '查岗与锁屏', n: '锁屏概率', d: 0.10, t: '他甩锁屏警告、生气后真把屏锁上，都按这一个走', p: 1 },
        { k: 'ycTaAutoThrow', g: '查岗与锁屏', n: '主动发黄牌概率', d: 0.06, t: '他回完话，先动手甩一张黄牌给你', p: 1 },
        { k: 'trickSteal', g: '查岗与锁屏', n: '偷字卡概率', d: 0.11, t: '他把你刚说过的话原样当成自己的字卡再发一遍', p: 1 },
        { k: 'trickRecall', g: '查岗与锁屏', n: '撤回概率', d: 0.09, t: '他刚发的字卡过几秒自己收回去，留下「撤回了一条消息」', p: 1 },

        /* 他查岗的细项：不在面板摊开，走默认 */
        { k: 'patrolMeBoot', g: '他查岗', n: '进站就查一次', d: 0.04, t: '他问：刚才在干嘛', p: 1, hide: 1 },
        { k: 'patrolMeTick', g: '他查岗', n: '再次查岗', d: 0.05, t: '之后每隔一阵，又查一次', p: 1, hide: 1 },
        { k: 'patrolMePlea', g: '他查岗', n: '求饶被放过', d: 0.85, t: '你求饶，他信了', p: 1, hide: 1 },
        { k: 'patrolMeBusy', g: '他查岗', n: '说在忙他放过', d: 0.90, t: '卡片上点「我在忙」，他就不追问了', p: 1, hide: 1 },
        { k: 'patrolMeBusyLock', g: '他查岗', n: '锁屏上说在忙', d: 0.85, t: '屏被锁了说一句在忙，他提前开锁', p: 1, hide: 1 },
        { k: 'patrolMeAngry', g: '他查岗', n: '无视他就生气', d: 0.30, t: '你不理，他火起来', p: 1, hide: 1 },
        { k: 'patrolMeLock', g: '他查岗', n: '生气后锁屏', d: 0.30, t: '一生气，直接把屏锁上', p: 1, hide: 1 },
        { k: 'patrolMeLockPlea', g: '他查岗', n: '锁屏上求饶', d: 0.75, t: '锁屏上那一次求饶被放过', p: 1, hide: 1 },

        /* 提醒与状态 */
        { k: 'patrolWakeAccept', g: '提醒与状态', n: '接受起床提醒', d: 0.70, t: '他买不买你的闹钟' },
        { k: 'patrolSleepAccept', g: '提醒与状态', n: '接受睡觉提醒', d: 0.65, t: '你说该睡了，他听不听' },
        { k: 'patrolMealAccept', g: '提醒与状态', n: '接受吃饭提醒', d: 0.78, t: '你催他去吃，他去不去' },
        { k: 'patrolSelfState', g: '提醒与状态', n: '主动汇报状态', d: 0.10, t: '没头没尾来一句：在吃饭 / 困了', p: 1 },

        /* 拉黑 */
        { k: 'blockTaBoot', g: '拉黑', n: '进站就拉黑你', d: 0.06, t: '一进来，他先不动了' },
        { k: 'blockTaTick', g: '拉黑', n: '聊着聊着拉黑', d: 0.05, t: '聊够次数后，隔一阵掷一次' },
        { k: 'blockTaUnblock', g: '拉黑', n: '他自己放出来', d: 0.30, t: '过一会儿，他自己解开' },
        { k: 'blockAskUnblock', g: '拉黑', n: '你去求他解开', d: 0.55, t: '你找他说话，他松口' },
        { k: 'blockTaBeg', g: '拉黑', n: '他求你别拉黑', d: 0.45, t: '你拉黑他之后，他每分钟求一次' },
        { k: 'blockTaBegInstant', g: '拉黑', n: '一发现就求', d: 0.55, t: '刚被拉黑，几秒内就来求' },

        /* 离开聊天 */
        { k: 'leaveTaLeave', g: '离开聊天', n: '他先退出', d: 0.045, t: '回完话，他说先不聊了' },
        { k: 'leaveTaBack', g: '离开聊天', n: '他自己回来', d: 0.65, t: '退出之后又冒出来' },
        { k: 'leaveStay', g: '离开聊天', n: '他挽留你', d: 0.45, t: '你说不聊了，他留你' },

        /* 宝贝 */
        { k: 'treasurePhoto', g: '宝贝', n: '收藏照片', d: 0.15, t: '你的照片进他的宝贝', p: 1 },
        { k: 'treasureLetter', g: '宝贝', n: '收下你写的信', d: 0.20, t: '你写的信 / 邮件进宝贝' },
        { k: 'treasureAsk', g: '宝贝', n: '商量着删他同意', d: 0.55, t: '长按 → 跟他商量' },
        { k: 'treasureFind', g: '宝贝', n: '你直接删他发现', d: 0.55, t: '不打招呼就删掉' },

        /* 动手动脚 */
        { k: 'teaseWarn', g: '动手动脚', n: '锁屏警告', d: 0.08, t: '他回完话后掷一次，中了就甩来一张锁屏警告', p: 1, hide: 1 },
        { k: 'teaseHitBack', g: '动手动脚', n: '他还手', d: 0.45, t: '你扔过去，他扔回来' },
        { k: 'teaseCleanAgree', g: '动手动脚', n: '同意擦干净', d: 0.55, t: '你请他收手，他答应' },
        { k: 'teaseSoft', g: '动手动脚', n: '求饶他心软', d: 0.55, t: '你说别扔了，他停手' },
        { k: 'teaseTaDodge', g: '动手动脚', n: '他躲开', d: 0.35, t: '你扔过去，他躲掉了' },
        { k: 'teaseMeDodge', g: '动手动脚', n: '你真躲掉', d: 0.60, t: '他扔过来，你点躲开' },
        { k: 'teaseIgnoreAngry', g: '动手动脚', n: '无视他就生气', d: 0.30, t: '警告晾在一边', p: 1, hide: 1 },
        { k: 'teaseWarnCountdown', g: '动手动脚', n: '先倒数 3-2-1', d: 0.55, t: '生气之前再问你一遍', p: 1, hide: 1 },
        { k: 'teaseWarnLock', g: '动手动脚', n: '生气后锁屏', d: 0.35, t: '真生气了，屏锁上', p: 1, hide: 1 },

        /* 黄牌 */
        { k: 'ycTaThrowBack', g: '黄牌', n: '立刻还一张', d: 0.50, t: '你出一张，他马上还' },
        { k: 'ycTaBan', g: '黄牌', n: '满三张禁你', d: 0.60, t: '他头上攒够三张，禁你三十秒' },
        { k: 'ycApologize', g: '黄牌', n: '认错能收回', d: 0.75, t: '认错，头上的牌收回去' },
        { k: 'ycCute', g: '黄牌', n: '撒娇能收回', d: 0.60, t: '撒娇，头上的牌收回去' },
        { k: 'ycForgive', g: '黄牌', n: '他求饶你松口', d: 0.60, t: '他低头，你放不放过' },
        { k: 'ycTaBeg', g: '黄牌', n: '他主动求你', d: 0.45, t: '他挂了牌，先来求你' },
        { k: 'ycTaSoften', g: '黄牌', n: '主动撤回黄牌', d: 0.20, t: '过一阵，他自己把甩给你的牌收回去', p: 1 },

        /* 农场 */
        { k: 'farmHarvest', g: '农场', n: '他帮你收', d: 0.45, t: '熟了的，他顺手摘掉' },
        { k: 'farmOnline', g: '农场', n: '代为照料', d: 0.28, t: '浇水、喂食这些', p: 1 },
        { k: 'farmCatchFish', g: '农场', n: '他帮你捞鱼', d: 0.35, t: '鱼塘里能捞的，他捞上来' },
        { k: 'farmCollectPet', g: '农场', n: '他帮你收畜产', d: 0.35, t: '蛋、奶、毛这些，他收走' },
        { k: 'farmBuy', g: '农场', n: '他自己添东西', d: 0.22, t: '买苗、牵牲口、搬饲料' },
        { k: 'farmAsk', g: '农场', n: '问他要币他给', d: 0.30, t: '你开口，他往农场账户里转' },
        { k: 'farmPlant', g: '农场', n: '他自己种一块', d: 0.70, t: '空地上突然多了一株' },
        { k: 'farmOffline', g: '农场', n: '离线生长', d: 0.55, t: '你不在的时候，地自己长', p: 1 },
        { k: 'farmGive', g: '农场', n: '要钱他给', d: 0.50, t: '金币不够时找他' },
        { k: 'farmGivePoor', g: '农场', n: '他也没钱时还给', d: 0.22, t: '他自己快见底了' },

        /* 商城 */
        { k: 'shopPayMe', g: '商城', n: '代付', d: 0.60, t: '你说钱不够，他付不付', p: 1 },
        { k: 'shopGiftNote', g: '商城', n: '收到礼物留句话', d: 0.70, t: '你送的东西到手，他说点什么' },
        { k: 'shopGiftKeep', g: '商城', n: '礼物收进宝贝', d: 0.30, t: '你送的东西，他收起来' },
        { k: 'shopLookCart', g: '商城', n: '他翻你购物车', d: 0.24, t: '每隔三分钟掷一次' },
        { k: 'shopBuyCart', g: '商城', n: '替你买一件', d: 0.34, t: '看过之后，顺手清一件' },
        { k: 'shopBuyBoot', g: '商城', n: '进站先买一件', d: 0.40, t: '你刚进来，就有东西送到' },
        { k: 'shopBuyTick', g: '商城', n: '主动购买', d: 0.15, t: '之后每隔一阵再送一次', p: 1 },
        { k: 'shopSelfTick', g: '商城', n: '自己下单', d: 0.12, t: '过一阵，他给自己买点东西', p: 1 },
        { k: 'shopTaNote', g: '商城', n: '他买的东西带话', d: 0.85, t: '礼物上附一句' },
        { k: 'shopCheap', g: '商城', n: '挑便宜那档', d: 0.72, t: '他挑东西时的价位偏好' },
        { k: 'shopNoPrice', g: '商城', n: '压根不看价签', d: 0.18, t: '命中就不看价钱，可能挑贵的' },

        /* 钱包 */
        { k: 'walletAccept', g: '钱包', n: '收下你转的钱', d: 0.72, t: '转过去，他收还是退' },
        { k: 'groupRedpacket', g: '钱包', n: '群里有人发红包', d: 0.16, t: '每 90 秒掷一次，中了并且距上一个红包满 18 分钟才发', p: 1 },
        { k: 'intimateAgree', g: '钱包', n: '同意开亲密付', d: 0.62, t: '你申请，他开不开' },
        { k: 'intimateRaise', g: '钱包', n: '同意提额', d: 0.55, t: '你说额度不够，他加不加' },
        { k: 'intimateAuto', g: '钱包', n: '主动给你涨', d: 0.22, t: '每次打开钱包，他悄悄加一点' },

        /* 问卷 */
        { k: 'surveyBoot', g: '问卷', n: '主动发起问卷', d: 0.18, t: '他丢过来一份问卷', p: 1 },
        { k: 'surveyTick', g: '问卷', n: '隔一会儿再发', d: 0.07, t: '之后每隔一阵再发一张' },

        /* 可调时长（p: 2 = 单位秒，不是概率） */
        { k: 'surveyAnswerSec', g: '时长', n: '他答完问卷用几秒', d: 8, t: '你发问卷过去，他隔多久交卷（1—600 秒，±三成浮动）', p: 2 },
        { k: 'cardScoreSec', g: '时长', n: '单张字卡评分时长', d: 1, t: '批量打分时一张停留多久，总时长最少 3 秒（1—600 秒）', p: 2 },

        /* 他的卡 */
        { k: 'taCardTick', g: '他的卡', n: '自动记一笔', d: 0.26, t: '他那边的卡自己动一下' },
        { k: 'taCardIn', g: '他的卡', n: '这笔是进账', d: 0.36, t: '动的那一笔，进还是出' },
        { k: 'taCardOpen', g: '他的卡', n: '翻卡补一笔', d: 0.45, t: '你翻开卡面时，多一条流水' },

        /* 陪玩 */
        { k: 'gameWatch', g: '陪玩', n: '有梦角来围观', d: 0.45, t: '开局后，别的梦角各自掷一次，来不来旁边看着' },
        { k: 'gameTaChat', g: '陪玩', n: '他接你的话', d: 0.75, t: '棋牌桌上你说话，他答一句' },
        { k: 'gameTaAsk', g: '陪玩', n: '他主动提要求', d: 0.16, t: '他要悔棋、卖萌、掀桌' },
        { k: 'gameTaCard', g: '陪玩', n: '他主动发字卡', d: 0.26, t: '游戏里每 18 秒掷一次，中了就从字卡库挑一句发过来；字卡库空着就不发', p: 1 },
        { k: 'musicTaLine', g: '陪玩', n: '音乐房搭一句', d: 0.60, t: '听着歌，他插一句话' },
        { k: 'novelTaLine', g: '陪玩', n: '书房搭一句', d: 0.55, t: '看书时，他抬头说一句' }
    ];

    const MAP = {};
    PROBS.forEach(p => { MAP[p.k] = p; });

    /* 记一下有多少处已经被接进表里，方便排查 */
    let BINDS = 0;

    /* 概率是「这个站」的设置，不分人：所有梦角共用同一张表 */
    function probStoreKey() { return (window.APP_PREFIX || 'CHAT_APP_V3_') + 'SHARED_probs'; }

    let GLOBAL_PROB = null;

    function overrides() {
        if (GLOBAL_PROB) return GLOBAL_PROB;
        let g = {};
        try {
            const raw = localStorage.getItem(probStoreKey());
            const o = raw ? JSON.parse(raw) : null;
            if (o && typeof o === 'object' && !Array.isArray(o)) g = o;
        } catch (e) { g = {}; }
        /* 头一次用全局表：把当前这个人以前调过的值搬进去，一个都不丢 */
        try {
            const flag = probStoreKey() + '_inited';
            if (!localStorage.getItem(flag)) {
                let legacy = {};
                try { legacy = (settings && settings.prob && typeof settings.prob === 'object') ? settings.prob : {}; } catch (e) { legacy = {}; }
                Object.keys(legacy).forEach(k => { if (g[k] == null && legacy[k] != null) g[k] = legacy[k]; });
                localStorage.setItem(probStoreKey(), JSON.stringify(g));
                localStorage.setItem(flag, '1');
            }
        } catch (e) { }
        GLOBAL_PROB = g;
        return GLOBAL_PROB;
    }

    function persistOverrides() {
        try { localStorage.setItem(probStoreKey(), JSON.stringify(GLOBAL_PROB || {})); } catch (e) { }
        /* 兼容老逻辑：settings.prob 同步一份（聊天里读 readNoReplyChance 这种还认它） */
        try {
            if (settings) settings.prob = Object.assign({}, GLOBAL_PROB || {});
        } catch (e) { }
    }

    function clamp(v, key) {
        v = Number(v);
        if (!isFinite(v)) return null;
        const item = key ? MAP[key] : null;
        if (item && item.p === 2) return Math.round(Math.max(1, Math.min(600, v)));
        return Math.max(0, Math.min(1, v));
    }

    function prob(k, def) {
        const item = MAP[k];
        const fallback = (def == null) ? (item ? item.d : 0) : def;
        const o = clamp(overrides()[k], k);
        if (k === 'chatReadNoReply') {
            /* core.js 那边读的是 settings.readNoReplyChance，跟着全局表走 */
            try {
                const cur = clamp(settings.readNoReplyChance);
                if (o != null && cur !== o && settings) settings.readNoReplyChance = o;
            } catch (e) { }
            if (o != null) return o;
            try {
                const v = clamp(settings.readNoReplyChance);
                if (v != null) return v;
            } catch (e) { }
            return fallback;
        }
        return o != null ? o : fallback;
    }

    function setProb(k, v) {
        const val = clamp(v, k);
        if (val == null) return;
        try {
            overrides()[k] = val;
            persistOverrides();
            if (k === 'chatReadNoReply' && settings) settings.readNoReplyChance = val;
            if (typeof saveData === 'function') saveData();
        } catch (e) { }
    }

    function resetProb(k) {
        try {
            delete overrides()[k];
            persistOverrides();
            if (k === 'chatReadNoReply' && settings) {
                const item = MAP[k];
                settings.readNoReplyChance = item ? item.d : 0.2;
            }
            if (typeof saveData === 'function') saveData();
        } catch (e) { }
    }

    function resetAllProbs() {
        try {
            GLOBAL_PROB = {};
            persistOverrides();
            if (settings) {
                const item = MAP.chatReadNoReply;
                settings.readNoReplyChance = item ? item.d : 0.2;
            }
            if (typeof saveData === 'function') saveData();
        } catch (e) { }
    }

    /**
     * 把模块自己的配置常量接到概率表上：
     * BindProb(CFG, { taHarvestChance: 'farmHarvest' })
     * 之后 CFG.taHarvestChance 每次读到的都是调过的值。
     */
    function bindProb(cfg, map) {
        if (!cfg || typeof cfg !== 'object' || !map) return cfg;
        Object.keys(map).forEach(function (field) {
            const key = map[field];
            const def = cfg[field];
            if (typeof def !== 'number') return;
            try {
                Object.defineProperty(cfg, field, {
                    configurable: true,
                    enumerable: true,
                    get: function () { return prob(key, def); }
                });
                BINDS++;
            } catch (e) { }
        });
        return cfg;
    }

    window.ExtraLib = {
        DEFAULT_MOODS: DEFAULT_MOODS,
        DEFAULT_FISH: DEFAULT_FISH,
        PROBS: PROBS,
        moods: () => { const l = libOf('customMoods'); return l.length ? l : DEFAULT_MOODS; },
        fish: () => { const l = libOf('customFishing'); return l.length ? l : DEFAULT_FISH; },
        pick: pick,
        moodOn: moodOn,
        setMoodOn: setMoodOn,
        rollMood: rollMood,
        prob: prob,
        setProb: setProb,
        resetProb: resetProb,
        resetAllProbs: resetAllProbs,
        bind: bindProb,
        bindCount: () => BINDS
    };

    /* 各处代码直接调它取概率，没加载也退回默认值 */
    window.prob = function (k, def) {
        try {
            return (window.ExtraLib && window.ExtraLib.prob) ? window.ExtraLib.prob(k, def) : def;
        } catch (e) { return def; }
    };

    window.BindProb = bindProb;

    /* 全站一个短的取概率入口：P('chatPoke', 0.03) */
    window.P = window.prob;
})();
