/**
 * NeuroBook 题目三（改了再写）交互与状态引擎 · 席位 甲
 * 覆盖：1) 改了节拍只重写那一段（含多拍归拢、范围确认、原句失联、绿笔对照与逐段收退、行内改稿互斥）
 *       2) 只写到某一条（含停笔线、预期字数缩放、平常墨色逐字出稿、留作未写）
 *       3) 没头绪时给几个方向（含同级独立纸卡、偏好换一批、已有粗纲防覆盖、拆出节拍闭环）
 */
(function () {
  "use strict";
  const Base = window.NBBase;
  const D = window.NBData;

  /* ── 原始数据深拷贝快照（便于演示条干净重置每个场景） ── */
  const INITIAL_CHAPTERS = JSON.parse(JSON.stringify(D.chapters));

  /* ── 丰富的《星瑕》真实模拟重写稿库（多版、可附一句再改） ── */
  const REWRITE_BANK = {
    b3_2: [
      {
        label: "第 1 版",
        source: "按新节拍重写",
        paragraphs: [
          "六点四十，星瑾推开卧室门出来。她已经换好校服，帆布书包斜挎在肩上，走到桌边却没有像往常那样直接往外走，而是把杯垫底下那张银行卡抽出来，轻轻按回桌角。",
          "“卡我不要。”她垂着眼看那张卡，指尖停在桌沿没有立刻收回，“你昨天说那是零花钱。可我只想知道一件事——失踪那六年，你到底去了哪儿？”",
          "星瑕端着水杯的手顿了一下，热水在杯壁晃出一圈轻纹：“那几年在外地做工，通讯不方便，不是故意不联系。”",
        ],
      },
      {
        label: "第 2 版",
        source: "换一版 · 语气更冷更克制",
        paragraphs: [
          "六点四十，星瑾背着书包站在餐桌对过。她把杯垫底下那张银行卡抽出来，稳稳放在星瑕手边，人却没转身离开。",
          "“拿回去。”她抬起头，头一次直直看着哥哥的眼睛，“钱我不缺。我只要你亲口告诉我，那六年你为什么一个电话都不打。”",
          "星瑕喉咙发紧，指节抵着桌沿压住颤意：“当时签了保密项目，出不去，也没法往家里寄信。”",
        ],
      },
    ],
    b3_3: [
      {
        label: "第 1 版",
        source: "按新节拍重写",
        paragraphs: [
          "“都一样。”星瑾转回卧室拿校服外套，拉开最底下那层抽屉时，掌心却碰到一个冰凉坚硬的东西。她把那只巴掌大的魔偶拎出来，关节处缠着极细的银色丝线，胸口嵌着半枚暗下去的星纹晶片——指腹擦过晶片边缘时，竟泛起一丝微弱的凉意。",
          "“这是什么？”她捏着魔偶走回客厅，把门带上一半，声音比刚才低了半度，“别跟我说是地摊上买的手办，你屋里为什么会有这种东西？”",
        ],
      },
      {
        label: "第 2 版",
        source: "换一版 · 节奏更紧",
        paragraphs: [
          "星瑾回房找外套，脚尖无意碰倒了衣柜里的杂物箱。一只巴掌大小的旧魔偶滚到门边，关节缠着细密魔力丝，胸口那半枚星纹晶片在晨光里折射出一道冷银的光。",
          "她弯腰拾起，捏在手里掂了两秒，大步走回客厅直接放到银行卡旁边：“这东西是从你箱子里掉出来的？哥哥，你以前根本不碰这些。”",
        ],
      },
    ],
    b3_1: [
      {
        label: "第 1 版",
        source: "按新节拍重写",
        paragraphs: [
          "天刚蒙蒙亮，厨房里还留着昨夜的冷气。那只草莓蛋糕在餐桌正中放了一整夜，边缘奶油已经塌下去一小块。星瑕站在桌边看了一会儿，没舍得扔，只拿保鲜膜仔细罩好放进冰箱下层，再把杯垫底下那张银行卡往里推了半寸。",
        ],
      },
    ],
    b3_4: [
      {
        label: "第 1 版",
        source: "按新节拍重写",
        paragraphs: [
          "星瑕胸口微微一沉。那是当年彗替她留在软禁处的代身魔偶，前几天搬家时不知怎么混进了杂物箱。她没敢伸手去抢，只维持着哥哥平缓的声线：“以前帮朋友修过一阵旧物件，落在我箱子里的。放这儿吧，回头我寄还给她。”",
          "星瑾盯着那道星纹看了足足两秒，没说信，也没说不信，把魔偶轻轻搁回茶几，背起书包拉开了防盗门。",
        ],
      },
    ],
    b3_5: [
      {
        label: "第 1 版",
        source: "按新节拍重写",
        paragraphs: [
          "门锁咔哒合上，楼道里脚步声远去。星瑕靠着门背站了片刻，回房反锁上门，松开了认知滤镜。镜面水纹般晃散，银白长发披散在肩头，她揉了揉发胀的太阳穴——刚才那一瞬间魔力又掉了一截，账面上的魔力只剩两千九百四十。",
          "玄关门缝底下忽然滑进一只没有邮票的牛皮纸信封。星瑕披上外套开门，走廊里空无一人，只有楼梯拐角传来隔壁周姨下楼的脚步声。拆开信封，里面夹着一张旧城西巷修表铺的泛黄收据，背面角落还压着半枚淡得几乎看不见的印痕。",
        ],
      },
    ],
  };

  /* ── 15 条节拍的长章演示数据（用于“改了 15 条里的第 7 条 + 连续改多条”） ── */
  const FIFTEEN_BEATS_CH3 = [
    { id: "m_1", text: "清晨厨房未开灯，餐桌上昨夜的草莓蛋糕已经塌了一角", written: true, highlight: false, people: ["p_xia"], chips: [{ kind: "link", text: "← 第2章" }], quote: "那只草莓蛋糕在餐桌正中放了一整夜", notes: [] },
    { id: "m_2", text: "星瑕擦净桌面，把蛋糕放进冰箱下层，银行卡仍压在杯垫下", written: true, highlight: false, people: ["p_xia"], chips: [], quote: "那张还没拆封套的银行卡仍压在杯垫底下", notes: [] },
    { id: "m_3", text: "六点四十星瑾换好校服出来，背着旧帆布书包停在桌边", written: true, highlight: false, people: ["p_jin"], chips: [], quote: "六点四十，星瑾推开卧室门出来", notes: [] },
    { id: "m_4", text: "星瑾把银行卡放回桌角，没立刻走，冷着脸问哥哥那六年去了哪", _origText: "星瑾把银行卡推过桌面还给星瑕，表示不需要拿钱补账", written: true, highlight: true, people: ["p_jin", "p_xia"], chips: [{ kind: "fs", text: "收·那张卡" }], quote: "把那张卡从杯垫底下抽出来，轻轻推过半张桌面", notes: [] },
    { id: "m_5", text: "星瑕解释只是零花钱，但没有接回那张卡", written: true, highlight: false, people: ["p_xia"], chips: [], quote: "卡里不是补账，只是零花钱", notes: [] },
    { id: "m_6", text: "星瑾转回卧室拿椅背上的校服外套，发现书桌最底抽屉没关严", written: true, highlight: false, people: ["p_jin"], chips: [], quote: "书桌最底下那层抽屉没关严", notes: [] },
    { id: "m_7", text: "星瑾摸到魔偶胸口星纹晶片泛出微凉，拿着它回客厅冷声逼问来历", _origText: "星瑾从旧练习册缝里拎出代身魔偶，皱眉回客厅追问来历", written: true, highlight: true, people: ["p_jin", "p_xia"], chips: [{ kind: "fs", text: "埋·彗做的魔偶" }, { kind: "secret", text: "知情·怀疑" }], quote: "伸手把那只巴掌大的木偶模样的魔偶拎了出来", notes: [] },
    { id: "m_8", text: "星瑕认出那是彗当年留在软禁处的代身魔偶，心头一沉", written: true, highlight: false, people: ["p_xia"], chips: [{ kind: "secret", text: "守住·软禁处留着的是魔偶" }], quote: "那是当年彗替她留在软禁处的代身魔偶", notes: [] },
    { id: "m_9", text: "星瑕稳住哥哥声线，谎称是以前托朋友修的旧手作放错了屋", written: true, highlight: false, people: ["p_xia"], chips: [], quote: "旧手作，以前托朋友修的，收拾屋子时大概放错屋了", notes: [] },
    { id: "m_10", text: "星瑾低头盯着陌生星纹看了两秒，把魔偶放回茶几拎包出门", written: true, highlight: false, people: ["p_jin"], chips: [], quote: "把魔偶放回茶几上，拎起书包出了门", notes: [] },
    { id: "m_11", text: "星瑕回房撤掉认知滤镜，镜中现出银白长发，魔力跌到 2,940", _origText: "星瑕回房松开滤镜喘气，魔力跌到两千九百四十", written: true, highlight: false, people: ["p_xia"], chips: [{ kind: "stat", text: "魔力 3110 ↘ 2940" }], quote: "账面上的魔力只剩两千九百四十", notes: [] },
    { id: "m_12", text: "玄关门缝下忽然滑进一只没有邮票的牛皮纸信封", written: true, highlight: false, people: ["p_xia"], chips: [], quote: "玄关门缝底下忽然滑进一只没有邮票的牛皮纸信封", notes: [] },
    { id: "m_13", text: "星瑕开门查看，只听见隔壁周姨提着菜篮下楼的脚步声", written: true, highlight: false, people: ["p_xia"], chips: [], quote: "只有楼梯拐角传来隔壁周姨提着菜篮下楼的脚步声", notes: [] },
    { id: "m_14", text: "拆开信封发现印着旧城西巷修表铺地址的泛黄收据", written: true, highlight: false, people: ["p_xia"], chips: [], quote: "里面只夹着一张印着旧城西巷修表铺地址的泛黄收据", notes: [] },
    { id: "m_15", text: "星瑕认出收据背面的家徽暗记，确认父母当年并没有死", written: false, highlight: false, people: ["p_xia"], chips: [{ kind: "secret", text: "揭示·父母没有死（绝密）" }], quote: null, notes: [] },
  ];

  /* ── 方向建议多批库（换一批 / 按偏好刷新） ── */
  const ALT_DIRECTIONS = {
    daily: [
      {
        id: "dir_d1",
        title: "雨夜书桌：借物理错题试探星瑾的底线",
        summary: "先把巡检组和魔偶放后一拍，写兄妹俩同桌对物理压轴题的安静一晚；星瑾嘴上不领情，却没把哥哥重新画的受力图揉掉，顺手带出「不吃煎蛋」的旧习惯。",
        hooks: ["缓和兄妹关系", "呼应「星瑾不吃煎蛋」"],
      },
      {
        id: "dir_d2",
        title: "楼下偶遇周姨，借家常话套出送信人的轮廓",
        summary: "星瑕提着买回来的豆浆在单元门撞见周姨，借顺路帮拎菜篮的工夫问出清晨在门外停留的灰风衣男人——不急着揭秘密，只把线索稳稳扣紧。",
        hooks: ["自然起用新人物周姨", "延后揭晓父母线索"],
      },
      {
        id: "dir_d3",
        title: "找彗蹭顿晚饭，顺手检修魔偶防魔力泄漏",
        summary: "星瑕拎着混进衣柜的代身魔偶去彗的工作室，两人在松香和晚饭热气里拌嘴，彗嘴上吐槽哥哥难当，手下却测出魔偶最近被人远程扫过一次。",
        hooks: ["日常带暗流", "推进「彗做的魔偶」"],
      },
    ],
    suspense: [
      {
        id: "dir_s1",
        title: "夜探旧城西巷修表铺，反被巡检组盯上",
        summary: "星瑕趁星瑾晚自习去修表铺核对泛黄收据，老掌柜认出收据背面的旧印记，话刚吐一半，巷口路灯下便停了一辆对策委员会的灰色轿车。",
        hooks: ["直奔修表铺收据", "强悬疑推进"],
      },
      {
        id: "dir_s2",
        title: "星瑾悄悄跟去工作室，看见星瑕撤下滤镜的一角",
        summary: "星瑾对魔偶起疑后一路尾随哥哥来到彗的旧仓库，隔着毛玻璃没看清正脸，却听见屋里传来一道陌生的女声谈起「当年留在软禁室的替身」。",
        hooks: ["回应到期决策 d1", "加速揭秘张力"],
      },
      {
        id: "dir_s3",
        title: "林澄留下的便签生效：片区突击复核提前三天",
        summary: "原本下周才来的巡检组突然提前进驻老城区，星瑕必须在两小时内把屋里残留的星纹晶片转移出去，而星瑾偏偏这时提前放学回家。",
        hooks: ["制造倒计时冲突", "推进「彗做的魔偶」"],
      },
    ],
    ch1: [
      {
        id: "dir_c1",
        title: "从一顿做砸的早饭开场，立住“伪装哥哥”的反差",
        summary: "灾变后星瑕第一次以哥哥的样子给星瑾做早饭，煎焦的蛋和僵硬的叮嘱瞬间暴露她的笨拙，出门后卸下认知滤镜，自然亮出银白长发原身。",
        hooks: ["按《星瑕》简介起篇", "立主角反差"],
      },
      {
        id: "dir_c2",
        title: "先写彗在阳台打趣，倒叙回早上冷场",
        summary: "由彗的聊天消息切入，把兄妹俩的隔阂用轻快自嘲的口吻带出来，再借《如何做个好哥哥》和五条建议定下前几章的行动线索。",
        hooks: ["轻快切入", "引出挚友彗"],
      },
      {
        id: "dir_c3",
        title: "从搬进新家第一夜的安静切入，侧重悬疑感",
        summary: "两人在陌生的出租屋里隔着一扇门各自无眠，星瑕强撑魔力维持滤镜，窗外偶有巡检信号掠过，为后续身份危机先埋一层冷色调。",
        hooks: ["偏悬疑基调", "早埋危机感"],
      },
    ],
  };

  /* ── 题目三状态机 ── */
  const T3 = {
    // 顶部条与稿纸模式："idle" | "range" | "rewriting" | "diff" | "writing-until" | "partial-review" | "undo" | "error"
    mode: "idle",
    activeDemo: "normal",

    // 正在编辑哪条节拍（inline textarea）
    editingBeatId: null,

    // 局部重写工作流状态
    rewriteQueue: [],        // [{ beatId, startIdx, endIdx, quoteLost }]
    queuePos: 0,             // 当前查看/确认的是队列里的第几处
    rewriteBatchAll: false,  // 是否一起重写队列里所有处
    takes: [],               // [{ label, source, paragraphs: string[] }]
    takeIndex: 0,
    keptNewFlags: [],        // boolean[]，对应选中区间每段是否采纳新稿（支持只收一部分）
    refineOpen: false,
    refineText: "",
    streamCtrl: null,
    streamProgress: 0,
    livePartialParas: [],
    staleWarning: false,     // 生成中途作者又改了正文或节拍
    errorInfo: null,         // { message, settings, retryAction }
    lastUndo: null,          // { kind, message, restore: fn }

    // 只写到某一条状态
    untilBeatId: null,
    pickingStopMode: false,  // 点底栏下拉“选一条，只写到那里”时高亮全部未写拍入口
    untilCustomWords: null,  // 可选自定义本截预期字数
    untilInstruction: "",    // 可选本截交代一句
    dockPopoverOpen: false,
    partialDraft: null,      // { text, paragraphs, cut, wordCount, beatIds, versionIdx }

    // 粗纲页给方向状态
    dirOpen: false,
    dirLoading: false,
    dirError: null,
    dirItems: [],
    dirHint: "",
    dirBatchIdx: 0,
    dirConfirmId: null,      // 粗纲已有字时，哪一条展开“接在后面 / 替换粗纲”
    draftUndo: null,         // { prevDraft, timer }

    // 行内编辑器（点半圆拉手展开，用于演示互斥拦截）
    inlineOpen: false,
    inlinePending: null,     // { paraIdx, oldText, newText, note }
  };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function ch() {
    return Base.getActiveChapter();
  }

  /* ── 给所有已写节拍记下原始文字 `_origText`，判断是否已改 ── */
  function ensureBeatOriginals(chapter) {
    if (!chapter || !chapter.beats) return;
    for (const b of chapter.beats) {
      if (b._origText === undefined) b._origText = b.text;
    }
  }

  function isBeatDirty(b) {
    return Boolean(b && b.written && b._origText !== undefined && b.text.trim() !== b._origText.trim());
  }

  function getDirtyBeats(chapter) {
    ensureBeatOriginals(chapter);
    return (chapter.beats || []).filter(isBeatDirty);
  }

  function getUnwrittenBeats(chapter) {
    return (chapter.beats || []).filter((b) => !b.written);
  }

  /* ── 根据单句 `quote` + 前后已写节拍，推算候选段落区间 [startIdx, endIdx] ── */
  function estimateParagraphRange(chapter, beat) {
    const paras = chapter.prose || [];
    if (!paras.length || !beat || !beat.quote) {
      return { startIdx: -1, endIdx: -1, quoteLost: true };
    }
    const hitIdx = paras.findIndex((p) => p.includes(beat.quote));
    if (hitIdx === -1) {
      return { startIdx: -1, endIdx: -1, quoteLost: true };
    }
    // 找下一条已写节拍的 quote 落点，把夹在中间的过渡段顺手包进来（最多 3 段）
    const beats = chapter.beats || [];
    const myBeatPos = beats.findIndex((b) => b.id === beat.id);
    let nextHit = paras.length;
    for (let i = myBeatPos + 1; i < beats.length; i++) {
      if (beats[i].written && beats[i].quote) {
        const idx = paras.findIndex((p) => p.includes(beats[i].quote));
        if (idx > hitIdx) { nextHit = idx; break; }
      }
    }
    let endIdx = hitIdx;
    if (nextHit > hitIdx + 1) {
      endIdx = Math.min(nextHit - 1, hitIdx + 2);
    }
    return { startIdx: hitIdx, endIdx, quoteLost: false };
  }

  /* ── 分句级新旧对照算法（按中文标点分句比对，不把词语拦腰劈断） ── */
  function tokenizeChinese(str) {
    // 按中文标点把段落切为完整短句/标点块，读起来像手工红绿笔批改，绝不劈碎词语
    const parts = String(str || "").match(/[^，。！？；：、“”‘’——…]+|[，。！？；：、“”‘’——…]+/g);
    return parts || [];
  }

  function renderInlineDiffHtml(oldStr, newStr) {
    const a = tokenizeChinese(oldStr || "");
    const b = tokenizeChinese(newStr || "");
    const n = a.length;
    const m = b.length;
    const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    const ops = [];
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) {
        ops.push({ type: "eq", text: a[i] }); i++; j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        ops.push({ type: "del", text: a[i] }); i++;
      } else {
        ops.push({ type: "ins", text: b[j] }); j++;
      }
    }
    while (i < n) ops.push({ type: "del", text: a[i++] });
    while (j < m) ops.push({ type: "ins", text: b[j++] });

    const merged = [];
    for (const op of ops) {
      const last = merged[merged.length - 1];
      if (last && last.type === op.type) last.text += op.text;
      else merged.push({ ...op });
    }
    // 忽略纯标点当作相同锚点造成的零碎交替：若非标点保留字数很少，则整段清晰并排新旧
    const eqContentLen = merged
      .filter((x) => x.type === "eq")
      .map((x) => x.text.replace(/[，。！？；：、“”‘’——…\s]/g, ""))
      .join("").length;
    const maxLen = Math.max(oldStr.length, newStr.length, 1);
    if (eqContentLen / maxLen < 0.2) {
      return `<del class="rw-del">${esc(oldStr)}</del><ins class="rw-ins">${esc(newStr)}</ins>`;
    }
    return merged.map((seg) => {
      if (seg.type === "eq") return esc(seg.text);
      if (seg.type === "del") return `<del class="rw-del">${esc(seg.text)}</del>`;
      return `<ins class="rw-ins">${esc(seg.text)}</ins>`;
    }).join("");
  }

  /* ── 按编辑后的节拍生成贴合该段长度的仿真重写段落 ── */
  function generateRewriteParagraphs(chapter, item, takeNum, refineHint) {
    const beat = (chapter.beats || []).find((b) => b.id === item.beatId);
    const oldParas = (chapter.prose || []).slice(item.startIdx, item.endIdx + 1);
    const key = beat ? (REWRITE_BANK[beat.id] ? beat.id : beat.id === "m_4" ? "b3_2" : beat.id === "m_7" ? "b3_3" : beat.id === "m_11" ? "b3_5" : null) : null;

    if (key && REWRITE_BANK[key]) {
      const bank = REWRITE_BANK[key];
      const base = bank[takeNum % bank.length].paragraphs.slice();
      // 对齐选中段落数，避免超出或短缺过多
      let out = base.slice(0, Math.max(1, oldParas.length));
      while (out.length < oldParas.length) {
        const extraOld = oldParas[out.length];
        out.push(extraOld.replace("。", "，语气比刚才更沉了几分。"));
      }
      if (refineHint && refineHint.trim()) {
        const h = refineHint.trim();
        if (/冷|硬|冲/.test(h)) {
          out[0] = out[0].replace("轻轻", "冷冷").replace("停了一下", "猛地顿住");
        } else if (/短|简|收/.test(h)) {
          out = out.map((p) => p.split("。").slice(0, 2).join("。") + "。");
        } else {
          out[out.length - 1] = out[out.length - 1].replace(/。$/, `（已按「${h}」调整语气）。`);
        }
      }
      return out;
    }

    // 任意自定义节拍的通用真实感改写
    const beatText = beat ? beat.text : "调整后的剧情";
    return oldParas.map((p, idx) => {
      if (idx === 0) {
        const lead = p.split("。")[0];
        return `${lead}。可这一次，${beatText}，屋里的空气一下子沉了下来。`;
      }
      if (refineHint && refineHint.trim()) {
        return p.replace(/。$/, `，按「${refineHint.trim()}」把分寸收得更紧。`);
      }
      return takeNum % 2 === 1
        ? p.replace("，", "——她顿了半拍，").replace("。", "，话音落得极轻。")
        : p.replace("。", "，谁也没先移开视线。");
    });
  }

  /* ── 居中轻量决策对话框（house-style 锚点 1） ── */
  function openModal({ title, body, actions }) {
    const backdrop = document.getElementById("rw-modal-backdrop");
    document.getElementById("rw-modal-title").textContent = title;
    document.getElementById("rw-modal-body").textContent = body;
    const actBox = document.getElementById("rw-modal-actions");
    actBox.innerHTML = "";
    for (const a of actions) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = a.primary ? "cp-btn-primary" : "cp-btn-secondary";
      btn.textContent = a.label;
      btn.addEventListener("click", () => {
        closeModal();
        if (a.onClick) a.onClick();
      });
      actBox.appendChild(btn);
    }
    backdrop.classList.add("is-open");
  }

  function closeModal() {
    document.getElementById("rw-modal-backdrop").classList.remove("is-open");
  }

  document.getElementById("rw-modal-backdrop").addEventListener("click", (e) => {
    if (e.target.id === "rw-modal-backdrop") closeModal();
  });

  function openMockSettingsModal() {
    openModal({
      title: "模型设置",
      body: "当前演示中模型状态被切成了不可用。点下方“接好模型”可立刻恢复正常出稿与出方向。",
      actions: [
        { label: "稍后再说", onClick: () => {} },
        {
          label: "接好模型并返回",
          primary: true,
          onClick: () => {
            Base.mockModel.setStatus("ready");
            if (T3.mode === "error" && T3.errorInfo && T3.errorInfo.retryAction) {
              T3.errorInfo.retryAction();
            } else if (T3.dirError) {
              T3.dirError = null;
              loadDirections(T3.dirHint);
            } else {
              renderAll();
            }
          },
        },
      ],
    });
  }

  /* ── 停掉进行中的流式任务 ── */
  function cancelActiveStream() {
    if (T3.streamCtrl && typeof T3.streamCtrl.stop === "function") {
      const c = T3.streamCtrl;
      T3.streamCtrl = null;
      c.stop();
    }
  }

  /* ── 行内编辑器（点底边半圆小拉手展开，支持测试与重写互斥） ── */
  function renderInlineAiSlot() {
    const slot = Base.slots.inlineAi;
    const handle = document.getElementById("btn-pull-handle");
    handle.setAttribute("aria-expanded", String(T3.inlineOpen));

    if (!T3.inlineOpen && !T3.inlinePending) {
      slot.innerHTML = "";
      return;
    }

    if (T3.inlinePending) {
      slot.innerHTML = `
        <div class="rw-inline-box">
          <div class="rw-inline-row">
            <span style="display:inline-flex;align-items:center;gap:6px;font-weight:600;color:var(--text-main)">
              <span class="rw-top-dot rw-top-dot--ok"></span>
              行内改稿待收下 · 第 ${T3.inlinePending.paraIdx + 1} 段（${esc(T3.inlinePending.note)}）
            </span>
            <div class="rw-top-actions">
              <button type="button" class="rw-btn rw-btn--subtle" id="btn-inline-reject">退回</button>
              <button type="button" class="rw-btn rw-btn--primary" id="btn-inline-accept">收下这处</button>
            </div>
          </div>
        </div>`;
      slot.querySelector("#btn-inline-reject").addEventListener("click", () => {
        T3.inlinePending = null;
        T3.inlineOpen = false;
        renderAll();
      });
      slot.querySelector("#btn-inline-accept").addEventListener("click", () => {
        const c = ch();
        if (T3.inlinePending && c.prose[T3.inlinePending.paraIdx] !== undefined) {
          c.prose[T3.inlinePending.paraIdx] = T3.inlinePending.newText;
        }
        T3.inlinePending = null;
        T3.inlineOpen = false;
        renderAll();
      });
      return;
    }

    slot.innerHTML = `
      <div class="rw-inline-box">
        <div class="rw-inline-row">
          <input type="text" class="rw-inline-input" id="rw-inline-input" placeholder="对当前段落说一句修改要求，或点右侧快速试一句…" />
          <button type="button" class="rw-btn rw-btn--subtle" id="btn-inline-demo">润色第 1 段</button>
          <button type="button" class="rw-btn" id="btn-inline-close">收起</button>
        </div>
      </div>`;
    const runDemoInline = (note) => {
      const c = ch();
      if (!c.prose.length) return;
      const oldP = c.prose[0];
      const newP = oldP.replace("还没开", "仍静着").replace("放了一整夜", "在静夜里搁到发塌");
      T3.inlinePending = {
        paraIdx: 0,
        oldText: oldP,
        newText: newP === oldP ? `${oldP.replace(/。$/, "")}，屋里静得能听见水声。` : newP,
        note: note || "润色第 1 段",
      };
      T3.inlineOpen = true;
      renderAll();
    };
    slot.querySelector("#btn-inline-demo").addEventListener("click", () => runDemoInline("润色第 1 段"));
    slot.querySelector("#rw-inline-input").addEventListener("keydown", (e) => {
      if (e.key === "Enter" && e.target.value.trim()) runDemoInline(e.target.value.trim());
    });
    slot.querySelector("#btn-inline-close").addEventListener("click", () => {
      T3.inlineOpen = false;
      renderInlineAiSlot();
    });
  }

  /* ── 稿纸主渲染（平常态完全走 Base，仅在局部对照/行内对照时叠加绿笔，选范围时加零挤动浮层） ── */
  function renderPaperArea() {
    const c = ch();
    const wrap = document.querySelector(".paper-column-wrap");
    const article = document.getElementById("prose-article");

    // 清除旧范围浮层
    wrap.querySelectorAll(".rw-range-overlay").forEach((n) => n.remove());
    wrap.classList.toggle("is-range-picking", T3.mode === "range");

    // 1) 行内改稿绿笔预览（非局部重写模式下）
    if (T3.inlinePending && T3.mode !== "diff" && T3.mode !== "rewriting") {
      Base.setProseParagraphs(c.prose);
      const pNodes = [...article.querySelectorAll("p")];
      const target = pNodes[T3.inlinePending.paraIdx];
      if (target) {
        target.classList.add("rw-diff-para");
        target.innerHTML = renderInlineDiffHtml(T3.inlinePending.oldText, T3.inlinePending.newText);
      }
      return;
    }

    // 2) 正在流式局部重写（绿笔逐字长出，原句删线保留在上）
    if (T3.mode === "rewriting" && T3.rewriteQueue.length) {
      const cur = T3.rewriteQueue[T3.queuePos];
      Base.setProseParagraphs(c.prose);
      const pNodes = [...article.querySelectorAll("p")];
      for (let idx = cur.startIdx; idx <= cur.endIdx; idx++) {
        const node = pNodes[idx];
        if (!node) continue;
        const localIdx = idx - cur.startIdx;
        const oldText = c.prose[idx];
        const liveText = T3.livePartialParas[localIdx] || "";
        node.classList.add("rw-diff-para");
        if (liveText) {
          const isLastLive = localIdx === T3.livePartialParas.length - 1;
          node.innerHTML = `<del class="rw-del">${esc(oldText)}</del><ins class="rw-ins ${isLastLive ? "rw-ins--live" : ""}">${esc(liveText)}</ins>`;
        } else {
          node.innerHTML = `<del class="rw-del">${esc(oldText)}</del>`;
        }
      }
      return;
    }

    // 3) 绿笔新旧对照审核态（支持多段逐段「收这段 / 留原句」）
    if (T3.mode === "diff" && T3.rewriteQueue.length && T3.takes.length) {
      const cur = T3.rewriteQueue[T3.queuePos];
      const take = T3.takes[T3.takeIndex];
      Base.setProseParagraphs(c.prose);
      const pNodes = [...article.querySelectorAll("p")];
      const spanCount = cur.endIdx - cur.startIdx + 1;

      for (let idx = cur.startIdx; idx <= cur.endIdx; idx++) {
        const node = pNodes[idx];
        if (!node) continue;
        const localIdx = idx - cur.startIdx;
        const oldText = c.prose[idx];
        const newText = take.paragraphs[localIdx] ?? oldText;
        const keepNew = T3.keptNewFlags[localIdx] !== false;

        node.classList.add("rw-diff-para");
        if (!keepNew) {
          // 保留原句时保持底稿原本的人名朱砂与对白底色，仅铺一层极轻暖灰底
          node.classList.add("is-kept-old");
        } else {
          node.innerHTML = renderInlineDiffHtml(oldText, newText);
        }

        if (spanCount > 1) {
          const pickBtn = document.createElement("button");
          pickBtn.type = "button";
          pickBtn.className = `rw-para-pick ${keepNew ? "" : "is-old"}`;
          pickBtn.textContent = keepNew ? "✓ 收这段" : "留原句";
          pickBtn.title = keepNew ? "点击改为保留原句" : "点击改回采纳新稿";
          pickBtn.contentEditable = "false";
          pickBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            T3.keptNewFlags[localIdx] = !keepNew;
            renderPaperArea();
            renderPaperTopStrip();
          });
          node.appendChild(pickBtn);
        }
      }
      return;
    }

    // 4) 常规正文渲染（含“只写到某一条”流式/待收稿时的平常墨色显示）
    Base.setProseParagraphs(c.prose);

    // 5) 范围确认浮层（零挤动，精确贴合段落坐标）
    if (T3.mode === "range" && T3.rewriteQueue.length) {
      const pNodes = [...article.querySelectorAll("p")];
      // 点击任意段落可收放范围，原句失联时点选直接建起范围
      pNodes.forEach((pEl, idx) => {
        pEl.addEventListener("click", () => {
          const cur = T3.rewriteQueue[T3.queuePos];
          if (!cur) return;
          if (cur.startIdx === -1) {
            cur.startIdx = idx;
            cur.endIdx = idx;
            cur.quoteLost = false;
          } else if (idx < cur.startIdx) {
            cur.startIdx = idx;
          } else if (idx > cur.endIdx) {
            cur.endIdx = idx;
          } else if (cur.startIdx === cur.endIdx) {
            // 仅一段时再点取消
            cur.startIdx = -1;
            cur.endIdx = -1;
          } else if (idx === cur.startIdx) {
            cur.startIdx++;
          } else if (idx === cur.endIdx) {
            cur.endIdx--;
          } else {
            cur.endIdx = idx;
          }
          renderPaperArea();
          renderPaperTopStrip();
        });
      });

      // 绘制队列中其它待改处的虚框
      T3.rewriteQueue.forEach((item, qIdx) => {
        if (qIdx === T3.queuePos || item.startIdx < 0) return;
        const firstP = pNodes[item.startIdx];
        const lastP = pNodes[item.endIdx];
        if (!firstP || !lastP) return;
        const ov = document.createElement("div");
        ov.className = "rw-range-overlay rw-range-overlay--other";
        ov.style.top = `${firstP.offsetTop - 5}px`;
        ov.style.height = `${(lastP.offsetTop + lastP.offsetHeight) - firstP.offsetTop + 10}px`;
        ov.innerHTML = `<span class="rw-margin-tag">第 ${qIdx + 1} 处</span>`;
        wrap.appendChild(ov);
      });

      // 绘制当前激活的范围框 + 右侧 92px 空白纸边上的微调按钮
      const cur = T3.rewriteQueue[T3.queuePos];
      if (cur && cur.startIdx >= 0 && cur.endIdx >= cur.startIdx) {
        const firstP = pNodes[cur.startIdx];
        const lastP = pNodes[cur.endIdx];
        if (firstP && lastP) {
          const ov = document.createElement("div");
          ov.className = "rw-range-overlay";
          ov.style.top = `${firstP.offsetTop - 6}px`;
          ov.style.height = `${(lastP.offsetTop + lastP.offsetHeight) - firstP.offsetTop + 12}px`;

          const canUp = cur.startIdx > 0;
          const canDown = cur.endIdx < pNodes.length - 1;
          const canShrink = cur.endIdx > cur.startIdx;

          ov.innerHTML = `
            <div class="rw-margin-tools rw-margin-tools--top">
              <button type="button" class="rw-margin-btn" data-nudge="up" ${canUp ? "" : "disabled"}>↑上扩</button>
              ${canShrink ? `<button type="button" class="rw-margin-btn rw-margin-btn--sq" data-nudge="shrink-top" title="去掉首段">−</button>` : ""}
            </div>
            <div class="rw-margin-tools rw-margin-tools--bottom">
              <button type="button" class="rw-margin-btn" data-nudge="down" ${canDown ? "" : "disabled"}>↓下扩</button>
              ${canShrink ? `<button type="button" class="rw-margin-btn rw-margin-btn--sq" data-nudge="shrink-bottom" title="去掉末段">−</button>` : ""}
            </div>`;
          ov.querySelectorAll("[data-nudge]").forEach((btn) => {
            btn.addEventListener("click", (e) => {
              e.stopPropagation();
              const act = btn.getAttribute("data-nudge");
              if (act === "up" && cur.startIdx > 0) cur.startIdx--;
              if (act === "down" && cur.endIdx < pNodes.length - 1) cur.endIdx++;
              if (act === "shrink-top" && cur.endIdx > cur.startIdx) cur.startIdx++;
              if (act === "shrink-bottom" && cur.endIdx > cur.startIdx) cur.endIdx--;
              renderPaperArea();
              renderPaperTopStrip();
            });
          });
          wrap.appendChild(ov);
        }
      }
    }
  }

  /* ── 稿纸顶部轻量稿签条（#slot-prose-top） ── */
  function renderPaperTopStrip() {
    const slot = Base.slots.proseTop;
    const c = ch();

    if (T3.mode === "idle") {
      slot.innerHTML = "";
      return;
    }

    // 1) 范围确认态
    if (T3.mode === "range") {
      const cur = T3.rewriteQueue[T3.queuePos];
      const total = T3.rewriteQueue.length;
      const hasRange = cur && cur.startIdx >= 0 && cur.endIdx >= cur.startIdx;
      const selChars = hasRange
        ? c.prose.slice(cur.startIdx, cur.endIdx + 1).join("").length
        : 0;
      const tooLong = selChars > 4000;

      let leftHtml = "";
      if (!hasRange) {
        leftHtml = `
          <span class="rw-top-dot rw-top-dot--warn"></span>
          <span class="rw-top-title">正文里没找到这条节拍的原句</span>
          <span class="rw-top-meta">请在稿纸上点选要重写的段落</span>`;
      } else {
        const rangeLabel = cur.startIdx === cur.endIdx
          ? `第 ${cur.startIdx + 1} 段`
          : `第 ${cur.startIdx + 1}–${cur.endIdx + 1} 段`;
        const prefix = total > 1 ? `第 ${T3.queuePos + 1}/${total} 处 · ` : "重写范围 · ";
        leftHtml = `
          <span class="rw-top-dot ${tooLong ? "rw-top-dot--warn" : ""}"></span>
          <span class="rw-top-title">${prefix}${rangeLabel}</span>
          <span class="rw-top-meta">${tooLong ? `约 ${selChars} 字，超出单次 4000 字上限，建议缩窄范围` : `约 ${selChars} 字 · 点稿纸段落或右侧纸边可增减`}</span>`;
      }

      const navBtns = total > 1 ? `
        <button type="button" class="rw-btn rw-btn--subtle" id="btn-rw-prev" ${T3.queuePos === 0 ? "disabled" : ""}>上一处</button>
        <button type="button" class="rw-btn rw-btn--subtle" id="btn-rw-next" ${T3.queuePos >= total - 1 ? "disabled" : ""}>下一处</button>` : "";

      const startBtn = total > 1
        ? `<button type="button" class="rw-btn rw-btn--subtle" id="btn-rw-one" ${hasRange ? "" : "disabled"}>只重写这处</button>
           <button type="button" class="rw-btn rw-btn--primary" id="btn-rw-start" ${hasRange ? "" : "disabled"}>一起重写这 ${total} 处</button>`
        : `<button type="button" class="rw-btn rw-btn--primary" id="btn-rw-start" ${hasRange && !tooLong ? "" : "disabled"}>开始重写</button>`;

      slot.innerHTML = `
        <div class="rw-top-strip">
          <div class="rw-top-left">${leftHtml}</div>
          <div class="rw-top-actions">
            ${navBtns}
            <button type="button" class="rw-btn" id="btn-rw-cancel">取消</button>
            ${startBtn}
          </div>
        </div>`;

      slot.querySelector("#btn-rw-cancel").addEventListener("click", () => {
        T3.mode = "idle";
        T3.rewriteQueue = [];
        renderAll();
      });
      if (slot.querySelector("#btn-rw-prev")) {
        slot.querySelector("#btn-rw-prev").addEventListener("click", () => {
          T3.queuePos = Math.max(0, T3.queuePos - 1);
          scrollToRange(T3.rewriteQueue[T3.queuePos]);
          renderPaperArea();
          renderPaperTopStrip();
        });
      }
      if (slot.querySelector("#btn-rw-next")) {
        slot.querySelector("#btn-rw-next").addEventListener("click", () => {
          T3.queuePos = Math.min(total - 1, T3.queuePos + 1);
          scrollToRange(T3.rewriteQueue[T3.queuePos]);
          renderPaperArea();
          renderPaperTopStrip();
        });
      }
      if (slot.querySelector("#btn-rw-one")) {
        slot.querySelector("#btn-rw-one").addEventListener("click", () => {
          T3.rewriteBatchAll = false;
          startLocalRewrite(0, "");
        });
      }
      slot.querySelector("#btn-rw-start").addEventListener("click", () => {
        T3.rewriteBatchAll = total > 1;
        startLocalRewrite(0, "");
      });
      return;
    }

    // 2) 正在流式重写
    if (T3.mode === "rewriting") {
      const cur = T3.rewriteQueue[T3.queuePos];
      const rangeLabel = cur.startIdx === cur.endIdx ? `第 ${cur.startIdx + 1} 段` : `第 ${cur.startIdx + 1}–${cur.endIdx + 1} 段`;
      const staleHtml = T3.staleWarning
        ? `<span class="rw-top-meta" style="color:var(--status-warning);font-weight:500">· 正文或节拍刚被改过，这稿按旧内容生成</span>`
        : `<span class="rw-top-meta">按新节拍改写，绿笔对照不覆盖原句</span>`;
      slot.innerHTML = `
        <div class="rw-top-strip">
          <div class="rw-top-left">
            <span class="rw-top-dot rw-top-dot--pulse"></span>
            <span class="rw-top-title">正在重写${rangeLabel}…</span>
            ${staleHtml}
          </div>
          <div class="rw-top-actions">
            ${T3.staleWarning ? `<button type="button" class="rw-btn rw-btn--warn" id="btn-rw-restart">按最新重来</button>` : ""}
            <button type="button" class="rw-btn rw-btn--subtle" id="btn-rw-stop">停下</button>
          </div>
        </div>
        <div class="rw-ink-progress"><div class="rw-ink-progress-fill" style="width:${Math.max(8, Math.round(T3.streamProgress * 100))}%"></div></div>`;

      slot.querySelector("#btn-rw-stop").addEventListener("click", () => {
        if (T3.streamCtrl) T3.streamCtrl.stop();
      });
      if (slot.querySelector("#btn-rw-restart")) {
        slot.querySelector("#btn-rw-restart").addEventListener("click", () => {
          cancelActiveStream();
          T3.staleWarning = false;
          startLocalRewrite(T3.takes.length, "");
        });
      }
      return;
    }

    // 3) 绿笔新旧对照审核态
    if (T3.mode === "diff") {
      const cur = T3.rewriteQueue[T3.queuePos];
      const totalQ = T3.rewriteQueue.length;
      const take = T3.takes[T3.takeIndex];
      const rangeLabel = cur.startIdx === cur.endIdx ? `第 ${cur.startIdx + 1} 段` : `第 ${cur.startIdx + 1}–${cur.endIdx + 1} 段`;
      const spanCount = cur.endIdx - cur.startIdx + 1;
      const keptCount = T3.keptNewFlags.filter(Boolean).length;
      const acceptLabel = keptCount === 0
        ? "退回原稿"
        : spanCount > 1 && keptCount < spanCount
          ? `收下选中的 ${keptCount} 段`
          : totalQ > 1 && T3.queuePos < totalQ - 1
            ? "收下并看下一处"
            : "收下修改";

      const takePager = T3.takes.length > 1
        ? `<span style="display:inline-flex;align-items:center;gap:2px;margin-left:2px;flex:none;white-space:nowrap">
             <button type="button" class="rw-btn" style="padding:0 5px;height:22px" id="btn-take-prev" ${T3.takeIndex === 0 ? "disabled" : ""}>‹</button>
             <span style="font-size:11.5px;color:var(--text-muted);font-variant-numeric:tabular-nums;white-space:nowrap">${T3.takeIndex + 1}/${T3.takes.length} 版</span>
             <button type="button" class="rw-btn" style="padding:0 5px;height:22px" id="btn-take-next" ${T3.takeIndex >= T3.takes.length - 1 ? "disabled" : ""}>›</button>
           </span>`
        : "";

      const subRow = T3.refineOpen ? `
        <div class="rw-top-subrow">
          <input type="text" class="rw-top-input" id="rw-refine-input" value="${esc(T3.refineText)}" placeholder="照这版再说一句要求（如：语气再冷一点、句子短些）" />
          <button type="button" class="rw-btn rw-btn--primary" id="btn-refine-go">重改这段</button>
          <button type="button" class="rw-btn" id="btn-refine-close">收起</button>
        </div>` : "";

      slot.innerHTML = `
        <div class="rw-top-strip">
          <div class="rw-top-left">
            <span class="rw-top-dot rw-top-dot--ok"></span>
            <span class="rw-top-title">重写对照 · ${rangeLabel}</span>
            ${take.cut ? `<span class="rw-top-meta" style="color:var(--status-warning)">停在半截</span>` : `<span class="rw-top-meta">${esc(take.source)}</span>`}
            ${takePager}
          </div>
          <div class="rw-top-actions">
            <button type="button" class="rw-btn rw-btn--subtle" id="btn-diff-again">换一版</button>
            <button type="button" class="rw-btn rw-btn--subtle" id="btn-diff-refine">附一句再改</button>
            <button type="button" class="rw-btn" id="btn-diff-reject">退回原稿</button>
            <button type="button" class="rw-btn rw-btn--primary" id="btn-diff-accept">${acceptLabel}</button>
          </div>
        </div>
        ${subRow}`;

      slot.querySelector("#btn-diff-again").addEventListener("click", () => {
        T3.refineOpen = false;
        startLocalRewrite(T3.takes.length, "");
      });
      slot.querySelector("#btn-diff-refine").addEventListener("click", () => {
        T3.refineOpen = !T3.refineOpen;
        renderPaperTopStrip();
        if (T3.refineOpen) {
          const inp = slot.querySelector("#rw-refine-input");
          if (inp) inp.focus();
        }
      });
      slot.querySelector("#btn-diff-reject").addEventListener("click", () => {
        T3.mode = "idle";
        T3.takes = [];
        T3.refineOpen = false;
        renderAll();
      });
      slot.querySelector("#btn-diff-accept").addEventListener("click", acceptLocalRewrite);

      if (slot.querySelector("#btn-take-prev")) {
        slot.querySelector("#btn-take-prev").addEventListener("click", () => {
          T3.takeIndex = Math.max(0, T3.takeIndex - 1);
          renderPaperArea();
          renderPaperTopStrip();
        });
      }
      if (slot.querySelector("#btn-take-next")) {
        slot.querySelector("#btn-take-next").addEventListener("click", () => {
          T3.takeIndex = Math.min(T3.takes.length - 1, T3.takeIndex + 1);
          renderPaperArea();
          renderPaperTopStrip();
        });
      }
      if (T3.refineOpen) {
        const inp = slot.querySelector("#rw-refine-input");
        const go = () => {
          const v = inp.value.trim();
          T3.refineText = v;
          T3.refineOpen = false;
          startLocalRewrite(T3.takes.length, v);
        };
        inp.addEventListener("input", (e) => { T3.refineText = e.target.value; });
        inp.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
        slot.querySelector("#btn-refine-go").addEventListener("click", go);
        slot.querySelector("#btn-refine-close").addEventListener("click", () => {
          T3.refineOpen = false;
          renderPaperTopStrip();
        });
      }
      return;
    }

    // 4) 只写到某一条：流式出稿中（平常墨色！）
    if (T3.mode === "writing-until") {
      const plan = getUntilPlan(c);
      const staleHtml = T3.staleWarning
        ? `<span class="rw-top-meta" style="color:var(--status-warning);font-weight:500">· 节拍或正文刚改过</span>`
        : `<span class="rw-top-meta">后 ${plan.remainAfter} 条留作未写 · 约 ${plan.targetWords} 字</span>`;
      slot.innerHTML = `
        <div class="rw-top-strip">
          <div class="rw-top-left">
            <span class="rw-top-dot rw-top-dot--pulse"></span>
            <span class="rw-top-title">正在写第 ${plan.fromNum}–${plan.toNum} 条…</span>
            ${staleHtml}
          </div>
          <div class="rw-top-actions">
            ${T3.staleWarning ? `<button type="button" class="rw-btn rw-btn--warn" id="btn-until-restart">按最新重来</button>` : ""}
            <button type="button" class="rw-btn rw-btn--subtle" id="btn-until-stop">停下</button>
          </div>
        </div>
        <div class="rw-ink-progress"><div class="rw-ink-progress-fill" style="width:${Math.max(8, Math.round(T3.streamProgress * 100))}%"></div></div>`;

      slot.querySelector("#btn-until-stop").addEventListener("click", () => {
        if (T3.streamCtrl) T3.streamCtrl.stop();
      });
      if (slot.querySelector("#btn-until-restart")) {
        slot.querySelector("#btn-until-restart").addEventListener("click", () => {
          cancelActiveStream();
          T3.staleWarning = false;
          startWriteUntil(0);
        });
      }
      return;
    }

    // 5) 只写到某一条：写完或半截待收下（平常墨色！）
    if (T3.mode === "partial-review" && T3.partialDraft) {
      const plan = getUntilPlan(c);
      const d = T3.partialDraft;
      const title = d.cut
        ? `停在半截（${d.wordCount} 字）`
        : `已写完第 ${plan.fromNum}–${plan.toNum} 条（${d.wordCount} 字）`;
      const meta = d.cut
        ? "未写完的节拍保持未写，可以留着半截或退回"
        : `后 ${plan.remainAfter} 条继续留作未写，方便你接手手写或稍后接着写`;
      slot.innerHTML = `
        <div class="rw-top-strip">
          <div class="rw-top-left">
            <span class="rw-top-dot ${d.cut ? "rw-top-dot--warn" : "rw-top-dot--ok"}"></span>
            <span class="rw-top-title">${title}</span>
            <span class="rw-top-meta">${meta}</span>
          </div>
          <div class="rw-top-actions">
            <button type="button" class="rw-btn rw-btn--subtle" id="btn-part-again">换一版</button>
            <button type="button" class="rw-btn" id="btn-part-reject">退回</button>
            <button type="button" class="rw-btn rw-btn--primary" id="btn-part-accept">${d.cut ? "留着半截" : "收下这截"}</button>
          </div>
        </div>`;

      slot.querySelector("#btn-part-again").addEventListener("click", () => {
        startWriteUntil((d.versionIdx || 0) + 1);
      });
      slot.querySelector("#btn-part-reject").addEventListener("click", () => {
        Base.setStreamingText("", false);
        T3.partialDraft = null;
        T3.mode = "idle";
        renderAll();
      });
      slot.querySelector("#btn-part-accept").addEventListener("click", acceptPartialDraft);
      return;
    }

    // 6) 收下后的轻撤回条
    if (T3.mode === "undo" && T3.lastUndo) {
      slot.innerHTML = `
        <div class="rw-top-strip">
          <div class="rw-top-left">
            <span class="rw-top-dot rw-top-dot--ok"></span>
            <span class="rw-top-title">${esc(T3.lastUndo.message)}</span>
          </div>
          <div class="rw-top-actions">
            <button type="button" class="rw-btn rw-btn--subtle" id="btn-undo-do">撤回</button>
            <button type="button" class="rw-btn" id="btn-undo-dismiss">知道了</button>
          </div>
        </div>`;
      slot.querySelector("#btn-undo-do").addEventListener("click", () => {
        const fn = T3.lastUndo && T3.lastUndo.restore;
        T3.lastUndo = null;
        T3.mode = "idle";
        if (fn) fn();
        renderAll();
      });
      slot.querySelector("#btn-undo-dismiss").addEventListener("click", () => {
        T3.lastUndo = null;
        T3.mode = "idle";
        renderPaperTopStrip();
      });
      return;
    }

    // 7) 失败 / 没接模型 / 额度用完
    if (T3.mode === "error" && T3.errorInfo) {
      const e = T3.errorInfo;
      slot.innerHTML = `
        <div class="rw-top-strip">
          <div class="rw-top-left">
            <span class="rw-top-dot rw-top-dot--err"></span>
            <span class="rw-top-title">${esc(e.message)}</span>
            <span class="rw-top-meta">刚才圈好的范围与改过的节拍都已保留</span>
          </div>
          <div class="rw-top-actions">
            <button type="button" class="rw-btn" id="btn-err-back">返回</button>
            ${e.settings
              ? `<button type="button" class="rw-btn rw-btn--primary" id="btn-err-settings">去设置</button>`
              : `<button type="button" class="rw-btn rw-btn--primary" id="btn-err-retry">再试一次</button>`}
          </div>
        </div>`;
      slot.querySelector("#btn-err-back").addEventListener("click", () => {
        T3.mode = T3.rewriteQueue.length ? "range" : "idle";
        T3.errorInfo = null;
        renderAll();
      });
      if (slot.querySelector("#btn-err-settings")) {
        slot.querySelector("#btn-err-settings").addEventListener("click", openMockSettingsModal);
      }
      if (slot.querySelector("#btn-err-retry")) {
        slot.querySelector("#btn-err-retry").addEventListener("click", () => {
          const fn = e.retryAction;
          T3.errorInfo = null;
          if (fn) fn();
        });
      }
    }
  }

  /* ── 滚到范围所在段落 ── */
  function scrollToRange(item) {
    if (!item || item.startIdx < 0) return;
    const pNodes = document.querySelectorAll("#prose-article p");
    const target = pNodes[item.startIdx];
    if (target) target.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  /* ── 启动范围确认（含行内改稿互斥检查） ── */
  function enterRewriteRange(beatIds) {
    const c = ch();
    ensureBeatOriginals(c);

    // 互斥检查：如果行内编辑器已有未收改稿，弹居中轻量对话框
    if (T3.inlinePending) {
      openModal({
        title: "稿纸上还有一处没收下的行内改稿",
        body: "同一份正文一次只能对照一轮修改。要先回去处理完行内改稿，还是先退回它再重写这段？",
        actions: [
          { label: "回去处理行内改稿", onClick: () => { T3.inlineOpen = true; renderInlineAiSlot(); } },
          {
            label: "退回行内改稿并继续",
            primary: true,
            onClick: () => {
              T3.inlinePending = null;
              T3.inlineOpen = false;
              enterRewriteRange(beatIds);
            },
          },
        ],
      });
      return;
    }

    cancelActiveStream();
    Base.setStreamingText("", false);
    T3.untilBeatId = null;
    T3.pickingStopMode = false;

    const queue = beatIds.map((bid) => {
      const b = c.beats.find((x) => x.id === bid);
      const est = estimateParagraphRange(c, b);
      return { beatId: bid, ...est };
    });

    T3.rewriteQueue = queue;
    T3.queuePos = 0;
    T3.takes = [];
    T3.takeIndex = 0;
    T3.refineOpen = false;
    T3.mode = "range";
    renderAll();
    if (queue[0] && queue[0].startIdx >= 0) {
      setTimeout(() => scrollToRange(queue[0]), 40);
    }
  }

  /* ── 启动局部流式重写（真实调用 mockModel 状态与速度，支持停下/失败/多版） ── */
  function startLocalRewrite(takeIdx, refineHint) {
    const c = ch();
    const cur = T3.rewriteQueue[T3.queuePos];
    if (!cur || cur.startIdx < 0) return;

    const status = Base.mockModel.getStatus();
    if (status !== "ready") {
      const map = {
        unconfigured: { message: "还没接好写手模型，去设置里配好就能重写这段。", settings: "roles" },
        quota: { message: "当前模型额度已用完，换一个模型或检查余额就能继续。", settings: "providers" },
        network: { message: "暂时连不上模型服务，稍后再试一次。", settings: null },
        "rate-limit": { message: "模型那边此刻太忙，等几秒再试一次。", settings: null },
      };
      const err = map[status] || map.network;
      T3.mode = "error";
      T3.errorInfo = { ...err, retryAction: () => startLocalRewrite(takeIdx, refineHint) };
      renderAll();
      return;
    }

    cancelActiveStream();
    const targetParas = generateRewriteParagraphs(c, cur, takeIdx, refineHint);
    const fullStr = targetParas.join("\n\n");
    const label = `第 ${T3.takes.length + 1} 版`;
    const source = refineHint ? `照要求改：${refineHint}` : takeIdx === 0 ? "按新节拍重写" : "换一版重写";

    T3.mode = "rewriting";
    T3.streamProgress = 0;
    T3.livePartialParas = [];
    T3.staleWarning = false;
    renderAll();

    let pos = 0;
    let stopped = false;
    let timer = null;

    function finish(cut) {
      stopped = true;
      clearTimeout(timer);
      T3.streamCtrl = null;
      const textSoFar = fullStr.slice(0, pos);
      const rawParas = textSoFar ? textSoFar.split(/\n\n+/) : [c.prose[cur.startIdx]];
      const spanLen = cur.endIdx - cur.startIdx + 1;
      const finalParas = [];
      for (let i = 0; i < spanLen; i++) {
        finalParas.push(rawParas[i] !== undefined ? rawParas[i] : c.prose[cur.startIdx + i]);
      }
      T3.takes.push({ label, source: cut ? "中途停下" : source, paragraphs: finalParas, cut });
      T3.takeIndex = T3.takes.length - 1;
      T3.keptNewFlags = Array.from({ length: spanLen }, () => true);
      T3.mode = "diff";
      renderAll();
    }

    function tick() {
      if (stopped) return;
      const step = Math.min(fullStr.length - pos, 4 + Math.floor(Math.random() * 5));
      pos += step;
      T3.streamProgress = pos / Math.max(fullStr.length, 1);
      T3.livePartialParas = fullStr.slice(0, pos).split(/\n\n+/);
      renderPaperArea();
      const fill = document.querySelector("#slot-prose-top .rw-ink-progress-fill");
      if (fill) fill.style.width = `${Math.max(8, Math.round(T3.streamProgress * 100))}%`;

      if (pos >= fullStr.length) {
        finish(false);
        return;
      }
      timer = setTimeout(tick, 22);
    }

    timer = setTimeout(tick, 180);
    T3.streamCtrl = {
      stop: () => { if (!stopped) finish(true); },
      rush: () => { if (!stopped) { pos = fullStr.length; finish(false); } },
    };
  }

  /* ── 收下局部重写（支持只收选中的几段 + 更新节拍原句 + 一步撤回） ── */
  function acceptLocalRewrite() {
    const c = ch();
    const cur = T3.rewriteQueue[T3.queuePos];
    const take = T3.takes[T3.takeIndex];
    if (!cur || !take) return;

    const keptAny = T3.keptNewFlags.some(Boolean);
    if (!keptAny) {
      T3.mode = "idle";
      T3.takes = [];
      renderAll();
      return;
    }

    const prevProse = c.prose.slice();
    const beat = c.beats.find((b) => b.id === cur.beatId);
    const prevBeatQuote = beat ? beat.quote : null;
    const prevOrigText = beat ? beat._origText : null;

    let changedCount = 0;
    for (let idx = cur.startIdx; idx <= cur.endIdx; idx++) {
      const localIdx = idx - cur.startIdx;
      if (T3.keptNewFlags[localIdx] !== false && take.paragraphs[localIdx]) {
        c.prose[idx] = take.paragraphs[localIdx];
        changedCount++;
      }
    }
    c.wordCount = c.prose.join("").length;

    // 同步该节拍为已对上新正文
    if (beat) {
      const firstChanged = c.prose[cur.startIdx] || "";
      beat.quote = firstChanged.slice(0, 26);
      beat._origText = beat.text;
    }

    // 如果队列里还有下一处（批量模式），切过去；否则完成并给一步撤回
    if (T3.rewriteBatchAll && T3.queuePos < T3.rewriteQueue.length - 1) {
      T3.queuePos++;
      T3.takes = [];
      T3.takeIndex = 0;
      startLocalRewrite(0, "");
      return;
    }

    const rangeLabel = cur.startIdx === cur.endIdx ? `第 ${cur.startIdx + 1} 段` : `第 ${cur.startIdx + 1}–${cur.endIdx + 1} 段`;
    T3.rewriteQueue = [];
    T3.takes = [];
    T3.mode = "undo";
    T3.lastUndo = {
      kind: "rewrite",
      message: `已更新${rangeLabel}（收下 ${changedCount} 段），节拍已重新对上`,
      restore: () => {
        c.prose = prevProse;
        c.wordCount = prevProse.join("").length;
        if (beat) {
          beat.quote = prevBeatQuote;
          beat._origText = prevOrigText;
        }
      },
    };
    renderAll();
  }

  /* ── 只写到某一条：计算区间、按占比缩放字数（绝不注水） ── */
  function getUntilPlan(chapter) {
    const beats = chapter.beats || [];
    const unwritten = beats.filter((b) => !b.written);
    if (!unwritten.length) return null;

    const firstUnIdx = beats.findIndex((b) => !b.written);
    let targetIdx = beats.length - 1;
    if (T3.untilBeatId) {
      const found = beats.findIndex((b) => b.id === T3.untilBeatId && !b.written);
      if (found >= firstUnIdx) targetIdx = found;
    }
    const picked = beats.slice(firstUnIdx, targetIdx + 1).filter((b) => !b.written);
    const remainAfter = beats.slice(targetIdx + 1).filter((b) => !b.written).length;
    const baseChapterWords = chapter.targetWords || 2400;
    const scaledWords = Math.max(350, Math.round((baseChapterWords * picked.length) / Math.max(beats.length, 1) / 50) * 50);

    return {
      fromNum: firstUnIdx + 1,
      toNum: targetIdx + 1,
      count: picked.length,
      beatIds: picked.map((b) => b.id),
      remainAfter,
      targetWords: T3.untilCustomWords || scaledWords,
      scaledWords,
      untilBeatIndex: picked.length - 1,
    };
  }

  /* ── 启动“只写到某一条”（平常墨色逐字出稿，调用 NBBase.mockModel.streamProse） ── */
  function startWriteUntil(versionIdx) {
    const c = ch();
    const plan = getUntilPlan(c);
    if (!plan) return;

    cancelActiveStream();
    T3.dockPopoverOpen = false;
    T3.pickingStopMode = false;
    T3.mode = "writing-until";
    T3.streamProgress = 0;
    T3.staleWarning = false;
    T3.partialDraft = null;
    Base.setStreamingText("", false);
    renderAll();

    T3.streamCtrl = Base.mockModel.streamProse({
      chapterId: c.id,
      versionIndex: typeof versionIdx === "number" ? versionIdx : 0,
      untilBeatIndex: Math.min(4, Math.max(0, plan.count - 1)),
      instruction: T3.untilInstruction,
      onChunk(text, progress) {
        T3.streamProgress = progress;
        Base.setStreamingText(text, true);
        const fill = document.querySelector("#slot-prose-top .rw-ink-progress-fill");
        if (fill) fill.style.width = `${Math.max(8, Math.round(progress * 100))}%`;
        const scroll = document.getElementById("paper-scroll");
        if (scroll) scroll.scrollTop = scroll.scrollHeight;
      },
      onDone(draft) {
        T3.streamCtrl = null;
        Base.setStreamingText(draft.text, false);
        T3.partialDraft = {
          ...draft,
          beatIds: plan.beatIds,
          versionIdx: typeof versionIdx === "number" ? versionIdx : 0,
        };
        T3.mode = "partial-review";
        renderAll();
      },
      onStop(partial) {
        T3.streamCtrl = null;
        if (!partial.text) {
          Base.setStreamingText("", false);
          T3.mode = "idle";
          renderAll();
          return;
        }
        Base.setStreamingText(partial.text, false);
        T3.partialDraft = {
          ...partial,
          beatIds: plan.beatIds.slice(0, Math.max(1, Math.floor(plan.beatIds.length / 2))),
          versionIdx: typeof versionIdx === "number" ? versionIdx : 0,
        };
        T3.mode = "partial-review";
        renderAll();
      },
      onError(err) {
        T3.streamCtrl = null;
        Base.setStreamingText("", false);
        T3.mode = "error";
        T3.errorInfo = {
          message: err.message,
          settings: err.settings,
          retryAction: () => startWriteUntil(versionIdx),
        };
        renderAll();
      },
    });
  }

  /* ── 收下“只写到某一条”的正文，后方节拍继续留作未写 ── */
  function acceptPartialDraft() {
    const c = ch();
    const d = T3.partialDraft;
    if (!d) return;

    const prevProse = c.prose.slice();
    const prevBeats = JSON.parse(JSON.stringify(c.beats));
    const prevUntil = T3.untilBeatId;

    c.prose = c.prose.concat(d.paragraphs);
    c.wordCount = c.prose.join("").length;

    const markIds = new Set(d.beatIds || []);
    let paraCursor = prevProse.length;
    for (const b of c.beats) {
      if (markIds.has(b.id)) {
        b.written = true;
        b.quote = (c.prose[paraCursor] || d.paragraphs[0] || "").slice(0, 26);
        b._origText = b.text;
        paraCursor = Math.min(c.prose.length - 1, paraCursor + 1);
      }
    }

    Base.setStreamingText("", false);
    T3.partialDraft = null;
    T3.untilBeatId = null;
    T3.untilCustomWords = null;
    T3.untilInstruction = "";
    const leftCount = getUnwrittenBeats(c).length;
    T3.mode = "undo";
    T3.lastUndo = {
      kind: "partial",
      message: leftCount > 0
        ? `已收下这 ${d.wordCount} 字，后 ${leftCount} 条节拍留作未写`
        : `已收下这 ${d.wordCount} 字，本章节拍都写完了`,
      restore: () => {
        c.prose = prevProse;
        c.wordCount = prevProse.join("").length;
        c.beats = prevBeats;
        T3.untilBeatId = prevUntil;
      },
    };
    renderAll();
  }

  /* ── 没头绪时给几个方向：真实调用 mockModel.suggestDirections ── */
  function loadDirections(hint) {
    const c = ch();
    T3.dirOpen = true;
    T3.dirLoading = true;
    T3.dirError = null;
    T3.dirConfirmId = null;
    T3.dirHint = hint || "";
    renderDraftEnhancements();

    Base.mockModel.suggestDirections(c.id, T3.dirHint, (res) => {
      T3.dirLoading = false;
      if (!res.ok) {
        const msgMap = {
          unconfigured: "还没接好模型，去设置里配好就能出方向。",
          quota: "当前模型额度已用完，换一个模型后再试。",
          network: "暂时连不上模型服务，稍后再试一次。",
        };
        T3.dirError = {
          code: res.code,
          message: msgMap[res.code] || res.message || "获取方向失败，请重试。",
          settings: res.code === "unconfigured" || res.code === "quota",
        };
        renderDraftEnhancements();
        return;
      }

      // 根据章号、偏好词或“换一批”给真有差别的走向
      let list = res.directions;
      if (c.id === "1") {
        list = ALT_DIRECTIONS.ch1;
      } else if (/日常|缓|慢|甜/.test(T3.dirHint)) {
        list = ALT_DIRECTIONS.daily;
      } else if (/悬疑|急|紧张|查|冲突/.test(T3.dirHint)) {
        list = ALT_DIRECTIONS.suspense;
      } else if (T3.dirBatchIdx % 3 === 1) {
        list = ALT_DIRECTIONS.daily;
      } else if (T3.dirBatchIdx % 3 === 2) {
        list = ALT_DIRECTIONS.suspense;
      }
      T3.dirItems = JSON.parse(JSON.stringify(list));
      renderDraftEnhancements();
    });
  }

  function applyDirectionToDraft(item, mode) {
    const c = ch();
    const prevDraft = c.draft || "";
    const text = `${item.title}。${item.summary}`;
    if (mode === "append" && prevDraft.trim()) {
      c.draft = `${prevDraft.trim()}\n\n${text}`;
    } else {
      c.draft = text;
    }
    T3.dirConfirmId = null;
    T3.draftUndo = { prevDraft };

    const ta = document.getElementById("cp-draft-input");
    if (ta) {
      ta.value = c.draft;
      ta.classList.add("rw-draft-flash");
      setTimeout(() => ta.classList.remove("rw-draft-flash"), 700);
    }
    renderDraftEnhancements();
    renderEnhancedDock();
  }

  /* ── 粗纲“拆出节拍”完整闭环（把粗纲变成节拍后直接切节拍页体验“只写到某条”） ── */
  function splitDraftIntoBeats() {
    const c = ch();
    if (!c.draft || !c.draft.trim()) return;
    if (Base.mockModel.getStatus() !== "ready") {
      openMockSettingsModal();
      return;
    }
    c.beats = [
      { id: `sp_${c.id}_1`, text: "星瑕检查留在屋里的代身魔偶，发现星纹晶片有被远程扫描过的余温", written: false, highlight: false, people: ["p_xia"], chips: [{ kind: "fs", text: "提·彗做的魔偶" }], quote: null, notes: [] },
      { id: `sp_${c.id}_2`, text: "星瑕趁夜联系彗，约定在旧仓库处理魔偶残留", written: false, highlight: false, people: ["p_xia", "p_hui"], chips: [], quote: null, notes: [] },
      { id: `sp_${c.id}_3`, text: "晚归的星瑾在楼道撞见星瑕拎着陌生铁盒出门，当场拦住追问", written: false, highlight: true, people: ["p_jin", "p_xia"], chips: [{ kind: "secret", text: "到期·d1" }], quote: null, notes: [] },
      { id: `sp_${c.id}_4`, text: "星瑕第一次不再敷衍，只坦白当年身不由己、绝非不想回家", written: false, highlight: true, people: ["p_xia", "p_jin"], chips: [{ kind: "stat", text: "态度松动" }], quote: null, notes: [] },
      { id: `sp_${c.id}_5`, text: "两人一起回屋收拾，门外巷口却驶过一辆对策委员会巡检车", written: false, highlight: false, people: ["p_xia", "p_jin"], chips: [], quote: null, notes: [] },
    ];
    T3.dirOpen = false;
    T3.draftUndo = null;
    Base.rerenderDirectory();
    Base.selectPlotTab("beats");
    renderAll();
  }

  /* ── 增强右栏「节拍」页：原地编辑 + 已改态 + 悬停静默入口 + 停笔线 ── */
  function renderBeatsEnhancements() {
    const c = ch();
    ensureBeatOriginals(c);
    const pane = document.getElementById("pane-beats");
    const list = pane.querySelector(".cp-beats-list");
    if (!list) return;

    const unwritten = getUnwrittenBeats(c);
    const showStopPicker = unwritten.length >= 2;
    list.classList.toggle("is-picking-stop", T3.pickingStopMode);

    // 清掉旧停笔线，重新按当前状态插回
    list.querySelectorAll(".rw-stopline").forEach((n) => n.remove());

    const plan = T3.untilBeatId ? getUntilPlan(c) : null;
    let passedStop = false;

    const items = [...list.querySelectorAll(".cp-beat")];
    items.forEach((li) => {
      const bid = li.getAttribute("data-beat-id");
      const b = c.beats.find((x) => x.id === bid);
      if (!b) return;

      const dirty = isBeatDirty(b);
      li.classList.toggle("is-unwritten", !b.written);
      li.classList.toggle("is-after-stop", passedStop && !b.written);

      // 1) 圆点状态：已改转琥珀，已写点击定位正文原句
      const dot = li.querySelector(".cp-beat-dot");
      if (dot) {
        dot.classList.toggle("is-dirty", dirty);
        dot.classList.toggle("is-clickable", Boolean(b.written && b.quote));
        dot.title = dirty ? "节拍已改，待重写对应段落" : b.written ? "点击定位到正文原句" : "未写";
        if (b.written) {
          dot.onclick = (e) => {
            e.stopPropagation();
            if (b.quote) Base.highlightQuote(b.quote);
          };
        }
      }

      // 2) 文字原地编辑
      const textSpan = li.querySelector(".cp-beat-text");
      if (textSpan) {
        if (T3.editingBeatId === b.id) {
          const ta = document.createElement("textarea");
          ta.className = "rw-beat-editor";
          ta.rows = 2;
          ta.value = b.text;
          textSpan.replaceWith(ta);
          const autoFit = () => { ta.style.height = "auto"; ta.style.height = `${ta.scrollHeight}px`; };
          setTimeout(() => { autoFit(); ta.focus(); ta.select(); }, 0);
          ta.addEventListener("input", autoFit);
          const commitEdit = () => {
            const next = ta.value.trim();
            if (next && next !== b.text) {
              b.text = next;
              if (T3.mode === "rewriting" || T3.mode === "writing-until") {
                T3.staleWarning = true;
              }
            }
            T3.editingBeatId = null;
            renderAll();
          };
          ta.addEventListener("keydown", (e) => {
            if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); commitEdit(); }
            if (e.key === "Escape") { T3.editingBeatId = null; renderAll(); }
          });
          ta.addEventListener("blur", commitEdit);
        } else {
          textSpan.classList.add("is-editable");
          textSpan.title = "点击修改这条节拍";
          textSpan.onclick = () => {
            T3.editingBeatId = b.id;
            renderBeatsEnhancements();
          };
        }
      }

      // 3) 已改内联操作（不新增额外框、不撑乱卡片）
      li.querySelectorAll(".rw-beat-dirty-inline").forEach((n) => n.remove());
      if (dirty) {
        let tags = li.querySelector(".cp-beat-tags");
        if (!tags) {
          tags = document.createElement("div");
          tags.className = "cp-beat-tags";
          li.querySelector(".cp-beat-line").after(tags);
        }
        const wrap = document.createElement("span");
        wrap.className = "rw-beat-dirty-inline";
        wrap.innerHTML = `
          <span class="rw-dirty-flag">已改</span>
          <button type="button" class="rw-dirty-link">重写这段</button>
          <button type="button" class="rw-dirty-revert">恢复</button>`;
        wrap.querySelector(".rw-dirty-link").addEventListener("click", (e) => {
          e.stopPropagation();
          enterRewriteRange([b.id]);
        });
        wrap.querySelector(".rw-dirty-revert").addEventListener("click", (e) => {
          e.stopPropagation();
          b.text = b._origText;
          renderAll();
        });
        tags.appendChild(wrap);
      }

      // 4) 悬停静默入口（绝对定位浮在右上，0px 高度挤动）
      li.querySelectorAll(".rw-beat-hover").forEach((n) => n.remove());
      if (T3.editingBeatId !== b.id) {
        const hover = document.createElement("div");
        hover.className = "rw-beat-hover";
        if (b.written) {
          hover.innerHTML = `
            ${b.quote ? `<button type="button" class="rw-beat-act" data-act="locate">定位</button>` : ""}
            <button type="button" class="rw-beat-act" data-act="edit">改字</button>`;
          if (hover.querySelector('[data-act="locate"]')) {
            hover.querySelector('[data-act="locate"]').addEventListener("click", (e) => {
              e.stopPropagation();
              Base.highlightQuote(b.quote);
            });
          }
          hover.querySelector('[data-act="edit"]').addEventListener("click", (e) => {
            e.stopPropagation();
            T3.editingBeatId = b.id;
            renderBeatsEnhancements();
          });
        } else if (showStopPicker) {
          const isCurrentStop = T3.untilBeatId === b.id;
          hover.innerHTML = `
            <button type="button" class="rw-beat-act rw-beat-act--accent" data-act="stop">
              ${isCurrentStop ? "取消停点" : "写到这里"}
            </button>`;
          hover.querySelector('[data-act="stop"]').addEventListener("click", (e) => {
            e.stopPropagation();
            T3.untilBeatId = isCurrentStop ? null : b.id;
            T3.untilCustomWords = null;
            T3.pickingStopMode = false;
            renderAll();
          });
        }
        if (hover.children.length) li.appendChild(hover);
      }

      // 5) 如果此条是“写到这里”停点，在其后插细停笔线
      if (plan && T3.untilBeatId === b.id) {
        passedStop = true;
        const stopLi = document.createElement("li");
        stopLi.className = "rw-stopline";
        stopLi.innerHTML = `
          <span class="rw-stopline-rule"></span>
          <span class="rw-stopline-label">写到这里 · 共 ${plan.count} 条（约 ${plan.targetWords} 字）</span>
          <button type="button" class="rw-stopline-cancel">取消</button>
          <span class="rw-stopline-rule"></span>`;
        stopLi.querySelector(".rw-stopline-cancel").addEventListener("click", () => {
          T3.untilBeatId = null;
          T3.untilCustomWords = null;
          renderAll();
        });
        li.after(stopLi);
      }
    });

    // 绑定“＋ 记一条”为真可点
    const addBeatBtn = pane.querySelector("#btn-add-beat");
    if (addBeatBtn) {
      addBeatBtn.onclick = () => {
        const id = `new_${Date.now()}`;
        c.beats.push({ id, text: "新节拍（点击修改内容）", _origText: "新节拍（点击修改内容）", written: false, highlight: false, people: ["p_xia"], chips: [], quote: null, notes: [] });
        T3.editingBeatId = id;
        renderAll();
      };
    }
  }

  /* ── 增强右栏「粗纲」页：统一空态引导 + 同级独立「几个走向」纸卡（绝不套卡片） ── */
  function renderDraftEnhancements() {
    const slotBelow = Base.slots.plotCardBelow;
    if (Base.state.plotTab !== "draft") {
      slotBelow.innerHTML = "";
      return;
    }

    const c = ch();
    const ta = document.getElementById("cp-draft-input");
    if (ta) {
      ta.oninput = (e) => {
        c.draft = e.target.value;
        T3.dirConfirmId = null;
        renderEnhancedDock();
        // 空与非空切换时同步空态引导显示
        if (!T3.dirOpen) renderDraftEnhancements();
      };
    }

    // 1) 未展开方向卡：仅在粗纲空白且整章未动笔时，在卡片下方放唯一一条静谧空态引导
    if (!T3.dirOpen) {
      if (!c.draft || !c.draft.trim()) {
        slotBelow.innerHTML = `
          <div class="rw-draft-empty-guide">
            <span>没头绪？可以结合上章结尾、到期事项和未收伏笔，先看几个走向再改。</span>
            <button type="button" class="cp-btn-secondary" id="btn-guide-directions">给几个方向</button>
          </div>`;
        slotBelow.querySelector("#btn-guide-directions").addEventListener("click", () => loadDirections(""));
      } else {
        slotBelow.innerHTML = "";
      }
      return;
    }

    // 2) 同级独立「几个走向」白纸卡（和粗纲卡平级，绝不套卡片！）
    const contextText = c.id === "1"
      ? "参考：《星瑕》书名与简介"
      : "参考：上章结尾 · 到期事项 1 项 · 未收伏笔 2 条";
    const hasExistingDraft = Boolean(c.draft && c.draft.trim());

    let bodyHtml = "";
    if (T3.dirLoading) {
      bodyHtml = `
        <div class="rw-dir-state-box">
          <div style="display:flex;align-items:center;gap:8px;color:var(--text-main);font-weight:500">
            <span class="rw-top-dot rw-top-dot--pulse"></span>
            <span>正在结合前情和伏笔想几个走向…</span>
          </div>
          <div style="height:2px;background:var(--cp-line);border-radius:2px;overflow:hidden;position:relative">
            <div class="rw-ink-progress-fill rw-ink-progress-fill--indet"></div>
          </div>
        </div>`;
    } else if (T3.dirError) {
      bodyHtml = `
        <div class="rw-dir-state-box">
          <div style="display:flex;align-items:center;gap:7px;color:var(--status-danger);font-weight:500">
            <span class="rw-top-dot rw-top-dot--err"></span>
            <span>${esc(T3.dirError.message)}</span>
          </div>
          <div>
            ${T3.dirError.settings
              ? `<button type="button" class="cp-btn-primary" id="btn-dir-settings">去设置</button>`
              : `<button type="button" class="cp-btn-primary" id="btn-dir-retry">再试一次</button>`}
          </div>
        </div>`;
    } else {
      const cleanHook = (h) => String(h).replace(/\s*d\d+\b/g, "「何时坦白」").replace(/到期决策/g, "到期事项");
      bodyHtml = `
        <div class="rw-dir-context">${contextText}${T3.dirHint ? ` · 偏向「${esc(T3.dirHint)}」` : ""}</div>
        <ul class="rw-dir-list">
          ${T3.dirItems.map((item) => {
            const confirming = hasExistingDraft && T3.dirConfirmId === item.id;
            const actionsHtml = confirming
              ? `<button type="button" class="rw-btn rw-btn--subtle" style="height:24px;padding:0 8px" data-adopt="append" data-id="${esc(item.id)}">接在后面</button>
                 <button type="button" class="rw-btn rw-btn--warn" style="height:24px;padding:0 8px" data-adopt="replace" data-id="${esc(item.id)}">替换粗纲</button>`
              : `<button type="button" class="rw-btn rw-btn--subtle" style="height:24px;padding:0 9px" data-adopt="${hasExistingDraft ? "ask" : "replace"}" data-id="${esc(item.id)}">${hasExistingDraft ? "用这个" : "填入粗纲"}</button>`;
            return `
              <li class="rw-dir-item">
                <div class="rw-dir-title">${esc(item.title)}</div>
                <div class="rw-dir-summary">${esc(item.summary)}</div>
                <div class="rw-dir-foot">
                  <span class="rw-dir-hooks">接：${esc((item.hooks || []).map(cleanHook).join("、"))}</span>
                  <span class="rw-dir-acts">${actionsHtml}</span>
                </div>
              </li>`;
          }).join("")}
        </ul>
        <div class="rw-dir-nudge">
          <input type="text" id="rw-dir-hint" value="${esc(T3.dirHint)}" placeholder="想偏哪边？如“偏日常、先不揭秘密”" />
          <button type="button" class="rw-btn rw-btn--subtle" id="btn-dir-refresh">换一批</button>
        </div>`;
    }

    slotBelow.innerHTML = `
      <section class="cp-card" id="rw-dir-card" aria-label="本章走向建议">
        <header class="cp-sheet-head">
          <span class="cp-sheet-title" style="font-size:14px">几个走向</span>
          <div style="display:inline-flex;align-items:center;gap:4px">
            ${!T3.dirLoading && !T3.dirError ? `<button type="button" class="rw-btn" style="height:24px;padding:0 7px" id="btn-dir-head-refresh">换一批</button>` : ""}
            <button type="button" class="dir-tool" id="btn-dir-close" title="收起走向建议"><svg class="ico ico-xs" viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
          </div>
        </header>
        ${bodyHtml}
      </section>`;

    slotBelow.querySelector("#btn-dir-close").addEventListener("click", () => {
      T3.dirOpen = false;
      renderDraftEnhancements();
      renderEnhancedDock();
    });
    if (slotBelow.querySelector("#btn-dir-settings")) {
      slotBelow.querySelector("#btn-dir-settings").addEventListener("click", openMockSettingsModal);
    }
    if (slotBelow.querySelector("#btn-dir-retry")) {
      slotBelow.querySelector("#btn-dir-retry").addEventListener("click", () => loadDirections(T3.dirHint));
    }
    const refreshHandler = () => {
      const inp = slotBelow.querySelector("#rw-dir-hint");
      T3.dirBatchIdx++;
      loadDirections(inp ? inp.value.trim() : T3.dirHint);
    };
    if (slotBelow.querySelector("#btn-dir-head-refresh")) {
      slotBelow.querySelector("#btn-dir-head-refresh").addEventListener("click", refreshHandler);
    }
    if (slotBelow.querySelector("#btn-dir-refresh")) {
      slotBelow.querySelector("#btn-dir-refresh").addEventListener("click", refreshHandler);
    }
    const hintInp = slotBelow.querySelector("#rw-dir-hint");
    if (hintInp) {
      hintInp.addEventListener("keydown", (e) => { if (e.key === "Enter") refreshHandler(); });
    }
    slotBelow.querySelectorAll("[data-adopt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.getAttribute("data-adopt");
        const id = btn.getAttribute("data-id");
        const item = T3.dirItems.find((x) => x.id === id);
        if (!item) return;
        if (mode === "ask") {
          T3.dirConfirmId = id;
          renderDraftEnhancements();
        } else {
          applyDirectionToDraft(item, mode);
        }
      });
    });
  }

  /* ── 增强右岛底栏（46px 固定高，保证全屏最多只有 1 个深色实心主按钮） ── */
  function renderEnhancedDock() {
    const c = ch();
    const dock = Base.slots.plotDock;
    const tab = Base.state.plotTab;
    const paperHoldsPrimary = T3.mode === "range" || T3.mode === "diff" || T3.mode === "partial-review" || T3.mode === "error";

    // A) 粗纲页底栏
    if (tab === "draft") {
      const hasDraft = Boolean(c.draft && c.draft.trim());
      const wordLen = (c.draft || "").replace(/\s+/g, "").length;
      const leftHtml = T3.draftUndo
        ? `<span class="cp-dock-state"><span class="cp-dock-dot"></span><span>已填入粗纲</span><button type="button" class="rw-dirty-link" id="btn-draft-undo" style="margin-left:2px">撤回</button></span>`
        : `<span class="cp-dock-state"><span class="cp-dock-dot ${hasDraft ? "" : "is-warn"}"></span><span>${hasDraft ? `已存 · ${wordLen} 字` : "粗纲还没写"}</span></span>`;

      dock.innerHTML = `
        ${leftHtml}
        <div class="cp-dock-actions">
          <button type="button" class="cp-btn-secondary" id="btn-dock-directions">${T3.dirOpen ? "换一批方向" : "给几个方向"}</button>
          <button type="button" class="${hasDraft ? "cp-btn-primary" : "cp-btn-secondary"}" id="btn-split-beats" ${hasDraft ? "" : "disabled style='opacity:.45;cursor:not-allowed'"}>拆出节拍</button>
        </div>`;

      if (dock.querySelector("#btn-draft-undo")) {
        dock.querySelector("#btn-draft-undo").addEventListener("click", () => {
          c.draft = T3.draftUndo.prevDraft;
          T3.draftUndo = null;
          const ta = document.getElementById("cp-draft-input");
          if (ta) ta.value = c.draft;
          renderDraftEnhancements();
          renderEnhancedDock();
        });
      }
      dock.querySelector("#btn-dock-directions").addEventListener("click", () => {
        if (T3.dirOpen) T3.dirBatchIdx++;
        loadDirections(T3.dirHint);
      });
      dock.querySelector("#btn-split-beats").addEventListener("click", splitDraftIntoBeats);
      return;
    }

    // B) 节拍页底栏
    if (tab === "beats") {
      ensureBeatOriginals(c);
      const dirty = getDirtyBeats(c);
      const unwritten = getUnwrittenBeats(c);
      const total = c.beats.length;
      const done = total - unwritten.length;

      // 1) 稿纸正在操作（确认范围 / 对照 / 正在写）→ 底栏柔和降级，绝不抢主按钮
      if (paperHoldsPrimary || T3.mode === "rewriting" || T3.mode === "writing-until") {
        const msg = T3.mode === "range"
          ? "正在稿纸上确认重写范围"
          : T3.mode === "rewriting"
            ? "正在重写选中段落…"
            : T3.mode === "diff"
              ? "请在稿纸上核对绿笔对照"
              : T3.mode === "writing-until"
                ? "正在按停点出稿…"
                : T3.mode === "partial-review"
                  ? "请在稿纸顶部收下或退回"
                  : "刚才的请求没有成功";
        dock.innerHTML = `
          <span class="cp-dock-state"><span class="cp-dock-dot is-busy"></span><span>${msg}</span></span>
          <div class="cp-dock-actions"></div>`;
        return;
      }

      // 2) 已选“只写到某一条”停笔线
      if (T3.untilBeatId && unwritten.length > 0) {
        const plan = getUntilPlan(c);
        const popHtml = T3.dockPopoverOpen ? `
          <div class="rw-dock-popover" id="rw-until-popover">
            <div class="rw-pop-row">
              <span>本截预期字数</span>
              <div class="rw-pop-words">
                ${[600, plan.scaledWords, 1400].filter((v, i, a) => a.indexOf(v) === i).map((w) => `
                  <button type="button" class="rw-pop-word-btn ${plan.targetWords === w ? "is-active" : ""}" data-set-words="${w}">${w}字</button>`).join("")}
              </div>
            </div>
            <input type="text" class="rw-top-input" id="rw-until-note" value="${esc(T3.untilInstruction)}" placeholder="顺手交代一句（可选，如：多对话）" />
          </div>` : "";

        dock.innerHTML = `
          ${popHtml}
          <button type="button" class="cp-dock-state" id="btn-until-opts" title="调整预期字数或顺手交代一句" style="padding:3px 5px;border-radius:6px">
            <span class="cp-dock-dot is-busy"></span>
            <span>前 ${plan.count} 条 · 约 ${plan.targetWords} 字 ▾</span>
          </button>
          <div class="cp-dock-actions">
            <button type="button" class="cp-btn-secondary" id="btn-until-cancel">取消</button>
            <button type="button" class="cp-btn-primary" id="btn-until-go">
              <svg class="ico ico-xs" viewBox="0 0 24 24"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/></svg>
              <span>写到第 ${plan.toNum} 条</span>
            </button>
          </div>`;

        dock.querySelector("#btn-until-opts").addEventListener("click", () => {
          T3.dockPopoverOpen = !T3.dockPopoverOpen;
          renderEnhancedDock();
        });
        dock.querySelector("#btn-until-cancel").addEventListener("click", () => {
          T3.untilBeatId = null;
          T3.untilCustomWords = null;
          T3.dockPopoverOpen = false;
          renderAll();
        });
        dock.querySelector("#btn-until-go").addEventListener("click", () => startWriteUntil(0));
        if (T3.dockPopoverOpen) {
          dock.querySelectorAll("[data-set-words]").forEach((btn) => {
            btn.addEventListener("click", () => {
              T3.untilCustomWords = Number(btn.getAttribute("data-set-words"));
              renderAll();
            });
          });
          const noteInp = dock.querySelector("#rw-until-note");
          if (noteInp) noteInp.addEventListener("input", (e) => { T3.untilInstruction = e.target.value; });
        }
        return;
      }

      // 3) 有已写节拍被改过（1 条或多条自然归拢，零弹窗！若行内改稿待收，先降为次按钮避免全屏双主按钮）
      if (dirty.length > 0) {
        const label = dirty.length === 1 ? "重写这段" : `重写这 ${dirty.length} 处`;
        const primaryCls = T3.inlinePending ? "cp-btn-secondary" : "cp-btn-primary";
        dock.innerHTML = `
          <span class="cp-dock-state">
            <span class="cp-dock-dot is-warn"></span>
            <span>${dirty.length} 条节拍已改</span>
          </span>
          <div class="cp-dock-actions">
            <button type="button" class="cp-btn-secondary" id="btn-ignore-dirty" title="保留节拍改字，不动正文">不用重写</button>
            <button type="button" class="${primaryCls}" id="btn-rewrite-dirty">
              <svg class="ico ico-xs" viewBox="0 0 24 24"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/></svg>
              <span>${label}</span>
            </button>
          </div>`;

        dock.querySelector("#btn-ignore-dirty").addEventListener("click", () => {
          for (const b of dirty) b._origText = b.text;
          renderAll();
        });
        dock.querySelector("#btn-rewrite-dirty").addEventListener("click", () => {
          enterRewriteRange(dirty.map((b) => b.id));
        });
        return;
      }

      // 4) 常规静谧态（完全保留底稿外观；有 >=2 条未写节拍时在按钮右侧附极轻下拉箭头直达“只写到某一条”）
      let statusText = `${total} 条 · 正文已有 ${done} 条`;
      let dotClass = "";
      let btnLabel = c.prose.length > 0 ? "继续写正文" : "写正文";
      if (total === 0 && c.prose.length > 0) {
        statusText = `正文已有 ${c.wordCount} 字 · 无节拍`;
        dotClass = "is-warn";
        btnLabel = "从正文补节拍";
      } else if (total > 0 && unwritten.length === 0) {
        statusText = "节拍都写进正文了";
      }

      const canSplitWrite = unwritten.length >= 2;
      const popHtml = canSplitWrite && T3.dockPopoverOpen ? `
        <div class="rw-dock-popover">
          <button type="button" class="rw-pop-item" id="btn-pop-write-all">
            <span>写完剩下全部 ${unwritten.length} 条</span>
            <small>默认 1 步</small>
          </button>
          <button type="button" class="rw-pop-item" id="btn-pop-pick-stop">
            <span>选一条，只写到那里…</span>
            <small>留后半场自己写</small>
          </button>
        </div>` : "";

      const primaryBtn = canSplitWrite
        ? `<div class="rw-split-btn">
             <button type="button" class="cp-btn-primary" id="btn-write-prose">
               <svg class="ico ico-xs" viewBox="0 0 24 24"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/></svg>
               <span>${esc(btnLabel)}</span>
             </button>
             <button type="button" class="rw-split-caret" id="btn-write-caret" title="选择只写到某一条" aria-label="更多写作选项">▾</button>
           </div>`
        : `<button type="button" class="cp-btn-primary" id="btn-write-prose">
             <svg class="ico ico-xs" viewBox="0 0 24 24"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/></svg>
             <span>${esc(btnLabel)}</span>
           </button>`;

      dock.innerHTML = `
        ${popHtml}
        <span class="cp-dock-state"><span class="cp-dock-dot ${dotClass}"></span><span>${esc(statusText)}</span></span>
        <div class="cp-dock-actions">${primaryBtn}</div>`;

      dock.querySelector("#btn-write-prose").addEventListener("click", () => {
        if (total === 0 && c.prose.length > 0) {
          // 第 4 章手写章友好提示
          T3.mode = "undo";
          T3.lastUndo = {
            kind: "info",
            message: "第 4 章为纯手写章（从正文补节拍属于题目二，这里保持不打扰）",
            restore: () => {},
          };
          renderPaperTopStrip();
          return;
        }
        if (unwritten.length > 0) {
          T3.untilBeatId = unwritten[unwritten.length - 1].id;
          startWriteUntil(0);
        }
      });

      if (canSplitWrite) {
        dock.querySelector("#btn-write-caret").addEventListener("click", () => {
          T3.dockPopoverOpen = !T3.dockPopoverOpen;
          renderEnhancedDock();
        });
        if (T3.dockPopoverOpen) {
          dock.querySelector("#btn-pop-write-all").addEventListener("click", () => {
            T3.dockPopoverOpen = false;
            T3.untilBeatId = unwritten[unwritten.length - 1].id;
            startWriteUntil(0);
          });
          dock.querySelector("#btn-pop-pick-stop").addEventListener("click", () => {
            T3.dockPopoverOpen = false;
            T3.pickingStopMode = true;
            renderBeatsEnhancements();
            renderEnhancedDock();
          });
        }
      }
      return;
    }

    // C) 人物 / 伏笔页保持底稿
    Base.rerenderDock();
  }

  /* ── 统一重绘入口 ── */
  function renderAll() {
    Base.rerenderDirectory();
    Base.rerenderPlot();
    renderPaperArea();
    renderPaperTopStrip();
    renderInlineAiSlot();
    renderBeatsEnhancements();
    renderDraftEnhancements();
    renderEnhancedDock();
  }

  /* ── 监听基础壳层事件 + 正在流式时正文手改感知 ── */
  Base.on("chapter-change", () => {
    cancelActiveStream();
    Base.setStreamingText("", false);
    T3.mode = "idle";
    T3.rewriteQueue = [];
    T3.untilBeatId = null;
    T3.pickingStopMode = false;
    T3.dirOpen = false;
    T3.draftUndo = null;
    T3.inlinePending = null;
    T3.inlineOpen = false;
    renderAll();
  });

  Base.on("plot-tab-change", () => {
    T3.dockPopoverOpen = false;
    renderBeatsEnhancements();
    renderDraftEnhancements();
    renderEnhancedDock();
  });

  Base.on("handle-toggle", (open) => {
    T3.inlineOpen = open;
    renderInlineAiSlot();
  });

  Base.on("appearance-change", (mode) => {
    const btn = document.getElementById("btn-demo-theme");
    if (btn) {
      btn.textContent = mode === "dark" ? "亮色" : "暗色";
      btn.classList.toggle("is-active", mode === "dark");
    }
  });

  document.getElementById("prose-article").addEventListener("input", () => {
    if (T3.mode === "rewriting" || T3.mode === "writing-until") {
      T3.staleWarning = true;
      renderPaperTopStrip();
    }
  });

  window.addEventListener("resize", () => {
    if (T3.mode === "range") renderPaperArea();
  });

  /* ── 演示条场景切换（覆盖全部核心场面 + 所有边界状态） ── */
  function resetChaptersToBase() {
    cancelActiveStream();
    Base.setStreamingText("", false);
    const fresh = JSON.parse(JSON.stringify(INITIAL_CHAPTERS));
    D.chapters.length = 0;
    fresh.forEach((c) => D.chapters.push(c));
    Base.mockModel.setStatus("ready");

    T3.mode = "idle";
    T3.editingBeatId = null;
    T3.rewriteQueue = [];
    T3.queuePos = 0;
    T3.takes = [];
    T3.takeIndex = 0;
    T3.refineOpen = false;
    T3.refineText = "";
    T3.staleWarning = false;
    T3.errorInfo = null;
    T3.lastUndo = null;
    T3.untilBeatId = null;
    T3.pickingStopMode = false;
    T3.untilCustomWords = null;
    T3.untilInstruction = "";
    T3.dockPopoverOpen = false;
    T3.partialDraft = null;
    T3.dirOpen = false;
    T3.dirLoading = false;
    T3.dirError = null;
    T3.dirItems = [];
    T3.dirHint = "";
    T3.dirBatchIdx = 0;
    T3.dirConfirmId = null;
    T3.draftUndo = null;
    T3.inlineOpen = false;
    T3.inlinePending = null;
  }

  function applyDemoScene(name) {
    T3.activeDemo = name;
    document.querySelectorAll("#dev-demo-bar [data-demo]").forEach((b) => {
      b.classList.toggle("is-active", b.getAttribute("data-demo") === name);
    });
    document.getElementById("dev-demo-menu").classList.remove("is-open");

    resetChaptersToBase();

    if (name === "normal") {
      Base.selectChapter("3");
      Base.selectPlotTab("beats");
      renderAll();
      return;
    }

    if (name === "range") {
      Base.selectChapter("3");
      Base.selectPlotTab("beats");
      const c = ch();
      ensureBeatOriginals(c);
      c.beats[1].text = "星瑾把银行卡放回桌角，没立刻走，冷着脸问他那六年到底去了哪";
      enterRewriteRange(["b3_2"]);
      return;
    }

    if (name === "diff") {
      Base.selectChapter("3");
      Base.selectPlotTab("beats");
      const c = ch();
      ensureBeatOriginals(c);
      c.beats[1].text = "星瑾把银行卡放回桌角，没立刻走，冷着脸问他那六年到底去了哪";
      const est = estimateParagraphRange(c, c.beats[1]);
      T3.rewriteQueue = [{ beatId: "b3_2", ...est }];
      T3.queuePos = 0;
      const p1 = generateRewriteParagraphs(c, T3.rewriteQueue[0], 0, "");
      const p2 = generateRewriteParagraphs(c, T3.rewriteQueue[0], 1, "");
      T3.takes = [
        { label: "第 1 版", source: "按新节拍重写", paragraphs: p1, cut: false },
        { label: "第 2 版", source: "换一版 · 语气更冷", paragraphs: p2, cut: false },
      ];
      T3.takeIndex = 0;
      T3.keptNewFlags = Array.from({ length: est.endIdx - est.startIdx + 1 }, () => true);
      T3.mode = "diff";
      renderAll();
      setTimeout(() => scrollToRange(T3.rewriteQueue[0]), 40);
      return;
    }

    if (name === "until") {
      Base.selectChapter("3");
      Base.selectPlotTab("beats");
      const c = ch();
      // 模拟前半场写了 1 条，后面还有 5 条未写，作者选中“只写到第 3 条”
      c.prose = c.prose.slice(0, 1);
      c.wordCount = c.prose.join("").length;
      c.beats.forEach((b, i) => {
        b.written = i === 0;
        if (i > 0) b.quote = null;
      });
      T3.untilBeatId = c.beats[2].id; // 第 3 条后落停笔线
      renderAll();
      return;
    }

    if (name === "directions") {
      Base.selectChapter("5");
      Base.selectPlotTab("draft");
      T3.dirOpen = true;
      T3.dirLoading = false;
      T3.dirItems = JSON.parse(JSON.stringify(D.directionsByChapter["5"]));
      renderAll();
      return;
    }

    if (name === "streaming") {
      Base.selectChapter("3");
      Base.selectPlotTab("beats");
      const c = ch();
      ensureBeatOriginals(c);
      c.beats[1].text = "星瑾把银行卡放回桌角，没立刻走，冷着脸问他那六年到底去了哪";
      enterRewriteRange(["b3_2"]);
      startLocalRewrite(0, "");
      return;
    }

    if (name === "many") {
      Base.selectChapter("3");
      Base.selectPlotTab("beats");
      const c = ch();
      c.beats = JSON.parse(JSON.stringify(FIFTEEN_BEATS_CH3));
      ensureBeatOriginals(c);
      // m_4, m_7, m_11 已经带 _origText !== text，呈 3 条已改归拢态
      renderAll();
      // 滚到第 7 条附近，方便一眼看到长列表与归拢底栏
      const b7 = document.querySelector('[data-beat-id="m_7"]');
      if (b7) b7.scrollIntoView({ block: "center" });
      return;
    }

    if (name === "lost") {
      Base.selectChapter("3");
      Base.selectPlotTab("beats");
      const c = ch();
      ensureBeatOriginals(c);
      c.beats[2].quote = "（该原句已被作者手改删除）";
      c.beats[2].text = "星瑾摸到魔偶胸口星纹晶片泛出微凉，拿着它回客厅逼问来历";
      enterRewriteRange(["b3_3"]);
      return;
    }

    if (name === "conflict") {
      Base.selectChapter("3");
      Base.selectPlotTab("beats");
      const c = ch();
      ensureBeatOriginals(c);
      c.beats[1].text = "星瑾把银行卡放回桌角，没立刻走，冷着脸问他那六年到底去了哪";
      T3.inlinePending = {
        paraIdx: 0,
        oldText: c.prose[0],
        newText: c.prose[0].replace("还没开", "仍静着").replace("放了一整夜", "在夜气里塌了半角"),
        note: "润色第 1 段",
      };
      T3.inlineOpen = true;
      renderAll();
      // 立刻弹出互斥对话框，也可关掉后手动再点“重写这段”复现
      enterRewriteRange(["b3_2"]);
      return;
    }

    if (name === "draft-existing") {
      Base.selectChapter("3");
      Base.selectPlotTab("draft");
      T3.dirOpen = true;
      T3.dirItems = JSON.parse(JSON.stringify(ALT_DIRECTIONS.daily));
      T3.dirConfirmId = T3.dirItems[0].id;
      renderAll();
      return;
    }

    if (name === "nomodel") {
      Base.selectChapter("3");
      Base.selectPlotTab("beats");
      const c = ch();
      ensureBeatOriginals(c);
      c.beats[1].text = "星瑾把银行卡放回桌角，没立刻走，冷着脸问他那六年到底去了哪";
      enterRewriteRange(["b3_2"]);
      Base.mockModel.setStatus("unconfigured");
      startLocalRewrite(0, "");
      return;
    }

    if (name === "fail") {
      Base.selectChapter("3");
      Base.selectPlotTab("beats");
      const c = ch();
      ensureBeatOriginals(c);
      c.beats[1].text = "星瑾把银行卡放回桌角，没立刻走，冷着脸问他那六年到底去了哪";
      enterRewriteRange(["b3_2"]);
      Base.mockModel.setStatus("network");
      startLocalRewrite(0, "");
      return;
    }

    if (name === "handwritten") {
      Base.selectChapter("4");
      Base.selectPlotTab("beats");
      renderAll();
      return;
    }
  }

  /* ── 绑定演示条事件 ── */
  document.querySelectorAll("#dev-demo-bar [data-demo]").forEach((btn) => {
    btn.addEventListener("click", () => applyDemoScene(btn.getAttribute("data-demo")));
  });
  document.getElementById("btn-demo-more").addEventListener("click", (e) => {
    e.stopPropagation();
    document.getElementById("dev-demo-menu").classList.toggle("is-open");
  });
  document.getElementById("btn-demo-theme").addEventListener("click", () => {
    Base.setAppearance(Base.state.appearance === "dark" ? "light" : "dark");
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#dev-demo-bar")) {
      document.getElementById("dev-demo-menu").classList.remove("is-open");
    }
    if (T3.dockPopoverOpen && !e.target.closest("#slot-plot-dock")) {
      T3.dockPopoverOpen = false;
      renderEnhancedDock();
    }
  });

  /* ── 首次挂载 & URL 参数直达（?scene=range&theme=dark） ── */
  const qs = new URLSearchParams(location.search);
  const initScene = qs.get("scene");
  if (initScene) {
    applyDemoScene(initScene);
  } else {
    renderAll();
  }
  if (qs.get("theme") === "dark") {
    Base.setAppearance("dark");
  }

  window.NBTopic3 = { state: T3, applyDemoScene };
})();
