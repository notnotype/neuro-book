/**
 * 小说站阅读器第 2 轮样本适配器：复用第 1 轮 `../samples.ts` 中的《青灯录》作品、目录与评论数据，
 * 并将第 38 章升级为与 `packages/nb-site-novels/src/content/sanitizer.ts` 输出形状完全一致的方言 `ReaderBlock[]`。
 * 本文件仅由原型入口 `NovelsReaderApp.vue` 使用，所有 `reader/NovelsReader*.vue` 子组件均不依赖它。
 */
import type {SampleCommentThread, SampleParagraph, SampleWork} from "../model";
import {extractChapterOrdinal} from "../model";
import {findWorkById, INITIAL_CHAPTER_COMMENTS, INITIAL_PARAGRAPH_COMMENTS, SAMPLE_READER_USER} from "../samples";
import type {ReaderBlock, ReaderChapterMeta, ReaderVolumeGroup} from "./reader-core";

export {INITIAL_CHAPTER_COMMENTS, INITIAL_PARAGRAPH_COMMENTS, SAMPLE_READER_USER};

export interface ReaderSampleChapter {
    readonly meta: ReaderChapterMeta;
    readonly blocks: readonly ReaderBlock[];
}

export const DEMO_LISTEN_STATUS = {
    sentenceIndex: 3,
    totalSentences: 18,
    label: "正在朗读第 3 句",
    anchorParagraphKey: "p-3",
} as const;

/** 用于验证“单块高过整页时独占一页并在页内滚动、不裁切文字”的超长标注块样本。 */
export const OVERSIZED_CALLOUT_BLOCK: ReaderBlock = {
    blockIndex: 999,
    paragraphKey: "p-oversized-archive",
    commentable: true,
    blockType: "callout",
    renderedHtml: [
        '<aside class="nb-callout" data-kind="note">',
        '<div class="nb-callout-title">河工司长卷抄录 · 景和十二年冬至巡灯值班簿（超高块滚动验证）</div>',
        "<p>子时初刻，西水关外潮头较往年高出二尺四寸，条石缝隙渗出微凉白雾，初如炊烟，半盏茶后渐转青碧。守关甲长连击三遍梆子，东市至西市四十九根生铁灯柱依次添满新炼菜籽油，灯芯剪至三分长。</p>",
        "<p>子时二刻，西半坊米行伙计失魂走出店门，赤足立于雪泥之中，自称听见十年前已故兄长在桥头唤其小名。巡夜皂隶二人将其搀回廊下，喂姜汤半碗，盏茶后方辨认出自家招牌，却全不记得方才如何落闩开户。</p>",
        "<p>子时三刻，第一柱至第十六柱油面骤降半寸，火焰收作豆粒大小，灯罩内壁凝出一层细霜。三位老匠自署库取出前朝河工秘录核对井眼编号，查明四十九柱仅属外环泄压之列，其下砖券暗渠尽头实连西水关外鹅卵石滩。</p>",
        "<p>丑时初刻，潮势稍缓而雾色愈沉。老匠沈氏与记档吏周氏请命开启第五十柱青琉璃灯以返还碎忆、平复井压。城守府令箭旋即抵达闸口，传谕称河工旧账尚未核销，严禁擅动外堤青砖，违者以私毁官渠论处。</p>",
        "<p>丑时二刻，外堤临时筑起两道草袋土堰，第五十柱铜盘以三层青砖覆压，仅余半截裂纹灯罩收归樟木旧匣。灯署值房自此封存全部涉事卷宗，另嘱后任记档吏：每逢七年冬至前夜，务必巡查西关石滩潮痕与哑铃动静。</p>",
        "<p>丑时三刻，四十九柱火色复明，西半坊街巷恢复静谧。黎明鸡鸣时，簿册末尾仅余两枚朱红指印，余行留白待后人补记。凡见此卷者，当先验铃壁寒温，再辨灯油余量，切勿于大雾起潮之夜独行水栅之下。</p>",
        "<p>寅时初刻，雪止风回，城门照常启钥。行商脚夫踏过新扫的青石长街，彼此拱手道早安，竟无人再提昨夜七声钟鸣与街口白雾。唯修船棚檐下积冰之中，仍封着一缕散而不尽的沉香灰气。</p>",
        "</aside>",
    ].join(""),
};

function escapeHtml(text: string): string {
    return text.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;").replace(/"/gu, "&quot;");
}

function paragraphsToBlocks(paragraphs: readonly SampleParagraph[]): ReaderBlock[] {
    return paragraphs.map((p, idx) => ({
        blockIndex: idx,
        paragraphKey: p.key,
        commentable: true,
        blockType: "paragraph",
        renderedHtml: `<p>${escapeHtml(p.text)}</p>`,
    }));
}

/**
 * 沿用第 1 轮《青灯录》第 38 章的 20 段纯文字，并在叙事节点自然插入与 `sanitizer.ts` 输出完全一致的方言块。
 * 涵盖：`nb-align`、`<h2>`、`nb-callout`（`note` / `warning`）、`nb-bilingual`（译文节点在原文之前）、
 * `<blockquote>`、`<ul>`、`<hr>`（`commentable: false`）、`<ruby><rt>`、`<mark>`、`<sup class="nb-footnote-ref">`、
 * `<sub>`、`<span data-color="sienna">`、安全行内链接 `<a>`、`<strong>`、`<em>` 与 `nb-footnote-def`。
 */
function buildChapter38DialectBlocks(baseParagraphs: readonly SampleParagraph[]): ReaderBlock[] {
    const raw = (index: number): string => escapeHtml(baseParagraphs[index]?.text ?? "");
    const entries: Array<Omit<ReaderBlock, "blockIndex">> = [
        // 居中对齐题记（nb-align[data-align="center"]）
        {
            paragraphKey: "b-epigraph",
            commentable: true,
            blockType: "align",
            renderedHtml: '<div class="nb-align" data-align="center"><p>冬雨歇作烟，残图指暗泉。<br>四十九灯外，尚有一钟悬。</p></div>',
        },
        // 二级标题
        {
            paragraphKey: "b-h2-1",
            commentable: true,
            blockType: "heading",
            renderedHtml: "<h2>一 · 残图与碑阴</h2>",
        },
        // 第 1 段：保留 p-1 锚点以衔接第 1 轮段评，融入 ruby 注音、em 楷体强调与 strong
        {
            paragraphKey: "p-1",
            commentable: true,
            blockType: "paragraph",
            renderedHtml:
                "<p>白沙渡的冬雨一连下了三日，到第四日黄昏才渐渐歇成一层<em>若有似无的寒烟</em>。修船棚的杉木顶被雨水压得发沉，檐角垂下一排细密的水珠，每隔几息便滴进门前的青石浅坑，敲出清脆而疏落的回音。沈晦坐在翻扣过来的旧乌篷船底上，膝头摊开那幅从河神庙暗格里取出的<strong>残缺水脉图</strong>。煤油罩灯悬在梁下，被穿堂风推着微微打转，昏黄的光斑随之在发黄的<ruby>桑皮纸<rt>sāng pí zhǐ</rt></ruby>上来回游移，把那些早已被泥沙淤平的旧河道照得宛如一条条正在缓缓苏醒的细脉。</p>",
        },
        // 第 2 段：保留 p-2 锚点
        {
            paragraphKey: "p-2",
            commentable: true,
            blockType: "paragraph",
            renderedHtml: `<p>${raw(1)}</p>`,
        },
        // 第 3 段：融入 mark 高亮、脚注上标 sup、编号下标 sub 与 <a> 标签（标签形状同 sanitizer.ts:320；#footnote-1 为原型内站内锚点占位，现网 safeHref 仅放行 http/https/mailto）
        {
            paragraphKey: "p-3",
            commentable: true,
            blockType: "paragraph",
            renderedHtml:
                '<p>沈晦用竹签轻轻点在图幅中央一个极小的墨圈上。那个位置既不是码头，也不是闸口，而是他在东市走了七年的第四十九根与第一根灯柱之间的中轴。“你看这些细斜线，”他把纸面往炭盆旁挪近半寸，好让光斜斜切过去，“寻常水图画滩涂用横点，画芦苇用短撇，唯有画地下砖券暗渠才用密排斜纹。而且你算算上面标的井眼间距——<mark>每隔三十六步一口气井</mark>，图角刻着河工编号甲<sub>七</sub>，全城拢共四十九口，正好压在如今每一根生铁灯柱的柱脚下面<sup class="nb-footnote-ref">[1]</sup>。”相关旧档亦见<a href="#footnote-1" rel="noopener noreferrer ugc">碑阴补记注脚</a>。</p>',
        },
        // 标注块（nb-callout，使用 sanitizer 真实属性 data-kind="note"）
        {
            paragraphKey: "b-callout-note",
            commentable: true,
            blockType: "callout",
            renderedHtml:
                '<aside class="nb-callout" data-kind="note"><div class="nb-callout-title">河工司旧档 · 碑阴补记</div><p>景和十五年重修四十九灯碑阴残文，存隶书四组：<strong>浊雾溢井</strong>、<strong>照夜失声</strong>、<strong>借灯镇念</strong>、<strong>七年一易</strong>。原石今卧县志馆后库北廊。</p></aside>',
        },
        // 双语对照块（nb-bilingual，严格按 sanitizer 输出顺序：译文节点在前、原文节点在后）
        {
            paragraphKey: "b-bilingual-bell",
            commentable: true,
            blockType: "bilingual",
            renderedHtml:
                '<div class="nb-bilingual"><p class="nb-bilingual__translation">照亮长夜而自身不鸣，听见低响的人终将渡回旧岸；每逢七年潮生，青灯自会显现。</p><p>照夜無聲，聞者歸渡；七載潮生，青燈自見。</p></div>',
        },
        // 第 4 段
        {
            paragraphKey: "p-4",
            commentable: true,
            blockType: "paragraph",
            renderedHtml: `<p>${raw(3)}</p>`,
        },
        // 第 5 段：融入 data-color（CSS Color 4 颜色名 sienna，位于 nb-markdown-core 白名单内）
        {
            paragraphKey: "p-5",
            commentable: true,
            blockType: "paragraph",
            renderedHtml:
                '<p>沈晦端起碗抿了一口热粥，辛辣的姜气顺着喉咙滑下去，把连日奔波积在胸口的潮冷逼散了几分。他低头细看那几页拓片，石碑大约立于大火之后第三年，原本记的是重修四十九灯的捐银名录，可碑阴角落里却以朱笔圈着一行小字：<span data-color="sienna">景和十二年冬·第五十柱封存记</span>。字迹多半已被风霜磨平，唯有“七年一易”四字刻痕尤深。看到最后四个字时，沈晦捏着瓷勺的手指微微一紧——今年冬至，恰恰是他进灯署当差满七年的整日。</p>',
        },
        // 不可评论的场景分隔线（sanitizer 规则：hr 的 commentable 为 false、paragraphKey 为 null）
        {
            paragraphKey: null,
            commentable: false,
            blockType: "hr",
            renderedHtml: "<hr>",
        },
        // 第 6–8 段
        {paragraphKey: "p-6", commentable: true, blockType: "paragraph", renderedHtml: `<p>${raw(5)}</p>`},
        {paragraphKey: "p-7", commentable: true, blockType: "paragraph", renderedHtml: `<p>${raw(6)}</p>`},
        {
            paragraphKey: "p-8",
            commentable: true,
            blockType: "paragraph",
            renderedHtml:
                "<p>阿檀立刻找来一块磨得薄透的水晶放大片，借着煤油灯的强光替他一字一字辨读。“是……<em>‘照夜无声，闻者归渡’</em>，”她念完抬起眼，眸子里映着晃动的火苗，“这不是法器，也不是道观里做法事的法铃。早年水手夜间行雾河，船头挂明铃报方位，船尾<ruby>缒<rt>zhuì</rt></ruby>哑铃镇舱底；哑铃里原本封的不是铁丸，而是一截吸饱了沉香与朱砂的旧灯芯，平常敲不响，只有碰到真正从暗渠深处漫出来的青雾时，铃壁才会发烫作鸣。”</p>",
        },
        // 二级标题 2
        {
            paragraphKey: "b-h2-2",
            commentable: true,
            blockType: "heading",
            renderedHtml: "<h2>二 · 樟木旧匣</h2>",
        },
        {paragraphKey: "p-9", commentable: true, blockType: "paragraph", renderedHtml: `<p>${raw(8)}</p>`},
        {paragraphKey: "p-10", commentable: true, blockType: "paragraph", renderedHtml: `<p>${raw(9)}</p>`},
        {paragraphKey: "p-11", commentable: true, blockType: "paragraph", renderedHtml: `<p>${raw(10)}</p>`},
        {paragraphKey: "p-12", commentable: true, blockType: "paragraph", renderedHtml: `<p>${raw(11)}</p>`},
        // 引用块（父亲家书末尾亲笔）
        {
            paragraphKey: "p-13",
            commentable: true,
            blockType: "blockquote",
            renderedHtml:
                "<blockquote><p>吾若不测，灯柱虽毁，柱基铜盘犹埋于西关青砖三尺之下。每逢七年冬至前夜，青灯必应潮汐自现一时辰。彼时若有人持哑铃归位，可令暗渠重通，旧忆自复；切记，莫恨周叔，他替我活下来守住这只木匣，比死更难。</p></blockquote>",
        },
        // 警戒类 callout（data-kind="warning"）
        {
            paragraphKey: "b-callout-warning",
            commentable: true,
            blockType: "callout",
            renderedHtml:
                '<aside class="nb-callout" data-kind="warning"><div class="nb-callout-title">城守府急谕</div><p>今夜戌时封锁西水关外堤，运生石灰十车浇筑鹅卵石滩，闲人近岸者一概拿问。</p></aside>',
        },
        {paragraphKey: "p-14", commentable: true, blockType: "paragraph", renderedHtml: `<p>${raw(13)}</p>`},
        {paragraphKey: "p-15", commentable: true, blockType: "paragraph", renderedHtml: `<p>${raw(14)}</p>`},
        // 无序列表（渡江随行器物）
        {
            paragraphKey: "b-list-gear",
            commentable: true,
            blockType: "list",
            renderedHtml:
                "<ul><li><p>沈晦：铜油壶、无声铜铃与细布裹严的半截青琉璃灯罩。</p></li><li><p>阿檀：火折、短撬棍与两卷备急麻绳。</p></li><li><p>顾言：红纸风灯一盏，守砖窑高坡晃灯示警。</p></li></ul>",
        },
        // 分隔线 2
        {
            paragraphKey: null,
            commentable: false,
            blockType: "hr",
            renderedHtml: "<hr>",
        },
        {paragraphKey: "p-16", commentable: true, blockType: "paragraph", renderedHtml: `<p>${raw(15)}</p>`},
        {paragraphKey: "p-17", commentable: true, blockType: "paragraph", renderedHtml: `<p>${raw(16)}</p>`},
        {paragraphKey: "p-18", commentable: true, blockType: "paragraph", renderedHtml: `<p>${raw(17)}</p>`},
        {paragraphKey: "p-19", commentable: true, blockType: "paragraph", renderedHtml: `<p>${raw(18)}</p>`},
        {paragraphKey: "p-20", commentable: true, blockType: "paragraph", renderedHtml: `<p>${raw(19)}</p>`},
        // 脚注定义块
        {
            paragraphKey: "b-footnote-1",
            commentable: true,
            blockType: "footnote",
            renderedHtml:
                '<div class="nb-footnote-def" data-footnote="1"><p>[1] 淮阴旧尺一步合今约五尺二寸，三十六步一井系前朝砖券暗渠通风换气之制。</p></div>',
        },
    ];

    return entries.map((entry, blockIndex) => ({...entry, blockIndex}));
}

export function getSampleWork(workId = "qingdeng-lu"): SampleWork {
    return findWorkById(workId);
}

export function buildReaderVolumeGroups(work: SampleWork, reversed: boolean): ReaderVolumeGroup[] {
    const groups = work.volumes.map((volume) => {
        const list = work.chapters
            .filter((ch) => ch.volumeId === volume.id)
            .map((ch) => ({
                id: ch.id,
                title: ch.title,
                wordCount: ch.wordCount,
                updatedAt: ch.publishedAt,
            }));
        return {
            id: volume.id,
            title: volume.title,
            chapters: reversed ? [...list].reverse() : list,
        };
    });
    return reversed ? [...groups].reverse() : groups;
}

export function getSampleChapter(
    work: SampleWork,
    chapterId: string,
    options?: {readonly includeOversizedBlock?: boolean},
): ReaderSampleChapter | null {
    const idx = work.chapters.findIndex((item) => item.id === chapterId);
    if (idx < 0) return null;
    const chapter = work.chapters[idx]!;
    const volumeTitle = work.volumes.find((v) => v.id === chapter.volumeId)?.title ?? "";
    const prevChapterId = idx > 0 ? work.chapters[idx - 1]!.id : null;
    const nextChapterId = idx < work.chapters.length - 1 ? work.chapters[idx + 1]!.id : null;

    const rawParagraphs: readonly SampleParagraph[] =
        chapter.paragraphs && chapter.paragraphs.length > 0
            ? chapter.paragraphs
            : [
                  {key: `${chapter.id}-p-1`, text: "夜潮未退，白沙渡口四十九盏生铁路灯在薄雾里排作一线微黄。风从河面斜斜掠过，吹得堤岸苇叶沙沙作响。"},
                  {key: `${chapter.id}-p-2`, text: "沈晦合上手中簿册，将半截裹布青琉璃灯罩重新收入怀中。远处水栅传来一阵低沉的铁链牵动声，像极了七年前冬至前夜的回响。"},
                  {key: `${chapter.id}-p-3`, text: "阿檀提着防风油灯走到石阶边，回头望见城垣上一缕未散的灯影，低声道：“潮头快到了，趁雾厚先过桥。”"},
              ];
    const baseBlocks = chapter.id === "ch-38" ? buildChapter38DialectBlocks(rawParagraphs) : paragraphsToBlocks(rawParagraphs);
    const blocks = options?.includeOversizedBlock
        ? [
              ...baseBlocks.slice(0, 3),
              {...OVERSIZED_CALLOUT_BLOCK, blockIndex: 3},
              ...baseBlocks.slice(3).map((b, i) => ({...b, blockIndex: i + 4})),
          ]
        : baseBlocks;

    const authorNote =
        chapter.authorNote?.trim() ||
        (chapter.id === "ch-38"
            ? "这一章把前两卷散在灯柱、哑铃与碑阴里的几条暗线收拢到修船棚一夜。下一章正式踏入西水关外堤，谢谢一路追读到这里的各位。"
            : "");

    return {
        meta: {
            id: chapter.id,
            title: chapter.title,
            volumeTitle,
            ordinal: extractChapterOrdinal(chapter.title, idx + 1),
            wordCount: chapter.wordCount,
            updatedAt: chapter.publishedAt,
            authorNote,
            prevChapterId,
            nextChapterId,
        },
        blocks,
    };
}

export function cloneChapterComments(): Record<string, SampleCommentThread[]> {
    const out: Record<string, SampleCommentThread[]> = {};
    for (const [chapterId, threads] of Object.entries(INITIAL_CHAPTER_COMMENTS)) {
        out[chapterId] = threads.map((t) => ({...t, replies: [...t.replies]}));
    }
    return out;
}

export function cloneParagraphComments(): Record<string, Record<string, SampleCommentThread[]>> {
    const out: Record<string, Record<string, SampleCommentThread[]>> = {};
    for (const [chapterId, byKey] of Object.entries(INITIAL_PARAGRAPH_COMMENTS)) {
        out[chapterId] = {};
        for (const [key, threads] of Object.entries(byKey)) {
            out[chapterId]![key] = threads.map((t) => ({...t, replies: [...t.replies]}));
        }
    }
    // 补一条方言双语块的段评样本，直观验证非 paragraph 可评论块支持段评。
    out["ch-38"] = out["ch-38"] ?? {};
    out["ch-38"]!["b-bilingual-bell"] = [
        {
            id: "pc-38-bi-1",
            authorName: "谢青梧",
            authorInitial: "谢",
            body: "十六字铭文和前文哑铃内壁的小篆完全呼应，古今对照读起来很有碑刻余韵。",
            createdAt: "2026-12-03",
            replies: [],
        },
    ];
    return out;
}

/** 第 3 轮引用与标注视觉评审专用样本章 ID（仅追加，不改动既有章节与样本行）。 */
export const QUOTE_SHOWCASE_CHAPTER_ID = "ch-quote-showcase";

/**
 * 《青灯录》续章样本《旧匣十三纸》：以连贯叙事自然穿插 `blockquote`（单段、多段、带 `——` 署名、
 * 二层嵌套、含列表、跨半屏长信）与 `nb-callout`（`note`、`tip`、`warning`、`danger`、无标题、
 * 未知类型 `folklore`、标题配多段与列表、超长案卷），HTML 结构严格对齐 `sanitizer.ts` 真实输出。
 */
function buildQuoteShowcaseBlocks(): ReaderBlock[] {
    const entries: Array<Omit<ReaderBlock, "blockIndex">> = [
        // 居中题记
        {
            paragraphKey: "qs-epigraph",
            commentable: true,
            blockType: "align",
            renderedHtml:
                '<div class="nb-align" data-align="center"><p>纸烬犹存墨，函封未冷霜。<br>莫嫌残句短，字字抵更长。</p></div>',
        },
        // 二级标题 1
        {
            paragraphKey: "qs-h2-1",
            commentable: true,
            blockType: "heading",
            renderedHtml: "<h2>一 · 暗格残笺</h2>",
        },
        // 开篇叙事（含注音、高亮、楷体强调、粗体与脚注角标）
        {
            paragraphKey: "qs-p-1",
            commentable: true,
            blockType: "paragraph",
            renderedHtml:
                '<p>亥时三刻，外头潮声像隔着一层湿棉絮滚过青石滩。沈晦反手落了修船棚的木闩，将樟木旧匣倾倒在干草席上。除开那枚发冷的哑铃与半截青琉璃灯罩，匣底夹层里竟还压着一叠用<ruby>油纸<rt>yóu zhǐ</rt></ruby>缠紧的旧笺，边角微卷，凑近煤油灯一嗅，仍是<em>七年前灯署库房里的松烟与樟脑味</em>。阿檀数了一遍，连同两页残拓、一纸官示与几条夹签，拢共<strong>十三纸</strong><sup class="nb-footnote-ref">[1]</sup>。</p>',
        },
        // 引用块 1：单段（回忆里的话）
        {
            paragraphKey: "qs-bq-single",
            commentable: true,
            blockType: "blockquote",
            renderedHtml:
                "<blockquote><p>哪一日你见西关的灯焰不随风倒，反而齐齐往井口里俯身，便别再往城守府递簿子了，拆开樟木匣最底那层松板。</p></blockquote>",
        },
        {
            paragraphKey: "qs-p-2",
            commentable: true,
            blockType: "paragraph",
            renderedHtml:
                "<p>那是景和十二年冬至前两日，父亲在廊下替他系围巾时随口落下的叮嘱。彼时他刚满十四岁，只当老人被连月阴雨熬出了心病。如今指尖拂过最上面那张半掌宽的碑铭拓片，才猛然发觉墨痕深处藏着同一副笔力——<mark>竖钩收锋极紧，末笔略向右顿</mark>，正是父亲年轻时在河工司刻界桩的手路。</p>",
        },
        // 引用块 2：带署名行（正文末段以“——”开头）
        {
            paragraphKey: "qs-bq-signed",
            commentable: true,
            blockType: "blockquote",
            renderedHtml:
                "<blockquote><p>四十九灯照行客，唯余一盏照旧名。潮来莫问碑前字，水落自闻砖下声。</p><p>——景和十二年冬，灯署老匠沈砚镌于西关北礅</p></blockquote>",
        },
        // 标注块 1：note（设定/案卷摘抄）
        {
            paragraphKey: "qs-co-note",
            commentable: true,
            blockType: "callout",
            renderedHtml:
                '<aside class="nb-callout" data-kind="note"><div class="nb-callout-title">县志馆案卷摘录 · 北礅界碑</div><p>淮阴西水关原设南北两座石礅，北礅紧邻鹅卵石滩泄水涵洞。景和十三年修志时，碑录条目仅余“北礅石蚀无文”六字，未载工匠姓名与镌刻年月。</p></aside>',
        },
        // 双语对照块（译文在前、原文在后，严格对齐 sanitizer.ts 输出）
        {
            paragraphKey: "qs-bilingual",
            commentable: true,
            blockType: "bilingual",
            renderedHtml:
                '<div class="nb-bilingual"><p class="nb-bilingual__translation">灯熄灭时河水未必平静，铭文被刮去后旧事也未曾消散；守门的人只需记住开闸的时辰。</p><p>燈滅潮未平，銘刓事猶在；司鑰無他求，唯記啟閘辰。</p></div>',
        },
        {
            paragraphKey: "qs-p-3",
            commentable: true,
            blockType: "paragraph",
            renderedHtml:
                "<p>第二层油纸拆开得极慢，浆糊早被淮河的潮气洇脆，一碰便簌簌掉粉。里头折着一封未曾寄出的素笺家书，封皮只写“吾儿晦亲启”五个小字，没有邮戳，想来当年便直接压进了匣底。</p>",
        },
        // 引用块 3：多段 + 带署名行
        {
            paragraphKey: "qs-bq-multi",
            commentable: true,
            blockType: "blockquote",
            renderedHtml: [
                "<blockquote>",
                "<p>晦儿见字如晤：今岁霜降比往年早了七日，东市卖糖炒栗子的老马还未出摊，西关水栅先结了一层薄冰。我昨夜巡完末班灯，衣襟上沾的白霜到卯时烤炭盆才化开，顺手替你把棉鞋烘在炉沿上了。</p>",
                "<p>灯署近来风声紧，城守府新派来的录事三天两头翻查前朝河工图。你周叔性子闷，嘴上不肯劝我，夜里却悄悄把第五十柱的旧图底抄了两份，一份塞进灶膛烧作灰给人看，另一份缝进了你过冬那床青布被角。</p>",
                "<p>若开春我还安稳坐在署里算油账，这封信便权作废纸，父子俩去渡口吃碗热鳝面。若我走得急，千万别在人前露出半点查账的心思，先把自己养得结实，再谈替旧人点灯。</p>",
                "<p>——父砚手草于景和十二年霜降夜</p>",
                "</blockquote>",
            ].join(""),
        },
        // 标注块 2：tip（老匠手札诀窍）
        {
            paragraphKey: "qs-co-tip",
            commentable: true,
            blockType: "callout",
            renderedHtml:
                '<aside class="nb-callout" data-kind="tip"><div class="nb-callout-title">守灯手札 · 验雾听铃诀</div><p>寻常河雾沾灯罩即化水珠，顺玻壁直流；暗渠溢出的青雾贴罩成霜，拭之微苦。遇霜时须将哑铃贴近砖缝半寸，停息三拍再听，切忌以指叩铃，免得惊散余温。</p></aside>',
        },
        // 不可评论的场景分隔线
        {
            paragraphKey: null,
            commentable: false,
            blockType: "hr",
            renderedHtml: "<hr>",
        },
        // 二级标题 2
        {
            paragraphKey: "qs-h2-2",
            commentable: true,
            blockType: "heading",
            renderedHtml: "<h2>二 · 抄本里的抄本</h2>",
        },
        {
            paragraphKey: "qs-p-4",
            commentable: true,
            blockType: "paragraph",
            renderedHtml:
                "<p>阿檀把炭盆里的栗炭拨亮一寸，顺手递过几页竹纸手抄。笔迹不是父亲的，字脚微微左倾，每行末尾喜欢拖一点细墨——那是周叔记油料出入册的习惯。纸页录的是前朝《淮阴水经注疏》的一段佚文，佚文之中又转引了更早的修闸旧记。</p>",
        },
        // 引用块 4：嵌套二层（书中书再引旧碑）
        {
            paragraphKey: "qs-bq-nested",
            commentable: true,
            blockType: "blockquote",
            renderedHtml: [
                "<blockquote>",
                "<p>予客居淮阴十载，尝于秋潦退后访西关废堤。老闸夫指水底青砖言，建炎初年凿渠分流，每三十六步立气井一通，非独泄湿气而已。其时石工立约于井栏，余亲见残字云：</p>",
                "<blockquote>",
                "<p>井满则钟自鸣，钟鸣则灯当易。封其口者，一时得安；塞其脉者，七载必偿。后之司水者，慎勿以灰石填第五十眼。</p>",
                "<p>——建炎三年秋，修闸石工三十六人同立</p>",
                "</blockquote>",
                "<p>今堤上铁灯林立，问及第五十眼所在，坊间少壮皆摇头不知，独卖苇席的老妇夜闻水声犹掩户息烛。</p>",
                "<p>——周氏抄自《淮阴水经注疏》残卷</p>",
                "</blockquote>",
            ].join(""),
        },
        // 标注块 3：warning（告示急谕）
        {
            paragraphKey: "qs-co-warning",
            commentable: true,
            blockType: "callout",
            renderedHtml:
                '<aside class="nb-callout" data-kind="warning"><div class="nb-callout-title">城守府封堤急谕</div><p>冬至前夜戌时起，西水关外堤三里一概戒严。沿河渔船一律收泊南岸，各户临街门窗须于二更前落闩，不得窥视官役运料；擅越木栅者，以扰乱河防论处。</p></aside>',
        },
        {
            paragraphKey: "qs-p-5",
            commentable: true,
            blockType: "paragraph",
            renderedHtml:
                "<p>压在急谕下面的，是一张撕去半枚骑缝印的库房移交单。单上墨迹仓促，有几笔洇得发毛，像是站在滴水的檐廊下仓皇勾画出来的。</p>",
        },
        // 引用块 5：内部包含列表与署名
        {
            paragraphKey: "qs-bq-list",
            commentable: true,
            blockType: "blockquote",
            renderedHtml: [
                "<blockquote>",
                "<p>兹于景和十二年冬至子夜，移交第五十柱封存器物如下，交割无误：</p>",
                "<ul>",
                "<li><p>青琉璃灯罩残片两弧，以细葛布三层裹定，内壁霜纹未拭。</p></li>",
                "<li><p>无声铜铃一枚，重九两四钱，铃腹小篆十六字尚可辨识。</p></li>",
                "<li><p>沉香朱砂旧灯芯三寸，封存于锡口小瓷瓶内，蜡印完好。</p></li>",
                "<li><p>砖券暗渠实测草图一轴，缺东南水门一角，已注红签待补。</p></li>",
                "</ul>",
                "<p>以上四宗交周氏暂管，非逢七年潮生且得双签互验，不得启匣。</p>",
                "<p>——交件人沈砚 · 承管人周伯安</p>",
                "</blockquote>",
            ].join(""),
        },
        // 标注块 4：danger（朱笔禁令）
        {
            paragraphKey: "qs-co-danger",
            commentable: true,
            blockType: "callout",
            renderedHtml:
                '<aside class="nb-callout" data-kind="danger"><div class="nb-callout-title">灯署秘录 · 绝禁条目</div><p>凡青雾漫过第三阶青砖之际，严禁以明火直探井眼，亦不得在无哑铃定心之时回应雾中唤名。失声者尚可借姜汤与旧灯引回，应声踏入石滩者，自前朝以来未见生还。</p></aside>',
        },
        // 标注块 5：无标题（纯正文按语夹条）
        {
            paragraphKey: "qs-co-untitled",
            commentable: true,
            blockType: "callout",
            renderedHtml:
                '<aside class="nb-callout" data-kind="note"><p>纸页背面另有半行极淡的铅笔小字，似是后来补记：若阿檀同往，切记先把红签草图留一页在修船棚梁上，莫把全部退路带过水栅。</p></aside>',
        },
        // 标注块 6：未知类型（验证体面缺省画法）
        {
            paragraphKey: "qs-co-unknown",
            commentable: true,
            blockType: "callout",
            renderedHtml:
                '<aside class="nb-callout" data-kind="folklore"><div class="nb-callout-title">白沙渡船家杂记</div><p>老跑船的说，冬至夜过西水关听见七下哑钟，不要数到第八下。数完七下便把船篙横搁膝头，往水面撒一把陈茶末，雾里那些记路的老灯影就会自己让开半条航道。</p></aside>',
        },
        // 标注块 7：标题 + 多段 + 有序列表
        {
            paragraphKey: "qs-co-rich",
            commentable: true,
            blockType: "callout",
            renderedHtml: [
                '<aside class="nb-callout" data-kind="info">',
                '<div class="nb-callout-title">冬至换班规程 · 灯署旧例</div>',
                "<p>每逢七年冬至，外堤风潮骤紧，寻常单人巡更之制一律暂停，改由三人成组按刻接替：</p>",
                "<ol>",
                "<li><p>戌时点验四十九柱灯油余量，油面低于三指者当场补满，旧芯不得随手弃入暗沟。</p></li>",
                "<li><p>子时前两人同行西关石滩，一人提风灯照阶，一人持哑铃贴礅候潮，相距不得逾十步。</p></li>",
                "<li><p>寅时潮落雾散，无论有无异响，均须在值班簿末尾落墨签押，并由留守高坡之人复核钟数。</p></li>",
                "</ol>",
                "<p>上述旧例自景和十三年起停行，唯值房铜牌仍悬于北墙门后。</p>",
                "</aside>",
            ].join(""),
        },
        // 分隔线 2
        {
            paragraphKey: null,
            commentable: false,
            blockType: "hr",
            renderedHtml: "<hr>",
        },
        // 二级标题 3
        {
            paragraphKey: "qs-h2-3",
            commentable: true,
            blockType: "heading",
            renderedHtml: "<h2>三 · 末纸长函与封存录</h2>",
        },
        {
            paragraphKey: "qs-p-6",
            commentable: true,
            blockType: "paragraph",
            renderedHtml:
                "<p>匣底最末两件叠得极厚。上头一封折成三折，密密麻麻写满四面宣纸，是沈砚封灯当夜伏在闸口石案上赶就的长信；底下一卷则是河工司封存簿的抄底，两件并在一起，把七年前那个大雪夜从头到尾补成了整圆。</p>",
        },
        // 引用块 6：跨半屏长引文（五段长信 + 落款）
        {
            paragraphKey: "qs-bq-long",
            commentable: true,
            blockType: "blockquote",
            renderedHtml: [
                "<blockquote>",
                "<p>晦儿，当你真正读完前面几纸，外头多半已经又到七年冬至。灯油快熬干了，石案冰得握不住笔，我把最紧要的话挑明白写下，字迹歪斜处莫笑你爹老眼昏花。</p>",
                "<p>世人皆以为灯署四十九盏生铁路灯是为了替夜归人照亮街巷。其实头一辈河工立灯时，准准算的是淮阴地下三十六条砖券暗渠的喘息。城修得越厚，街铺得越平，地底下积着的湿寒与旧声就越没有去处。<em>四十九柱是外环，第五十柱青琉璃灯才是泄压的门闩。</em>门闩平常合着，七年一开，好让淤塞的潮气和滞留的念头顺水归海。</p>",
                "<p>今夜丑时之前，我原本已经撬松了外堤第一层青砖。井底青雾翻上来时并不骇人，倒像夏夜掀开地窖门扑面而来的凉风，雾里隐约传来许多年前码头号子与孩童念书的碎响。城守府的人偏在那一刻举着令箭赶到，他们怕的不是雾，而是暗渠重开之后，当年挪用河防银、拿薄砖顶替条石的旧账一并浮出水面。</p>",
                "<p>我把青琉璃灯罩摔裂了一半，故意演成油面走火的假象，才逼得他们只敢覆砖封盘、不敢当场掘井毁铃。周叔替我接走了木匣，也接走了往后七年装聋作哑的罪受。<strong>这世上往前冲只需要一腔热血，站在原地守一只不能开的旧匣，才最磨人骨头。</strong>日后若再见他步履蹒跚、言语含糊，替我多敬他一杯温黄酒。</p>",
                "<p>天快亮了，雪片落进砚台，墨已经淡成灰水。你不必背着我的执念去当什么英雄；若外堤安稳、百姓照旧夜行无虞，便把哑铃沉进白沙渡最深处，回头过你自己的清净日子。可若今夜青雾再起，铜铃在你掌心发烫——孩子，记得先把后路灯挂稳，再替这座城开一次门。</p>",
                "<p>——父沈砚绝笔 · 景和十二年冬至寅初</p>",
                "</blockquote>",
            ].join(""),
        },
        {
            paragraphKey: "qs-p-7",
            commentable: true,
            blockType: "paragraph",
            renderedHtml:
                "<p>棚内静得能听见灯芯偶尔爆开的轻响。沈晦把长信沿旧折痕缓缓合拢，指腹按住那角早年被雪水晕开的淡墨印，随后展开最后一卷长档抄录。</p>",
        },
        // 标注块 8：超长标注块（跨半屏 / 单页超高块滚动验证）
        {
            paragraphKey: "qs-co-long",
            commentable: true,
            blockType: "callout",
            renderedHtml: [
                '<aside class="nb-callout" data-kind="note">',
                '<div class="nb-callout-title">河工司长卷抄录 · 西水关第五十柱封存全录</div>',
                "<p>子时初刻，西水关外潮头较常年高出二尺四寸，条石缝隙渗出微凉白雾，初如炊烟，半盏茶后渐转青碧。守关甲长连击三遍梆子，东市至西市四十九根生铁灯柱依次添满新炼菜籽油，灯芯剪至三分长。</p>",
                "<p>子时二刻，西半坊米行伙计失魂走出店门，赤足立于雪泥之中，自称听见十年前已故兄长在桥头唤其小名。巡夜皂隶二人将其搀回廊下，喂姜汤半碗，盏茶后方辨认出自家招牌，却全不记得如何落闩开户。</p>",
                "<p>子时三刻，第一柱至第十六柱油面骤降半寸，火焰收作豆粒大小，灯罩内壁凝出一层细霜。老匠自署库取出前朝河工秘录核对井眼编号，核实随卷封存要点三项：</p>",
                "<ul>",
                "<li><p>外环四十九口铁柱气井仍保持半通，不可灌浆封死。</p></li>",
                "<li><p>第五十柱青砖覆压厚三层，上铺草袋土堰防冬凌胀裂。</p></li>",
                "<li><p>铜盘铭文与裂纹灯罩一并造册，待下次七年冬至前夜复勘。</p></li>",
                "</ul>",
                "<p>丑时初刻，潮势稍缓而雾色愈沉。老匠沈氏与记档吏周氏请命开启青琉璃灯以平复井压。城守府令箭旋即抵达闸口，传谕河工旧账尚未核销，严禁擅动外堤青砖，违者以私毁官渠论处。</p>",
                "<p>丑时三刻，四十九柱火色复明，街巷恢复静谧。簿册末尾仅余两枚指印，余行留白待后人补记。凡见此卷者，当先验铃壁寒温，再辨灯油余量，切勿于大雾起潮之夜独行水栅之下。</p>",
                "<p>寅时初刻，雪止风回，城门照常启钥。行商脚夫踏过新扫的青石长街，彼此拱手道早安，竟无人再提昨夜七声哑钟。唯修船棚檐下积冰之中，仍封着一缕散而不尽的沉香灰气。</p>",
                "</aside>",
            ].join(""),
        },
        // 尾声段落
        {
            paragraphKey: "qs-p-8",
            commentable: true,
            blockType: "paragraph",
            renderedHtml:
                "<p>远处鼓楼闷闷震了一下。紧接着，搁在草席中央的无声铜铃自己轻颤半寸，青铜铃壁映着一豆煤油火光，泛出极淡的温润水色。沈晦吹熄案灯，与阿檀一前一后推开棚门，踏进了白沙渡深沉的冬雾里。</p>",
        },
        // 脚注定义
        {
            paragraphKey: "qs-fn-1",
            commentable: true,
            blockType: "footnote",
            renderedHtml:
                '<div class="nb-footnote-def" data-footnote="1"><p>[1] 旧时淮阴灯署以“一纸”泛指装匣单件，不分信笺、拓片与抄卷；本章所录书信与官档仅余周氏转藏之本。</p></div>',
        },
    ];

    return entries.map((entry, blockIndex) => ({...entry, blockIndex}));
}

export function getQuoteShowcaseChapter(
    work: SampleWork,
    options?: {readonly includeOversizedBlock?: boolean},
): ReaderSampleChapter {
    const baseBlocks = buildQuoteShowcaseBlocks();
    const blocks = options?.includeOversizedBlock
        ? [
              ...baseBlocks.slice(0, 3),
              {...OVERSIZED_CALLOUT_BLOCK, blockIndex: 3},
              ...baseBlocks.slice(3).map((b, i) => ({...b, blockIndex: i + 4})),
          ]
        : baseBlocks;
    const volumeTitle = work.volumes[0]?.title ?? "第一卷 · 雾起白沙渡";
    return {
        meta: {
            id: QUOTE_SHOWCASE_CHAPTER_ID,
            title: "第三十九章 旧匣十三纸",
            volumeTitle,
            ordinal: "第三十九章",
            wordCount: 2860,
            updatedAt: "2026-12-09",
            authorNote:
                "这一章把沈砚当年的几通残笺、旧志抄本与封堤告示顺着开匣的次序一次摊开；不同来处的文字在纸面上各有声口，下一章随两人正式踏上西水关北礅。",
            prevChapterId: "ch-38",
            nextChapterId: null,
        },
        blocks,
    };
}
