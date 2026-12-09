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
