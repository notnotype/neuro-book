/**
 * w00059 t05（官方小说站前端设计评审）第 2 轮样本数据：
 * - 创作中心作品列表（覆盖 public / unlisted / draft / removed 四态）
 * - 作品卷章目录（含未分卷、多卷折叠、草稿领先、已撤回等双轨章节状态）
 * - 章节在线编辑器正文（含 NeuroBook 方言 `<comment>` 批注与未闭合畸形样本）与历史修订列表
 * - `.txt` / `.md` 两步导入向导样本（含 GB18030 `U+FFFD` 编码告警、章前前言、空章、含批注与超 200 章上限态）
 */

import {FEATURED_WORK, type AiDisclosure, type ChapterKind, type SerialStatus} from "./samples";

export type StudioVisibility = "public" | "unlisted" | "draft" | "removed";
export type StudioChapterStatus = "draft_new" | "published_synced" | "published_dirty" | "unpublished";

export interface StudioWorkItem {
    readonly id: string;
    readonly title: string;
    readonly subtitle: string;
    readonly aiDisclosure: AiDisclosure;
    readonly serialStatus: SerialStatus;
    readonly visibility: StudioVisibility;
    readonly publishedChapterCount: number;
    readonly unpublishedChapterCount: number;
    readonly wordCount: number;
    readonly updatedLabel: string;
    readonly latestActivityLabel: string;
    readonly tags: readonly string[];
    readonly synopsis: string;
    readonly coverDataUrl?: string;
    readonly commentsEnabled: boolean;
    readonly shareUrl?: string;
    readonly removalReason?: string;
    readonly removedAtLabel?: string;
}

export interface StudioTocChapter {
    readonly id: string;
    readonly title: string;
    readonly kind: ChapterKind;
    readonly status: StudioChapterStatus;
    readonly latestVersionNo: number | null;
    readonly wordCount: number;
    readonly updatedLabel: string;
    readonly commentCount: number;
}

export interface StudioTocVolume {
    readonly id: string | null;
    readonly title: string;
    readonly summary?: string;
    readonly chapters: readonly StudioTocChapter[];
}

export interface StudioRevisionItem {
    readonly id: string;
    readonly versionNo: number;
    readonly isCurrent: boolean;
    readonly source: "publish" | "import" | "rollback";
    readonly rolledBackFrom?: number;
    readonly wordCount: number;
    readonly createdLabel: string;
    readonly changeNote: string;
    readonly title: string;
    readonly paragraphs: readonly string[];
    readonly authorNote?: string;
}

export type ImportItemFlag = "preface" | "empty" | "comment" | "garbled";

export interface StudioImportItem {
    readonly id: string;
    readonly title: string;
    readonly included: boolean;
    readonly wordCount: number;
    readonly sourceRange: string;
    readonly excerpt: string;
    readonly flags: readonly ImportItemFlag[];
    readonly previewParagraphs: readonly string[];
}

export const STUDIO_VISIBILITY_LABEL: Record<StudioVisibility, string> = {
    public: "公开",
    unlisted: "仅凭链接可见",
    draft: "仅自己可见",
    removed: "已下架",
};

export const STUDIO_VISIBILITY_SHORT_LABEL: Record<StudioVisibility, string> = {
    public: "公开",
    unlisted: "仅凭链接",
    draft: "仅自己可见",
    removed: "已下架",
};

const TWELVE_LETTERS_COVER_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 360" width="240" height="360">
      <rect width="240" height="360" fill="#232c29"/>
      <rect x="14" y="14" width="212" height="332" fill="none" stroke="#8da096" stroke-width="1" opacity="0.55"/>
      <rect x="20" y="20" width="200" height="320" fill="none" stroke="#8da096" stroke-width="0.6" opacity="0.35"/>
      <line x1="68" y1="138" x2="172" y2="138" stroke="#c8b38c" stroke-width="0.8" opacity="0.55"/>
      <text x="120" y="78" text-anchor="middle" fill="#f2ede3" font-family="'Noto Serif CJK SC','Songti SC',serif" font-size="22" font-weight="600" letter-spacing="2">旧轨上的</text>
      <text x="120" y="108" text-anchor="middle" fill="#f2ede3" font-family="'Noto Serif CJK SC','Songti SC',serif" font-size="22" font-weight="600" letter-spacing="2">十二封信</text>
      <rect x="82" y="176" width="76" height="48" rx="2" fill="none" stroke="#c8b38c" stroke-width="1.2" opacity="0.75"/>
      <path d="M82 178 L120 205 L158 178" fill="none" stroke="#c8b38c" stroke-width="1.1" opacity="0.75"/>
      <line x1="62" y1="242" x2="178" y2="242" stroke="#8da096" stroke-width="1" opacity="0.55"/>
      <line x1="62" y1="248" x2="178" y2="248" stroke="#8da096" stroke-width="0.8" stroke-dasharray="6 5" opacity="0.45"/>
      <text x="120" y="308" text-anchor="middle" fill="#b7c2bc" font-family="'Noto Serif CJK SC','Songti SC',serif" font-size="12" letter-spacing="3">沈砚 · 著</text>
    </svg>`,
)}`;

export const STUDIO_WORKS: readonly StudioWorkItem[] = [
    {
        id: "w-clockmaker",
        title: FEATURED_WORK.title,
        subtitle: FEATURED_WORK.subtitle ?? "",
        aiDisclosure: "human",
        serialStatus: "ongoing",
        visibility: "public",
        publishedChapterCount: 62,
        unpublishedChapterCount: 2,
        wordCount: 186400,
        updatedLabel: "2 小时前",
        latestActivityLabel: "草稿：第十五章 潮汐表停摆",
        tags: [...FEATURED_WORK.tags],
        synopsis: FEATURED_WORK.synopsis,
        coverDataUrl: FEATURED_WORK.coverDataUrl,
        commentsEnabled: true,
    },
    {
        id: "w-twelve-letters",
        title: "旧轨上的十二封信",
        subtitle: "给试读朋友的初校本",
        aiDisclosure: "ai_assisted",
        serialStatus: "ongoing",
        visibility: "unlisted",
        publishedChapterCount: 14,
        unpublishedChapterCount: 1,
        wordCount: 41200,
        updatedLabel: "昨天 21:40",
        latestActivityLabel: "最新已发：第十四章 冬夜车灯",
        tags: ["书信体", "铁道", "群像"],
        synopsis: "十二封按月寄往停运站台的挂号信，收件人栏始终空着，唯有邮戳上的日期一格一格往回退。",
        coverDataUrl: TWELVE_LETTERS_COVER_URL,
        commentsEnabled: true,
        shareUrl: "https://novels.neurobook.net/novels/w-twelve-letters?key=nbk_7f3a9c2e81b4d0f6e2a1",
    },
    {
        id: "w-glass-shore",
        title: "玻璃海岸手记",
        subtitle: "",
        aiDisclosure: "human",
        serialStatus: "hiatus",
        visibility: "draft",
        publishedChapterCount: 0,
        unpublishedChapterCount: 3,
        wordCount: 9800,
        updatedLabel: "3 天前",
        latestActivityLabel: "草稿：第三章 退潮后的盐结晶",
        tags: ["短篇集", "海港"],
        synopsis: "整理自沿海观测站冬歇期的七则短篇，计划全部校完后再行公开。",
        coverDataUrl: undefined,
        commentsEnabled: true,
    },
    {
        id: "w-archived-test",
        title: "旧港档案汇编（试读稿）",
        subtitle: "",
        aiDisclosure: "ai_generated",
        serialStatus: "dropped",
        visibility: "removed",
        publishedChapterCount: 8,
        unpublishedChapterCount: 0,
        wordCount: 23100,
        updatedLabel: "11 月 19 日",
        latestActivityLabel: "已下架",
        tags: ["档案"],
        synopsis: "早期试验性文本合集。",
        coverDataUrl: undefined,
        commentsEnabled: false,
        removalReason: "经核查包含未经授权转载的第三方出版物节选（第 4 章、第 6 章），已按站点内容规范下架；如需申诉请通过邮箱联系站点管理员。",
        removedAtLabel: "2026-11-28 16:04",
    },
];

export const STUDIO_TOC_VOLUMES: readonly StudioTocVolume[] = [
    {
        id: null,
        title: "未分卷",
        chapters: [
            {
                id: "ch-00",
                title: "序章 雾从东码头起",
                kind: "prologue",
                status: "published_synced",
                latestVersionNo: 2,
                wordCount: 2480,
                updatedLabel: "10 月 12 日",
                commentCount: 34,
            },
        ],
    },
    {
        id: "vol-1",
        title: "第一卷 停摆的钟楼",
        summary: "1924 年冬，港务署旧钟楼在潮汐最高点停摆，陆明河奉调入港检修。",
        chapters: [
            {
                id: "ch-01",
                title: "第一章 生锈的摆轮",
                kind: "chapter",
                status: "published_synced",
                latestVersionNo: 3,
                wordCount: 3120,
                updatedLabel: "10 月 15 日",
                commentCount: 51,
            },
            {
                id: "ch-02",
                title: "第二章 雾笛时刻表",
                kind: "chapter",
                status: "published_synced",
                latestVersionNo: 1,
                wordCount: 3340,
                updatedLabel: "10 月 18 日",
                commentCount: 28,
            },
            {
                id: "ch-03",
                title: "番外 港务署值夜规程",
                kind: "interlude",
                status: "unpublished",
                latestVersionNo: 1,
                wordCount: 1640,
                updatedLabel: "11 月 02 日",
                commentCount: 9,
            },
        ],
    },
    {
        id: "vol-2",
        title: "第二卷 潮汐簿与暗门",
        summary: "失踪的港务副簿重现，每一页潮高记录都指向十年前沉没的货轮。",
        chapters: [
            {
                id: "ch-13",
                title: "第十三章 铜箱里的发条",
                kind: "chapter",
                status: "published_synced",
                latestVersionNo: 2,
                wordCount: 3560,
                updatedLabel: "昨天 22:15",
                commentCount: 41,
            },
            {
                id: "ch-14",
                title: "第十四章 灯塔下的发条声",
                kind: "chapter",
                status: "published_dirty",
                latestVersionNo: 3,
                wordCount: 3420,
                updatedLabel: "2 小时前",
                commentCount: 19,
            },
            {
                id: "ch-15",
                title: "第十五章 潮汐表停摆",
                kind: "chapter",
                status: "draft_new",
                latestVersionNo: null,
                wordCount: 1890,
                updatedLabel: "刚刚",
                commentCount: 0,
            },
        ],
    },
];

export const STUDIO_EDITOR_DRAFT_TEXT = `雨是在亥时三刻落下来的。海风把港务署窗格吹得咯吱作响，陆明河把铜钥匙按在灯芯边烤了片刻，才插进那只生了青锈的暗锁。

锁舌弹开的声音极轻，却像一根细针挑断了楼下潮水拍岸的节拍。<comment>这里后续可与第十八章防潮闸钥匙的材质呼应，先保留铜锈手感。</comment>箱盖掀开一半，里面没有预想中的港务账册，只有一卷裹着油布的航海副簿，和半瓶早已干涸的鲸油保养液。

他翻开扉页。纸面泛黄发脆，墨迹却出奇地工整，每一页右上角都用极细的钢笔抄录着当夜雾笛鸣响的分钟数。翻到秋分那一页时，纸缘被人齐齐裁去了一指宽，只剩半枚残缺的港务署铜印。

“十年前沉掉的那艘船，原定靠泊的就是东三号栈桥。”林清晚站在门廊阴影里，手里提着一盏几乎燃尽的防风灯，“我父亲当年值完那一班夜岗，第二天就把怀表锁进了钟楼夹层。”<comment>待核对：林父退职年份在第三章写的是 1914，此处表述一致。</comment>

陆明河抬起眼，窗外雾笛刚好拖长了第二声呜咽。潮汐表指针停在凌晨两点零七分，分秒未动。`;

export const STUDIO_EDITOR_MALFORMED_TEXT = `雨是在亥时三刻落下来的。海风把港务署窗格吹得咯吱作响，陆明河把铜钥匙按在灯芯边烤了片刻，才插进那只生了青锈的暗锁。

锁舌弹开的声音极轻，却像一根细针挑断了楼下潮水拍岸的节拍。<comment>这里忘了闭合标签，下面整段会被吞入批注

他翻开扉页。纸面泛黄发脆，墨迹却出奇地工整，每一页右上角都用极细的钢笔抄录着当夜雾笛鸣响的分钟数。`;

export const STUDIO_EDITOR_AUTHOR_NOTE = "这一章把前十三章零散的铜箱、保养油与秋分缺页收束到一条线上。下一章会随两人下到灯塔暗门，周四晚更新。";

export const STUDIO_CHAPTER_REVISIONS: readonly StudioRevisionItem[] = [
    {
        id: "rev-3",
        versionNo: 3,
        isCurrent: true,
        source: "publish",
        wordCount: 3390,
        createdLabel: "今天 11:20",
        changeNote: "统一港务副簿称谓，修正灯芯与铜锁描写细节",
        title: "第十四章 灯塔下的发条声",
        paragraphs: [
            "雨是在亥时三刻落下来的。海风把港务署窗格吹得咯吱作响，陆明河把铜钥匙按在灯芯边烤了片刻，才插进那只生了青锈的暗锁。",
            "锁舌弹开的声音极轻，却像一根细针挑断了楼下潮水拍岸的节拍。箱盖掀开一半，里面没有预想中的港务账册，只有一卷裹着油布的航海副簿，和半瓶早已干涸的鲸油保养液。",
            "他翻开扉页。纸面泛黄发脆，墨迹却出奇地工整，每一页右上角都用极细的钢笔抄录着当夜雾笛鸣响的分钟数。翻到秋分那一页时，纸缘被人齐齐裁去了一指宽，只剩半枚残缺的港务署铜印。",
            "“十年前沉掉的那艘船，原定靠泊的就是东三号栈桥。”林清晚站在门廊阴影里，手里提着一盏几乎燃尽的防风灯。",
        ],
        authorNote: STUDIO_EDITOR_AUTHOR_NOTE,
    },
    {
        id: "rev-2",
        versionNo: 2,
        isCurrent: false,
        source: "rollback",
        rolledBackFrom: 1,
        wordCount: 3260,
        createdLabel: "昨天 23:45",
        changeNote: "回滚至初版节奏，保留结尾雾笛停顿",
        title: "第十四章 灯塔下的发条声",
        paragraphs: [
            "雨是在亥时三刻落下来的。海风把港务署窗格吹得咯吱作响，陆明河把钥匙插进那只生了青锈的暗锁。",
            "箱盖掀开一半，里面压着一封没来得及盖港务章的信笺，以及半瓶早已干涸的鲸油保养液。",
            "他借着煤气灯昏黄的光辨认了一会儿，才认出那枚铜印竟缺了一角，缺口边缘平滑，像是被锉刀刻意磨去。",
            "门外雾笛长鸣。这一次，雾里的回声不再来自海面，而是从灯塔脚下的礁石暗门深处闷闷地撞了出来。",
        ],
    },
    {
        id: "rev-1",
        versionNo: 1,
        isCurrent: false,
        source: "import",
        wordCount: 3180,
        createdLabel: "昨天 21:10",
        changeNote: "由本地稿件导入",
        title: "第十四章 灯塔下的发条声",
        paragraphs: [
            "雨是在亥时三刻落下来的。海风把港务署窗格吹得咯吱作响，陆明河把钥匙插进暗锁。",
            "箱盖掀开一半，里面压着一封没来得及盖港务章的信笺。",
            "门外雾笛长鸣，潮水正慢慢漫过东三号栈桥最底下一级石阶。",
        ],
    },
];

export const STUDIO_IMPORT_ITEMS: readonly StudioImportItem[] = [
    {
        id: "imp-0",
        title: "前言 / 卷首说明",
        included: true,
        wordCount: 340,
        sourceRange: "白雾港全本.txt · 第 1–14 行",
        excerpt: "本书初稿成于 2025 年冬，部分港务旧术语参考民国初年海关灯塔志，人物与地点均为虚构。",
        flags: ["preface"],
        previewParagraphs: [
            "本书初稿成于 2025 年冬，部分港务旧术语参考民国初年海关灯塔志，人物与地点均为虚构。",
            "若发现错字或时间线疏漏，欢迎直接在对应段落旁留言批注，校订时会逐条核对。",
        ],
    },
    {
        id: "imp-1",
        title: "第十六章 防潮闸下的旧铁梯",
        included: true,
        wordCount: 3280,
        sourceRange: "白雾港全本.txt · 第 15–138 行",
        excerpt: "铁梯铆钉上结着一层白霜般的盐壳，防风灯照下去只能看见七级台阶，再往下便是漆黑潮气。",
        flags: ["comment"],
        previewParagraphs: [
            "铁梯铆钉上结着一层白霜般的盐壳，防风灯照下去只能看见七级台阶，再往下便是漆黑潮气。",
            "陆明河先试了试第一根横杆的承重，锈屑簌簌落在水面，激起几声空洞的回响。",
            "<comment>待校：此处“七级台阶”后面写到“第十九级听见水泵声”，两处数字不冲突，保留。</comment>",
            "林清晚把帆布包带斜挎紧了些，顺着他的肩头把灯光压低：“别碰左边那条铅管，早年通的是煤气。”",
        ],
    },
    {
        id: "imp-2",
        title: "第十七章 沉船清册与码头",
        included: true,
        wordCount: 3540,
        sourceRange: "白雾港全本.txt · 第 139–276 行",
        excerpt: "水密门后并不是储油间，而是一排用铁箍锁死的档案柜，最上层贴着已经卷边的「东三号栈桥」纸签。",
        flags: ["garbled"],
        previewParagraphs: [
            "水密门后并不是储油间，而是一排用铁箍锁死的档案柜，最上层贴着已经卷边的「东三号栈桥」纸签。",
            "陆明河抽出 1914 年秋的航次薄，夹页里掉出一张折成方块的电报底稿，抬头印着「白雾港气象\uFFFD\uFFFD报处」。",
            "底稿背面用红铅笔圈出三个时刻：零点四十分、一点二十五分、两点零七分——恰好与钟楼停摆的时刻完全吻合，旁注着\uFFFD字样。",
            "林清晚指尖停在最后一行签字上，声音轻得几乎听不见：“这笔迹不是我父亲的，是当时署里的副官。”",
        ],
    },
    {
        id: "imp-3",
        title: "（误拆）钟楼夹层草图备注",
        included: true,
        wordCount: 185,
        sourceRange: "白雾港全本.txt · 第 277–284 行",
        excerpt: "注：以上三处时刻对照后文第十九章钟楼齿轮缺口，非独立章节，可并入上一章末尾。",
        flags: [],
        previewParagraphs: [
            "注：以上三处时刻对照后文第十九章钟楼齿轮缺口，非独立章节，可并入上一章末尾。",
        ],
    },
    {
        id: "imp-4",
        title: "第十八章 空白占位",
        included: false,
        wordCount: 0,
        sourceRange: "白雾港全本.txt · 第 285–287 行",
        excerpt: "（本章正文为空）",
        flags: ["empty"],
        previewParagraphs: [],
    },
    {
        id: "imp-5",
        title: "第十八章 黎明前的雾笛",
        included: true,
        wordCount: 3610,
        sourceRange: "白雾港全本.txt · 第 288–431 行",
        excerpt: "两人重新推开暗门时，海面上的浓雾正被天光剪开一道灰白的口子，远处传来第一班渡轮的汽笛。",
        flags: [],
        previewParagraphs: [
            "两人重新推开暗门时，海面上的浓雾正被天光剪开一道灰白的口子，远处传来第一班渡轮的汽笛。",
            "陆明河把那份电报底稿小心折回油布包里，回头望了一眼仍停在两点零七分的钟面。",
        ],
    },
];
