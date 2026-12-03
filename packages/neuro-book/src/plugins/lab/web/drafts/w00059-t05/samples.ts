/**
 * w00059 t05（官方小说站前端设计评审）第 1 轮样本数据。
 * 覆盖书库列表、作品详情（含分卷与作品总评）、沉浸阅读正文（含楷体强调/注音/callout）、
 * 段落评论（含两层楼内回复、作者置顶、三态软删除脱敏占位）、历史修改段落评论（detached）与改稿过期提示。
 */

export type AiDisclosure = "human" | "ai_assisted" | "ai_generated";
export type SerialStatus = "ongoing" | "completed" | "hiatus" | "dropped";
export type WorkVisibility = "public" | "unlisted" | "draft";
export type ChapterKind = "chapter" | "prologue" | "epilogue" | "interlude" | "notice";

export interface SampleWork {
    readonly id: string;
    readonly title: string;
    readonly subtitle?: string;
    readonly authorName: string;
    readonly authorHandle: string;
    readonly aiDisclosure: AiDisclosure;
    readonly serialStatus: SerialStatus;
    readonly visibility: WorkVisibility;
    readonly wordCount: number;
    readonly publishedChapterCount: number;
    readonly latestChapterTitle: string;
    readonly updatedLabel: string;
    readonly tags: readonly string[];
    readonly synopsis: string;
    readonly coverDataUrl?: string;
    readonly commentsEnabled: boolean;
}

export interface SampleChapterItem {
    readonly id: string;
    readonly title: string;
    readonly kind: ChapterKind;
    readonly wordCount: number;
    readonly publishedLabel: string;
    readonly commentCount: number;
}

export interface SampleVolume {
    readonly id: string | null;
    readonly title: string;
    readonly summary?: string;
    readonly chapters: readonly SampleChapterItem[];
}

export interface SampleCommentReply {
    readonly id: string;
    readonly authorName: string;
    readonly isWorkAuthor?: boolean;
    readonly replyToName?: string;
    readonly body: string;
    readonly createdLabel: string;
}

export interface SampleCommentThread {
    readonly id: string;
    readonly authorName?: string;
    readonly isWorkAuthor?: boolean;
    readonly pinned?: boolean;
    readonly placeholderReason?: "deleted" | "hidden" | "removed";
    readonly body?: string;
    readonly createdLabel: string;
    readonly replies: readonly SampleCommentReply[];
    /** 仅 detached 历史段评携带。 */
    readonly anchorQuote?: string;
    readonly originVersionNo?: number;
}

export interface SampleParagraph {
    readonly key: string;
    readonly kind: "p" | "callout" | "blockquote" | "hr";
    readonly html: string;
    readonly plainQuote: string;
    readonly calloutTitle?: string;
    readonly commentCount: number;
    readonly threads: readonly SampleCommentThread[];
}

function makeBookCoverSvg(palette: {bg: string; border: string; accent: string; ink: string; sub: string}, titleLines: readonly string[], author: string, emblem: "compass" | "tower" | "orbit"): string {
    const emblemSvg =
        emblem === "compass"
            ? `<circle cx="120" cy="198" r="34" fill="none" stroke="${palette.accent}" stroke-width="1.2" opacity="0.65"/>
               <circle cx="120" cy="198" r="24" fill="none" stroke="${palette.accent}" stroke-width="0.8" stroke-dasharray="2 3" opacity="0.55"/>
               <path d="M120 154 L125 193 L160 198 L125 203 L120 242 L115 203 L80 198 L115 193 Z" fill="none" stroke="${palette.accent}" stroke-width="1.1"/>
               <circle cx="120" cy="198" r="3" fill="${palette.accent}"/>`
            : emblem === "orbit"
              ? `<ellipse cx="120" cy="202" rx="48" ry="18" transform="rotate(-22 120 202)" fill="none" stroke="${palette.accent}" stroke-width="1.1" opacity="0.7"/>
                 <ellipse cx="120" cy="202" rx="48" ry="18" transform="rotate(28 120 202)" fill="none" stroke="${palette.accent}" stroke-width="0.9" opacity="0.5"/>
                 <circle cx="120" cy="202" r="8" fill="none" stroke="${palette.accent}" stroke-width="1.3"/>
                 <circle cx="154" cy="186" r="3" fill="${palette.accent}"/>`
              : `<path d="M98 232 H142 M108 232 V186 L120 166 L132 186 V232 M115 204 H125" fill="none" stroke="${palette.accent}" stroke-width="1.2" opacity="0.7"/>
                 <circle cx="120" cy="156" r="4" fill="none" stroke="${palette.accent}" stroke-width="1.1"/>`;

    const titleText = titleLines
        .map(
            (line, idx) =>
                `<text x="120" y="${78 + idx * 30}" text-anchor="middle" fill="${palette.ink}" font-family="'Noto Serif CJK SC','Songti SC',serif" font-size="22" font-weight="600" letter-spacing="2">${line}</text>`,
        )
        .join("");

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 360" width="240" height="360">
      <rect width="240" height="360" fill="${palette.bg}"/>
      <rect x="14" y="14" width="212" height="332" fill="none" stroke="${palette.border}" stroke-width="1" opacity="0.55"/>
      <rect x="20" y="20" width="200" height="320" fill="none" stroke="${palette.border}" stroke-width="0.6" opacity="0.35"/>
      <line x1="68" y1="138" x2="172" y2="138" stroke="${palette.accent}" stroke-width="0.8" opacity="0.5"/>
      ${titleText}
      ${emblemSvg}
      <text x="120" y="308" text-anchor="middle" fill="${palette.sub}" font-family="'Noto Serif CJK SC','Songti SC',serif" font-size="12" letter-spacing="3">${author} · 著</text>
    </svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const AI_DISCLOSURE_LABEL: Record<AiDisclosure, string> = {
    human: "纯人类创作",
    ai_assisted: "AI 辅助",
    ai_generated: "AI 生成",
};

export const SERIAL_STATUS_LABEL: Record<SerialStatus, string> = {
    ongoing: "连载中",
    completed: "已完结",
    hiatus: "暂停",
    dropped: "断更",
};

export const CHAPTER_KIND_LABEL: Record<ChapterKind, string> = {
    chapter: "正文",
    prologue: "序章",
    epilogue: "尾声",
    interlude: "番外",
    notice: "公告",
};

export const SAMPLE_WORKS: readonly SampleWork[] = [
    {
        id: "w-whitefog",
        title: "白雾港的钟表师",
        subtitle: "南潮历四十七年的海上失时录",
        authorName: "沈砚",
        authorHandle: "shenyan",
        aiDisclosure: "human",
        serialStatus: "ongoing",
        visibility: "public",
        wordCount: 186420,
        publishedChapterCount: 62,
        latestChapterTitle: "第十四章 灯塔下的发条声",
        updatedLabel: "2 小时前",
        tags: ["蒸汽奇幻", "悬疑", "群像"],
        synopsis:
            "每逢秋雾封港，白雾港钟楼里的潮汐钟便会倒退七分钟。年轻的校时学徒陆明河在修补一只沉船遗留的铜壳怀表时，发现港务局档案里少掉了一整夜的进港记录——而那夜停靠在三号码头的货轮，此刻正静静浮在雾外。",
        coverDataUrl: makeBookCoverSvg(
            {bg: "#1f2b36", border: "#d8c49a", accent: "#d8b46c", ink: "#f7f1e3", sub: "#c8bca4"},
            ["白雾港的", "钟表师"],
            "沈砚",
            "compass",
        ),
        commentsEnabled: true,
    },
    {
        id: "w-oldrail",
        title: "旧轨上的十二封信",
        subtitle: "沿废弃窄轨寄往冬天的往返记录",
        authorName: "林潮声",
        authorHandle: "linchaosheng",
        aiDisclosure: "ai_assisted",
        serialStatus: "completed",
        visibility: "public",
        wordCount: 112800,
        publishedChapterCount: 38,
        latestChapterTitle: "尾声 终点站没有雪",
        updatedLabel: "昨天",
        tags: ["近未来", "书信体", "现实"],
        synopsis:
            "一条停运十五年的山区窄轨重新收到调度电报。负责清点站房遗物的档案员与住在终点的退休巡道工，通过每月初七的邮车交换了十二封信，拼出当年整条线路一夜停摆的真正缘由。",
        commentsEnabled: true,
    },
    {
        id: "w-fogstation",
        title: "雾岭观测站第十七次冬季值守纪要与地磁异常备忘",
        authorName: "季北",
        authorHandle: "jibei",
        aiDisclosure: "ai_generated",
        serialStatus: "completed",
        visibility: "public",
        wordCount: 43250,
        publishedChapterCount: 14,
        latestChapterTitle: "第十四节 封存仪表的最后一行读数",
        updatedLabel: "3 天前",
        tags: ["硬科幻", "中篇"],
        synopsis:
            "高纬无人值守台站的越冬日志。除两台磁通门磁力计外，站内仅留一名值守工程师与一套离线记录终端。随着极夜第四十天出现周期性基线漂移，日志开始记录下尚未发生的巡检时间。",
        coverDataUrl: makeBookCoverSvg(
            {bg: "#2b2a26", border: "#b8b0a0", accent: "#9fb8c2", ink: "#f3efe6", sub: "#b8b0a0"},
            ["雾岭观测站", "冬季纪要"],
            "季北",
            "orbit",
        ),
        commentsEnabled: true,
    },
    {
        id: "w-changan",
        title: "长安夜雨记",
        authorName: "青禾",
        authorHandle: "qinghe",
        aiDisclosure: "human",
        serialStatus: "hiatus",
        visibility: "public",
        wordCount: 68190,
        publishedChapterCount: 24,
        latestChapterTitle: "第二十四回 朱雀大街无归人",
        updatedLabel: "2 周前",
        tags: ["历史", "志怪"],
        synopsis:
            "贞观末年秋雨连绵，平康坊外旧书肆收进一卷残缺的《长安水渠图》。每落一夜雨，图上朱笔标出的暗渠便多出一处新名。",
        commentsEnabled: true,
    },
    {
        id: "w-glasshouse",
        title: "温室里的植物学家",
        subtitle: "北方孤岛的四季标本册",
        authorName: "闻素",
        authorHandle: "wensu",
        aiDisclosure: "ai_assisted",
        serialStatus: "ongoing",
        visibility: "public",
        wordCount: 94500,
        publishedChapterCount: 31,
        latestChapterTitle: "第三十一章 霜降前的玻璃裂纹",
        updatedLabel: "4 天前",
        tags: ["日常", "轻幻想", "治愈"],
        synopsis:
            "在一座终年无夏的火山岛上，旧总督府的玻璃温室被改建成私人植物园。年轻的标本师照料着四十七种只肯在灯下开花的南洋蕨类，也替岛民寄存那些说不出口的旧物。",
        coverDataUrl: makeBookCoverSvg(
            {bg: "#26332c", border: "#c7d1be", accent: "#9ec29d", ink: "#f5f4ec", sub: "#b8c4b0"},
            ["温室里的", "植物学家"],
            "闻素",
            "tower",
        ),
        commentsEnabled: true,
    },
    {
        id: "w-minimal",
        title: "短风",
        authorName: "白榆",
        authorHandle: "baiyu",
        aiDisclosure: "human",
        serialStatus: "completed",
        visibility: "public",
        wordCount: 12400,
        publishedChapterCount: 5,
        latestChapterTitle: "第五章 港口风停",
        updatedLabel: "1 个月前",
        tags: [],
        synopsis: "五段关于海风、渡轮与短暂停靠的小故事。",
        commentsEnabled: true,
    },
];

export const FEATURED_WORK = SAMPLE_WORKS[0]!;

export const FEATURED_VOLUMES: readonly SampleVolume[] = [
    {
        id: null,
        title: "卷前章节",
        chapters: [
            {id: "ch-00", title: "序章 倒退七分钟的钟声", kind: "prologue", wordCount: 2410, publishedLabel: "10-12", commentCount: 19},
            {id: "ch-notice", title: "连载说明与南潮历时间线", kind: "notice", wordCount: 860, publishedLabel: "10-12", commentCount: 6},
        ],
    },
    {
        id: "vol-1",
        title: "第一卷 秋雾封港",
        summary: "共 12 章 · 3.6 万字",
        chapters: [
            {id: "ch-01", title: "第一章 三号码头的空锚位", kind: "chapter", wordCount: 3120, publishedLabel: "10-14", commentCount: 24},
            {id: "ch-02", title: "第二章 铜壳怀表与盐渍账簿", kind: "chapter", wordCount: 2980, publishedLabel: "10-16", commentCount: 15},
            {id: "ch-03", title: "第三章 钟楼阁楼里的第三只摆轮", kind: "chapter", wordCount: 3450, publishedLabel: "10-19", commentCount: 31},
            {id: "ch-04", title: "番外 港务长未寄出的密函", kind: "interlude", wordCount: 1840, publishedLabel: "10-21", commentCount: 9},
            {id: "ch-05", title: "第四章 潮汐表上的缺页", kind: "chapter", wordCount: 3290, publishedLabel: "10-24", commentCount: 18},
        ],
    },
    {
        id: "vol-2",
        title: "第二卷 失时货轮",
        summary: "共 14 章 · 4.5 万字",
        chapters: [
            {id: "ch-11", title: "第十一章 雾钟响过三声之后", kind: "chapter", wordCount: 3610, publishedLabel: "11-26", commentCount: 22},
            {id: "ch-12", title: "第十二章 引航员的铜哨", kind: "chapter", wordCount: 3190, publishedLabel: "11-28", commentCount: 14},
            {id: "ch-13", title: "第十三章 沉船舱单里的熟人", kind: "chapter", wordCount: 3820, publishedLabel: "12-01", commentCount: 29},
            {id: "ch-14", title: "第十四章 灯塔下的发条声", kind: "chapter", wordCount: 3540, publishedLabel: "2 小时前", commentCount: 22},
        ],
    },
];

export const SAMPLE_WORK_COMMENTS: readonly SampleCommentThread[] = [
    {
        id: "wc-1",
        authorName: "沈砚",
        isWorkAuthor: true,
        pinned: true,
        body: "本书采用虚构的南潮历纪年，前两卷节奏偏慢，伏笔都会在第二卷末与第三卷收拢。欢迎在段落里直接捉虫或讨论时间线。",
        createdLabel: "10-12",
        replies: [
            {
                id: "wc-1-r1",
                authorName: "南风知意",
                body: "把序章和第十二章对照着重读了一遍，铜壳怀表的编号居然前后严丝合缝！",
                createdLabel: "11-29",
            },
            {
                id: "wc-1-r2",
                authorName: "沈砚",
                isWorkAuthor: true,
                replyToName: "南风知意",
                body: "眼太尖了，那个编号后面还有一次关键出场。",
                createdLabel: "11-29",
            },
        ],
    },
    {
        id: "wc-2",
        authorName: "旧港来客",
        body: "很喜欢这种不急着堆设定、靠潮汐表和机械修理细节把世界立起来的写法。读到灯塔那一段真有海雾漫进窗台的冷意。",
        createdLabel: "昨天 21:40",
        replies: [
            {
                id: "wc-2-r1",
                authorName: "云间鹤",
                body: "同感，尤其是钟表师用手温试发条那段，画面感太扎实了。",
                createdLabel: "今天 08:15",
            },
        ],
    },
    {
        id: "wc-3",
        placeholderReason: "deleted",
        createdLabel: "3 天前",
        replies: [
            {
                id: "wc-3-r1",
                authorName: "林间月",
                body: "按第四章的潮汐时刻推算，货轮进港和钟楼倒退其实是同一件事的两面。",
                createdLabel: "3 天前",
            },
        ],
    },
    {
        id: "wc-4",
        authorName: "长夜校书",
        body: "已经追到最新一章，求作者稳住更新节奏，第三卷开篇打算从港务局视角切入吗？",
        createdLabel: "11-30",
        replies: [],
    },
];

export const SAMPLE_CHAPTER = {
    id: "ch-14",
    workId: "w-whitefog",
    workTitle: "白雾港的钟表师",
    volumeTitle: "第二卷 失时货轮",
    title: "第十四章 灯塔下的发条声",
    versionNo: 3,
    wordCount: 3540,
    publishedLabel: "2026-12-03 14:20",
    prevChapter: {id: "ch-13", title: "第十三章 沉船舱单里的熟人"},
    nextChapter: null as {id: string; title: string} | null,
    authorNote:
        "这一章把第一卷埋下的潮汐钟误差正式推到台前。如果前面有记不清怀表编号的地方，可以回看第二章末尾；刚才顺手修了第四段一处错别字，原有段评应该都稳稳跟着。",
};

export const SAMPLE_PARAGRAPHS: readonly SampleParagraph[] = [
    {
        key: "p01",
        kind: "p",
        html: "子时刚过，防波堤尽头的煤气灯就被海雾压成了一团湿润的淡黄。陆明河提着黄铜工具箱沿着石阶往下走，每踩一级，鞋底碾过薄霜的脆响都被潮水吞得干干净净。",
        plainQuote: "子时刚过，防波堤尽头的煤气灯就被海雾压成了一团湿润的淡黄。",
        commentCount: 0,
        threads: [],
    },
    {
        key: "p02",
        kind: "p",
        html: "灯塔底层的铁门虚掩着，门缝里漏出的不是守塔人常点的鲸油灯味，而是一股极细的、带着松节油与陈年铜锈的气息。他停住脚步，侧耳听见石壁深处传来极有节律的声响——<em>咔哒、停顿、咔哒</em>，像一只比钟楼还要沉重得多的巨型摆轮正在暗处苏醒。",
        plainQuote: "他停住脚步，侧耳听见石壁深处传来极有节律的声响——咔哒、停顿、咔哒，像一只比钟楼还要沉重得多的巨型摆轮正在暗处苏醒。",
        commentCount: 3,
        threads: [
            {
                id: "pc-02-1",
                authorName: "沈砚",
                isWorkAuthor: true,
                pinned: true,
                body: "这里的松节油气味对应第一章钟表铺暗门里的同款保养油，后面会揭晓是谁在维护这座地下摆轮。",
                createdLabel: "2 小时前",
                replies: [
                    {
                        id: "pc-02-1-r1",
                        authorName: "旧港来客",
                        body: "难怪！第一章我就疑惑为什么师傅死前要把那半瓶保养油锁进铁盒。",
                        createdLabel: "1 小时前",
                    },
                    {
                        id: "pc-02-1-r2",
                        authorName: "云间鹤",
                        replyToName: "旧港来客",
                        body: "这么一说，老守塔人岂不是和师傅师出同门？",
                        createdLabel: "42 分钟前",
                    },
                ],
            },
        ],
    },
    {
        key: "p03",
        kind: "p",
        html: "他推开门，掌心的铜壳怀表忽然微微发烫。按照<ruby>南潮历<rt>nán cháo lì</rt></ruby>港务署的旧规，凡是入港时辰被浓雾遮蔽的船只，须由灯塔记下副钟刻度，待天明后再与山顶主钟核销。",
        plainQuote: "他推开门，掌心的铜壳怀表忽然微微发烫。按照南潮历港务署的旧规，凡是入港时辰被浓雾遮蔽的船只，须由灯塔记下副钟刻度。",
        commentCount: 0,
        threads: [],
    },
    {
        key: "p04",
        kind: "p",
        html: "可此刻摆在值班木桌上的那本航海副簿，却翻停在四十七年前的秋分那一页。墨迹早已发褐，唯独页边用红铅笔重重圈出的一行小字仍清晰如昨——那上面写着三号码头的泊位号，以及陆明河自己祖父的署名。",
        plainQuote: "可此刻摆在值班木桌上的那本航海副簿，却翻停在四十七年前的秋分那一页。那上面写着三号码头的泊位号，以及陆明河自己祖父的署名。",
        commentCount: 12,
        threads: [
            {
                id: "pc-04-1",
                authorName: "南风知意",
                body: "祖父当年不是只是普通的港务修表匠吗？怎么会有权在航海副簿上签字核销泊位！这一转折鸡皮疙瘩起来了。",
                createdLabel: "1 小时前",
                replies: [
                    {
                        id: "pc-04-1-r1",
                        authorName: "长夜校书",
                        body: "回头看序章！序章里说四十七年前秋分那夜整座港口的潮汐钟停过一次，当时值班的校时官名字被墨水涂掉了。",
                        createdLabel: "51 分钟前",
                    },
                    {
                        id: "pc-04-1-r2",
                        authorName: "南风知意",
                        replyToName: "长夜校书",
                        body: "天啊，原来被涂掉的就是陆家祖父……作者这线埋了十四章！",
                        createdLabel: "46 分钟前",
                    },
                ],
            },
            {
                id: "pc-04-2",
                placeholderReason: "deleted",
                createdLabel: "58 分钟前",
                replies: [
                    {
                        id: "pc-04-2-r1",
                        authorName: "林间月",
                        body: "红铅笔通常是港务总监复核时才用的颜色，说明这页副簿当年根本没归入总档，而是被偷偷藏在灯塔里。",
                        createdLabel: "40 分钟前",
                    },
                    {
                        id: "pc-04-2-r2",
                        authorName: "沈砚",
                        isWorkAuthor: true,
                        replyToName: "林间月",
                        body: "细节抓得很准，红铅笔的来历下一章就会直接交代。",
                        createdLabel: "35 分钟前",
                    },
                ],
            },
            {
                id: "pc-04-3",
                authorName: "青石巷",
                body: "读到这里我立刻把怀表和副簿的时间线画在草稿纸上了，差的那七分钟正好是雾钟传到山顶的回声延迟吗？",
                createdLabel: "22 分钟前",
                replies: [
                    {
                        id: "pc-04-3-r1",
                        authorName: "北窗风",
                        body: "声速算下来没那么久，七分钟更像是刻意拨慢用来卡潮位窗口的。",
                        createdLabel: "18 分钟前",
                    },
                    {
                        id: "pc-04-3-r2",
                        authorName: "星河渡",
                        body: "盲猜是把一艘不该存在的船塞进两次潮汐换班的缝隙里。",
                        createdLabel: "11 分钟前",
                    },
                    {
                        id: "pc-04-3-r3",
                        authorName: "青石巷",
                        replyToName: "星河渡",
                        body: "这个脑洞太帅了，如果是藏船，那三号码头的空锚位就完全说通了！",
                        createdLabel: "8 分钟前",
                    },
                ],
            },
            {
                id: "pc-04-4",
                authorName: "江上秋",
                body: "短短两句话信息量拉满，今晚睡不着了，坐等第十五章。",
                createdLabel: "5 分钟前",
                replies: [],
            },
        ],
    },
    {
        key: "p05",
        kind: "callout",
        calloutTitle: "航海副簿摘录 · 南潮历四十七年秋分",
        html: "「亥时四刻，雾浓不见外礁。三号位空泊，副钟自退七分。来船无旗，吃水深，卸铜箱三具，签收人：陆。」",
        plainQuote: "「亥时四刻，雾浓不见外礁。三号位空泊，副钟自退七分。来船无旗，吃水深，卸铜箱三具，签收人：陆。」",
        commentCount: 1,
        threads: [
            {
                id: "pc-05-1",
                authorName: "云间鹤",
                body: "卸了三只铜箱！前文钟楼里装备用擒纵轮的不就是一只无铭铜箱吗，还有两只在谁手里？",
                createdLabel: "30 分钟前",
                replies: [],
            },
        ],
    },
    {
        key: "p06",
        kind: "p",
        html: "陆明河缓缓合上簿子，把随身带着的怀表贴在桌面微凉的松木板上。表盖弹开的那一瞬，秒针竟逆着表盘倒跳了一格，恰好与石壁深处那声沉闷的发条绞合落在了同一拍。",
        plainQuote: "陆明河缓缓合上簿子，把随身带着的怀表贴在桌面微凉的松木板上。表盖弹开的那一瞬，秒针竟逆着表盘倒跳了一格。",
        commentCount: 0,
        threads: [],
    },
    {
        key: "p07",
        kind: "p",
        html: "<em>原来这只表从来不是坏了，</em>他盯着那根颤动不已的蓝钢细针，轻轻吐出一口白气，<em>它只是在等灯塔下面的主发条重新上满。</em>",
        plainQuote: "原来这只表从来不是坏了，他盯着那根颤动不已的蓝钢细针，轻轻吐出一口白气，它只是在等灯塔下面的主发条重新上满。",
        commentCount: 2,
        threads: [
            {
                id: "pc-07-1",
                authorName: "林间月",
                body: "用楷体收住这句内心独白太舒服了，有一种悬念突然扣上齿轮的脆响。",
                createdLabel: "19 分钟前",
                replies: [
                    {
                        id: "pc-07-1-r1",
                        authorName: "旧港来客",
                        body: "点题了！整卷最漂亮的一句。",
                        createdLabel: "12 分钟前",
                    },
                ],
            },
        ],
    },
    {
        key: "p08",
        kind: "p",
        html: "门外雾笛长鸣。这一次，雾里的回声不再来自海面，而是从灯塔脚下的礁石暗门深处闷闷地撞了出来。",
        plainQuote: "门外雾笛长鸣。这一次，雾里的回声不再来自海面，而是从灯塔脚下的礁石暗门深处闷闷地撞了出来。",
        commentCount: 0,
        threads: [],
    },
];

export const SAMPLE_CHAPTER_COMMENTS: readonly SampleCommentThread[] = [
    {
        id: "cc-1",
        authorName: "南风知意",
        pinned: true,
        body: "这一章把前十三章零散的铜箱、保养油、秋分缺页全部串成了一条线，节奏控得太稳了！",
        createdLabel: "1 小时前",
        replies: [
            {
                id: "cc-1-r1",
                authorName: "沈砚",
                isWorkAuthor: true,
                body: "谢谢细读！第二卷剩下的几章会彻底把暗门里的真相翻出来。",
                createdLabel: "50 分钟前",
            },
        ],
    },
    {
        id: "cc-2",
        authorName: "北窗风",
        body: "灯塔地下的暗门结构让我想起旧港防潮闸，下一章陆明河是独自下去还是叫上林小姐一起？",
        createdLabel: "36 分钟前",
        replies: [],
    },
    {
        id: "cc-3",
        placeholderReason: "hidden",
        createdLabel: "25 分钟前",
        replies: [
            {
                id: "cc-3-r1",
                authorName: "青石巷",
                body: "剧透提醒确实该收起来，刚追到这一章的读者看到会少很多乐趣。",
                createdLabel: "20 分钟前",
            },
        ],
    },
];

export const SAMPLE_DETACHED_COMMENTS: readonly SampleCommentThread[] = [
    {
        id: "dc-1",
        authorName: "旧港来客",
        originVersionNo: 1,
        anchorQuote: "灯塔值班桌上还剩半盏已经凝固的鲸油灯，旁边压着一封没来得及盖港务章的信笺。",
        body: "第一版这里写的是信笺，改成航海副簿确实更符合港务署的制度感，留个爪纪念初版！",
        createdLabel: "昨天 23:10",
        replies: [
            {
                id: "dc-1-r1",
                authorName: "沈砚",
                isWorkAuthor: true,
                body: "对，昨晚改稿把信笺整段并成了航海副簿摘录，感谢见证 v1！",
                createdLabel: "今天 09:05",
            },
        ],
    },
    {
        id: "dc-2",
        authorName: "长夜校书",
        originVersionNo: 2,
        anchorQuote: "他借着煤气灯昏黄的光辨认了一会儿，才认出那枚铜印竟缺了一角。",
        body: "缺角铜印这段删掉了吗？希望后面还能在其他章节见到这个意象。",
        createdLabel: "今天 10:12",
        replies: [],
    },
];

export function formatWordCount(count: number): string {
    if (count >= 10000) return `${(count / 10000).toFixed(1)} 万字`;
    return `${count.toLocaleString("zh-CN")} 字`;
}
