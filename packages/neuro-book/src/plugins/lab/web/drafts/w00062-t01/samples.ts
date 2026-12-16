/**
 * w00062-t01 小说站站点外壳原型的类型定义与轻量占位样本。
 * 只用于撑起外壳布局、路由切换、骨架对齐与主路径交互，正文内容将在后续任务逐页细化。
 */
import type {LabTreeNodeData as GenericTreeNode} from "../../components/LabNavTree.vue";

export type ShellMobileNav = "tabs" | "drawer";
export type ShellTransitionMode = "crossfade" | "fade-through" | "fade" | "slide" | "slide-short" | "slide-full";
export type ShellTransitionDirection = "forward" | "back";
export type ShellTransitionPhase = "navigate" | "resolve";
export type ShellAppearance = "light" | "dark" | "system";
export type ShellRole = "guest" | "user" | "admin";
export type ShellLatencyMs = 0 | 400 | 1500;
export type ShellProfileVariant = "a" | "b";
export type SampleReaderTheme = "follow" | "paper" | "warm" | "night";
export type SamplePageMode = "scroll" | "paged";
export type SampleWidthPreset = "compact" | "standard" | "wide";

export interface SampleReadingPrefs {
    readonly fontSize: number;
    readonly lineHeight: number;
    readonly widthPreset: SampleWidthPreset;
    readonly theme: SampleReaderTheme;
    readonly pageMode: SamplePageMode;
}

export interface SampleAuthorProfile {
    readonly enabled: boolean;
    readonly isPublic: boolean;
    readonly penName: string;
    readonly bio: string;
    readonly handle: string;
    readonly publishedWorks: number;
}

export interface SampleMeStatsBase {
    readonly chaptersRead: number;
}

export type ShellRouteKind =
    | "home"
    | "categories"
    | "search"
    | "work-detail"
    | "author"
    | "me"
    | "studio"
    | "workbench"
    | "admin"
    | "reader"
    | "not-found";

export interface ShellUser {
    readonly id: string;
    readonly displayName: string;
    readonly username: string;
    readonly email?: string;
    readonly avatarUrl?: string;
    readonly bio: string;
    readonly website: string;
    readonly role: "user" | "admin";
    readonly initial: string;
    readonly joinedAt: string;
}

export interface ShellNavItem {
    readonly id: string;
    readonly label: string;
    readonly iconClass?: string;
    readonly count?: number;
}

export interface ShellFooterLink {
    readonly id: string;
    readonly label: string;
    readonly href?: string;
    readonly external?: boolean;
}

export interface ShellSectionItem {
    readonly id: string;
    readonly label: string;
    readonly iconClass?: string;
    readonly dot?: boolean;
    readonly count?: number;
}

export interface ShellSectionGroup {
    readonly id: string;
    readonly title?: string;
    readonly items: readonly ShellSectionItem[];
}

export type AccountShellLayout = "sidebar" | "header";
export type AccountProfilePreset = "default" | "r5-user" | "r5-new" | "r5-admin";

export type AccountShellSectionId =
    | "profile"
    | "security"
    | "sessions"
    | "invites"
    | "apps"
    | "admin-dashboard"
    | "admin-surveys"
    | "admin-users"
    | "admin-codes"
    | "admin-clients"
    | "admin-audit";

export interface SampleAccountSession {
    readonly id: string;
    readonly device: string;
    readonly current: boolean;
    readonly lastUsedLabel: string;
}

export interface SampleSimpleRow {
    readonly id: string;
    readonly main: string;
    readonly badge?: string;
    readonly badgeTone?: "accent" | "success" | "warning" | "danger" | "neutral";
    readonly meta: string;
    readonly actionLabel?: string;
    readonly mono?: boolean;
}

export interface SampleDashboardFigure {
    readonly id: string;
    readonly label: string;
    readonly value: string;
    readonly note: string;
}

export interface SampleCategory {
    readonly id: string;
    readonly label: string;
}

export interface SampleChapter {
    readonly id: string;
    readonly number: number;
    readonly title: string;
    readonly words: number;
    readonly updatedAt: string;
    readonly volume: string;
    readonly status: "published" | "draft";
}

export interface SampleWork {
    readonly id: string;
    readonly title: string;
    readonly authorHandle: string;
    readonly authorName: string;
    readonly categoryId: string;
    readonly categoryLabel: string;
    readonly serialStatus: "ongoing" | "completed" | "hiatus";
    readonly serialLabel: string;
    readonly hasUpdate?: boolean;
    readonly aiLabel: string;
    readonly words: number;
    readonly chapterCount: number;
    readonly updatedAt: string;
    readonly summary: string;
    readonly visibility: "public" | "unlisted" | "draft";
    readonly visibilityLabel: string;
    readonly chapters: readonly SampleChapter[];
}

export interface SampleAuthor {
    readonly handle: string;
    readonly name: string;
    readonly initial: string;
    readonly bio: string;
    readonly joinedAt: string;
    readonly totalWords: number;
}

export interface SampleHistoryEntry {
    readonly id: string;
    readonly workId: string;
    readonly workTitle: string;
    readonly chapterId: string;
    readonly chapterTitle: string;
    readonly progress: number;
    readonly readAt: string;
}

export interface SampleCommentEntry {
    readonly id: string;
    readonly workId: string;
    readonly workTitle: string;
    readonly chapterId: string;
    readonly chapterTitle: string;
    readonly quote: string;
    readonly excerpt: string;
    readonly createdAt: string;
}

export interface SampleAdminReviewItem {
    readonly id: string;
    readonly workTitle: string;
    readonly authorName: string;
    readonly typeLabel: string;
    readonly statusTone: "warning" | "danger" | "neutral";
    readonly statusLabel: string;
    readonly submittedAt: string;
}

export const SAMPLE_USERS: Record<"user" | "admin", ShellUser> = {
    user: {
        id: "u-linxi",
        displayName: "林汐写字",
        username: "linxi",
        email: "linxi@example.com",
        avatarUrl: "",
        bio: "写海港悬疑与近未来短章，每周三、周六更新。",
        website: "https://linxi.example",
        role: "user",
        initial: "林",
        joinedAt: "2025-04-12",
    },
    admin: {
        id: "u-laomao",
        displayName: "老猫",
        username: "laomao",
        email: "laomao@example.com",
        avatarUrl: "",
        bio: "写悬疑，也写一点科幻。",
        website: "https://laomao.example",
        role: "admin",
        initial: "老",
        joinedAt: "2024-11-03",
    },
};

export const SAMPLE_ME_STATS_BASE: Record<"user" | "admin", SampleMeStatsBase> = {
    user: {chaptersRead: 42},
    admin: {chaptersRead: 128},
};

export const SAMPLE_AUTHOR_PROFILES: Record<"user" | "admin", SampleAuthorProfile> = {
    user: {
        enabled: true,
        isPublic: true,
        penName: "林汐写字",
        bio: "写海港悬疑与近未来短章，偏爱潮汐与旧档案，每周三、周六晚八点更新。",
        handle: "linxi",
        publishedWorks: 2,
    },
    admin: {
        enabled: true,
        isPublic: true,
        penName: "老猫",
        bio: "写悬疑，也写一点科幻。长期连载《雾港钟声》与短篇档案集。",
        handle: "laomao",
        publishedWorks: 3,
    },
};

export const DEFAULT_READING_PREFS: SampleReadingPrefs = {
    fontSize: 17,
    lineHeight: 1.85,
    widthPreset: "standard",
    theme: "follow",
    pageMode: "scroll",
};

export const READING_WIDTH_PX: Record<SampleWidthPreset, number> = {
    compact: 640,
    standard: 720,
    wide: 780,
};

export const SAMPLE_PREVIEW_PARAGRAPH =
    "十月的第三个星期四，北岬的雾在日落前两个钟头便贴着海面铺了过来。防波堤外侧的浮标先隐没在白灰色的潮气里，紧接着是旧修船厂那座生锈的龙门吊。林砚把值班室的煤油灯拨高了一分，玻璃罩内壁立刻浮起一圈细密的水汽。";

export const SAMPLE_CATEGORIES: readonly SampleCategory[] = [
    {id: "all", label: "全部"},
    {id: "mystery", label: "悬疑"},
    {id: "scifi", label: "科幻"},
    {id: "history", label: "历史"},
    {id: "fantasy", label: "奇幻"},
];

export const SAMPLE_AUTHORS: readonly SampleAuthor[] = [
    {
        handle: "laomao",
        name: "老猫",
        initial: "老",
        bio: "写悬疑，也写一点科幻。",
        joinedAt: "2024-11-03",
        totalWords: 428600,
    },
    {
        handle: "shenhe",
        name: "沈禾",
        initial: "沈",
        bio: "偏爱潮汐、钟表与旧档案题材的长篇叙事。",
        joinedAt: "2025-01-19",
        totalWords: 294100,
    },
    {
        handle: "jiqing",
        name: "季青",
        initial: "季",
        bio: "关注明清海运与边城驿站史料改编。",
        joinedAt: "2025-06-08",
        totalWords: 186400,
    },
];

export const SAMPLE_WORKS: readonly SampleWork[] = [
    {
        id: "fog-harbor",
        title: "雾港钟声",
        authorHandle: "laomao",
        authorName: "老猫",
        categoryId: "mystery",
        categoryLabel: "悬疑",
        serialStatus: "ongoing",
        serialLabel: "连载中",
        hasUpdate: true,
        aiLabel: "纯人类创作",
        words: 246800,
        chapterCount: 64,
        updatedAt: "2026-12-08",
        summary: "十月浓雾锁住北岬灯塔，停摆十二年的报时铜钟在退潮时敲响了第十三声，失踪船籍簿随之浮出防波堤。",
        visibility: "public",
        visibilityLabel: "公开",
        chapters: [
            {id: "ch-1", number: 1, title: "第一章 十三声铜钟", words: 3820, updatedAt: "2026-11-02", volume: "第一卷 潮信", status: "published"},
            {id: "ch-2", number: 2, title: "第二章 湿透的船籍簿", words: 4110, updatedAt: "2026-11-06", volume: "第一卷 潮信", status: "published"},
            {id: "ch-3", number: 3, title: "第三章 北岬守塔人", words: 3940, updatedAt: "2026-11-11", volume: "第一卷 潮信", status: "published"},
            {id: "ch-4", number: 4, title: "第四章 灰石仓的旧钥匙", words: 4320, updatedAt: "2026-12-01", volume: "第二卷 暗礁", status: "published"},
            {id: "ch-5", number: 5, title: "第五章 未寄出的电报（草稿）", words: 1680, updatedAt: "2026-12-08", volume: "第二卷 暗礁", status: "draft"},
        ],
    },
    {
        id: "orbital-archive",
        title: "近地轨道档案室",
        authorHandle: "laomao",
        authorName: "老猫",
        categoryId: "scifi",
        categoryLabel: "科幻",
        serialStatus: "completed",
        serialLabel: "已完结",
        aiLabel: "AI 辅助",
        words: 181800,
        chapterCount: 48,
        updatedAt: "2026-12-05",
        summary: "退役气象卫星改建的纸质备份站里，最后一位图书管理员要在轨道衰减前，决定哪三百箱记录能回到地面。",
        visibility: "public",
        visibilityLabel: "公开",
        chapters: [
            {id: "ch-1", number: 1, title: "第一章 失重书架", words: 3650, updatedAt: "2026-08-12", volume: "第一卷 减轨", status: "published"},
            {id: "ch-2", number: 2, title: "第二章 编号零九", words: 4020, updatedAt: "2026-08-19", volume: "第一卷 减轨", status: "published"},
            {id: "ch-3", number: 3, title: "第三章 返航清单", words: 3890, updatedAt: "2026-08-26", volume: "第一卷 减轨", status: "published"},
        ],
    },
    {
        id: "glass-astrolabe",
        title: "玻璃星盘与七夜雨",
        authorHandle: "shenhe",
        authorName: "沈禾",
        categoryId: "fantasy",
        categoryLabel: "奇幻",
        serialStatus: "ongoing",
        serialLabel: "连载中",
        aiLabel: "纯人类创作",
        words: 162400,
        chapterCount: 41,
        updatedAt: "2026-12-07",
        summary: "在靠雨水刻度的山谷城邦，修表学徒拆开一枚祖传玻璃星盘，发现里面封存着尚未落下的第七场季风。",
        visibility: "public",
        visibilityLabel: "公开",
        chapters: [
            {id: "ch-1", number: 1, title: "第一章 梅雨刻度", words: 4200, updatedAt: "2026-10-03", volume: "第一卷 谷城", status: "published"},
            {id: "ch-2", number: 2, title: "第二章 裂纹指针", words: 3780, updatedAt: "2026-10-09", volume: "第一卷 谷城", status: "published"},
            {id: "ch-3", number: 3, title: "第三章 钟楼典当行", words: 4150, updatedAt: "2026-10-15", volume: "第一卷 谷城", status: "published"},
        ],
    },
    {
        id: "salt-road-ledger",
        title: "青盐驿",
        authorHandle: "jiqing",
        authorName: "季青",
        categoryId: "history",
        categoryLabel: "历史",
        serialStatus: "ongoing",
        serialLabel: "连载中",
        aiLabel: "纯人类创作",
        words: 186400,
        chapterCount: 52,
        updatedAt: "2026-12-04",
        summary: "万历二十三年冬，一册账目少算了半斤官盐的驿站草簿，牵动河西三卫十余年未结的粮道旧案。",
        visibility: "public",
        visibilityLabel: "公开",
        chapters: [
            {id: "ch-1", number: 1, title: "第一章 霜降盘库", words: 3560, updatedAt: "2026-09-21", volume: "第一卷 草簿", status: "published"},
            {id: "ch-2", number: 2, title: "第二章 过关符牌", words: 3910, updatedAt: "2026-09-28", volume: "第一卷 草簿", status: "published"},
        ],
    },
    {
        id: "quiet-frequency",
        title: "静默频段 1420",
        authorHandle: "shenhe",
        authorName: "沈禾",
        categoryId: "scifi",
        categoryLabel: "科幻",
        serialStatus: "hiatus",
        serialLabel: "暂停",
        aiLabel: "AI 辅助",
        words: 131700,
        chapterCount: 33,
        updatedAt: "2026-11-26",
        summary: "高原射电阵列连续七晚收到同一段地球三十年前的夜航广播，而当年的电台台长就住在山下镇子里。",
        visibility: "unlisted",
        visibilityLabel: "凭链接可见",
        chapters: [
            {id: "ch-1", number: 1, title: "第一章 氢线杂音", words: 3980, updatedAt: "2026-07-11", volume: "第一卷 回声", status: "published"},
            {id: "ch-2", number: 2, title: "第二章 停播夜", words: 4210, updatedAt: "2026-07-18", volume: "第一卷 回声", status: "published"},
        ],
    },
    {
        id: "winter-tram",
        title: "末班有轨电车",
        authorHandle: "laomao",
        authorName: "老猫",
        categoryId: "mystery",
        categoryLabel: "悬疑",
        serialStatus: "ongoing",
        serialLabel: "连载中",
        aiLabel: "纯人类创作",
        words: 48200,
        chapterCount: 12,
        updatedAt: "2026-12-06",
        summary: "老城区拆除七号线前夜，七名素不相识的乘客在同一站上车，每个人的口袋里都装着同一日期的旧车票。",
        visibility: "draft",
        visibilityLabel: "草稿",
        chapters: [
            {id: "ch-1", number: 1, title: "第一章 七号线终点", words: 4050, updatedAt: "2026-12-02", volume: "第一卷 铁轨", status: "draft"},
            {id: "ch-2", number: 2, title: "第二章 检票钳", words: 3610, updatedAt: "2026-12-06", volume: "第一卷 铁轨", status: "draft"},
        ],
    },
];

export const INITIAL_SHELF_IDS: readonly string[] = ["fog-harbor", "glass-astrolabe", "orbital-archive", "salt-road-ledger"];

export const SAMPLE_HISTORY: readonly SampleHistoryEntry[] = [
    {id: "h-1", workId: "fog-harbor", workTitle: "雾港钟声", chapterId: "ch-3", chapterTitle: "第三章 北岬守塔人", progress: 68, readAt: "今天 09:42"},
    {id: "h-2", workId: "glass-astrolabe", workTitle: "玻璃星盘与七夜雨", chapterId: "ch-2", chapterTitle: "第二章 裂纹指针", progress: 100, readAt: "昨天 22:15"},
    {id: "h-3", workId: "orbital-archive", workTitle: "近地轨道档案室", chapterId: "ch-1", chapterTitle: "第一章 失重书架", progress: 34, readAt: "12 月 5 日"},
    {id: "h-4", workId: "salt-road-ledger", workTitle: "青盐驿", chapterId: "ch-2", chapterTitle: "第二章 过关符牌", progress: 82, readAt: "12 月 2 日"},
];

export const SAMPLE_COMMENTS: readonly SampleCommentEntry[] = [
    {
        id: "c-1",
        workId: "fog-harbor",
        workTitle: "雾港钟声",
        chapterId: "ch-1",
        chapterTitle: "第一章 十三声铜钟",
        quote: "可就在退潮表指向九点零七分的那一刻，一声低沉而湿润的震颤穿透了厚重的花岗岩塔壁。",
        excerpt: "退潮时间与灯塔日志差了整整二十分钟，这里的伏笔埋得很克制，回头重读才发现守塔人早就看过那张表。",
        createdAt: "2026-12-07",
    },
    {
        id: "c-2",
        workId: "glass-astrolabe",
        workTitle: "玻璃星盘与七夜雨",
        chapterId: "ch-2",
        chapterTitle: "第二章 裂纹指针",
        quote: "修表学徒把雨量杯搁上铜秤，细针停在第三道暗刻之前。",
        excerpt: "用雨水刻度替代沙漏的设定一立住，整座山谷的节奏就慢下来了。",
        createdAt: "2026-12-03",
    },
    {
        id: "c-3",
        workId: "orbital-archive",
        workTitle: "近地轨道档案室",
        chapterId: "ch-3",
        chapterTitle: "第三章 返航清单",
        quote: "编号零九之后只剩一行铅笔字，他用橡皮擦掉了一半。",
        excerpt: "最后划掉自己日记本那一段很有分量。",
        createdAt: "2026-11-28",
    },
];

export const SAMPLE_ADMIN_REVIEWS: readonly SampleAdminReviewItem[] = [
    {id: "r-1", workTitle: "雾港钟声", authorName: "老猫", typeLabel: "新章上架", statusTone: "warning", statusLabel: "待审", submittedAt: "14 分钟前"},
    {id: "r-2", workTitle: "玻璃星盘与七夜雨", authorName: "沈禾", typeLabel: "封面变更", statusTone: "warning", statusLabel: "待审", submittedAt: "1 小时前"},
    {id: "r-3", workTitle: "青盐驿", authorName: "季青", typeLabel: "简介修订", statusTone: "neutral", statusLabel: "复核", submittedAt: "3 小时前"},
];

export const SAMPLE_ADMIN_REPORTS: readonly SampleAdminReviewItem[] = [
    {id: "rp-1", workTitle: "近地轨道档案室 · 评论 #418", authorName: "读者举报", typeLabel: "剧透未折叠", statusTone: "warning", statusLabel: "待处理", submittedAt: "38 分钟前"},
    {id: "rp-2", workTitle: "静默频段 1420 · 简介", authorName: "读者举报", typeLabel: "标注核对", statusTone: "danger", statusLabel: "加急", submittedAt: "2 小时前"},
];

export const SAMPLE_READER_PARAGRAPHS: readonly string[] = [
    "十月的第三个星期四，北岬的雾在日落前两个钟头便贴着海面铺了过来。防波堤外侧的浮标先隐没在白灰色的潮气里，紧接着是旧修船厂那座生锈的龙门吊。林砚把值班室的煤油灯拨高了一分，玻璃罩内壁立刻浮起一圈细密的水汽。",
    "按照港务局留下来的规矩，雾天每逢整点应当拉响汽笛两次，间隔十五秒。至于塔顶那口宣统年间铸造的青铜报时钟，早在十二年前那场台风掀翻钟架之后就彻底停摆了。钟舌被人用麻绳捆在铁梁上，连最爱在铁梯上嬉闹的港务学徒都不敢上去碰。",
    "可就在退潮表指向九点零七分的那一刻，一声低沉而湿润的震颤穿透了厚重的花岗岩塔壁。它不是从高处砸下来的，更像是从脚底下的礁石缝里浮起来，顺着木地板的接缝漫过桌面，把搪瓷杯里的凉茶摇出细小的同心圆。",
    "第一声尚未散尽，第二声便接踵而至。林砚抓起手电推开铁门，咸涩的海风迎面扑来，几乎把灯柱吹折在两步之外。他仰起头数着，直到第十三声在雾墙深处缓慢熄灭，整座港口重新坠入一种过分整齐的安静。",
    "潮水退下去大约半尺。手电光顺着石阶往下扫，在第三级被牡蛎壳覆盖的湿石板上，横着一只用油布裹了三层的铁皮匣。搭扣早已锈死，边角却没有长期浸泡后常见的绿苔——它是在刚才那一轮涨潮时，才被人放进水里的。",
    "回到值班室后，林砚用螺丝刀撬开搭扣。油布里只包着一本深褐色布面的船籍簿，扉页盖着北岬海关民国二十七年的骑缝印。翻开第一页，墨迹在盐雾里晕开成淡青色，唯独最末一行登记着一艘没有吨位、也没有船东姓名的木壳帆船，入港日期恰是今晚。",
];

export const ME_SECTIONS: readonly ShellSectionItem[] = [
    {id: "profile", label: "账号资料", iconClass: "i-lucide-user-round"},
    {id: "shelf", label: "书架", iconClass: "i-lucide-bookmark"},
    {id: "history", label: "阅读历史", iconClass: "i-lucide-history"},
    {id: "comments", label: "我的评论", iconClass: "i-lucide-message-square"},
    {id: "settings", label: "小说站设置", iconClass: "i-lucide-sliders-horizontal"},
];

export const ADMIN_SECTIONS: readonly ShellSectionItem[] = [
    {id: "reviews", label: "待审队列", iconClass: "i-lucide-clipboard-check", dot: true, count: 3},
    {id: "reports", label: "举报处理", iconClass: "i-lucide-flag", count: 2},
    {id: "works", label: "公开作品", iconClass: "i-lucide-book-open"},
    {id: "overview", label: "站点概览", iconClass: "i-lucide-bar-chart-3"},
];

export const SITE_NAV_ITEMS: readonly ShellNavItem[] = [
    {id: "home", label: "首页", iconClass: "i-lucide-home"},
    {id: "categories", label: "分类", iconClass: "i-lucide-layout-grid"},
];

export const MOBILE_TAB_ITEMS: readonly ShellNavItem[] = [
    {id: "home", label: "首页", iconClass: "i-lucide-home"},
    {id: "categories", label: "分类", iconClass: "i-lucide-layout-grid"},
    {id: "shelf", label: "书架", iconClass: "i-lucide-bookmark"},
    {id: "me", label: "我的", iconClass: "i-lucide-user-round"},
];

export const SITE_FOOTER_LINKS: readonly ShellFooterLink[] = [
    {id: "account-center", label: "账号中心", href: "https://account.neurobook.net", external: true},
    {id: "terms", label: "服务条款"},
    {id: "privacy", label: "隐私政策"},
];

export function buildWorkTree(work: SampleWork): GenericTreeNode[] {
    const byVolume = new Map<string, SampleChapter[]>();
    for (const ch of work.chapters) {
        const list = byVolume.get(ch.volume) ?? [];
        list.push(ch);
        byVolume.set(ch.volume, list);
    }
    return [...byVolume.entries()].map(([volume, chapters], index) => ({
        id: `vol-${index + 1}`,
        title: volume,
        iconClass: "i-lucide-book-marked",
        children: chapters.map((ch) => ({
            id: ch.id,
            title: ch.title,
            iconClass: ch.status === "draft" ? "i-lucide-file-pen-line" : "i-lucide-file-text",
            muted: ch.status === "draft",
        })),
    }));
}

export function formatWordCount(words: number): string {
    if (words >= 10000) return `${(words / 10000).toFixed(1)} 万字`;
    return `${words.toLocaleString("zh-CN")} 字`;
}

export function serialStatusTone(status: SampleWork["serialStatus"]): "accent" | "success" | "warning" {
    if (status === "completed") return "success";
    if (status === "hiatus") return "warning";
    return "accent";
}

export function visibilityTone(visibility: SampleWork["visibility"]): "success" | "warning" | "neutral" {
    if (visibility === "public") return "success";
    if (visibility === "unlisted") return "warning";
    return "neutral";
}

export const ROUTE_DEPTH: Record<ShellRouteKind, number> = {
    home: 0,
    categories: 0,
    search: 0,
    me: 0,
    studio: 0,
    admin: 0,
    "not-found": 0,
    "work-detail": 1,
    author: 1,
    reader: 2,
    workbench: 2,
};

export const TOP_LEVEL_ORDER: readonly ShellRouteKind[] = ["home", "categories", "search", "me", "studio", "admin"];

// ---- 账号站外壳原型（SiteAccountShell）样本 ----

export const ACCOUNT_SHELL_USERS: Record<"user" | "admin", ShellUser> = {
    user: {
        id: "sa-alice",
        displayName: "Alice",
        username: "alice",
        email: "alice@example.com",
        avatarUrl: "",
        bio: "",
        website: "",
        role: "user",
        initial: "A",
        joinedAt: "2025-06-02",
    },
    admin: {
        id: "sa-root",
        displayName: "Root",
        username: "root",
        email: "alice@example.com",
        avatarUrl: "",
        bio: "",
        website: "",
        role: "admin",
        initial: "R",
        joinedAt: "2024-09-15",
    },
};

const SAMPLE_AVATAR_LINXI_URL = "https://cdn.neurobook.net/avatars/linxi.svg";
const SAMPLE_AVATAR_LOCAL_ASSETS: Readonly<Record<string, string>> = {
    [SAMPLE_AVATAR_LINXI_URL]: new URL("./sample-avatar-linxi.svg", import.meta.url).href,
};

/** 将草稿内置的示例头像网址解析为同目录本地 SVG（保证离线截图稳定），其余网址原样直连。 */
export function resolveSampleAvatarSrc(url: string): string {
    return SAMPLE_AVATAR_LOCAL_ASSETS[url] ?? url;
}

export const ACCOUNT_PROFILE_PRESETS: Record<Exclude<AccountProfilePreset, "default">, {readonly user: ShellUser; readonly emailPending: boolean}> = {
    "r5-user": {
        user: {
            id: "sa-r5-linxi",
            displayName: "林汐写字",
            username: "linxi",
            email: "linxi@example.com",
            avatarUrl: SAMPLE_AVATAR_LINXI_URL,
            bio: "写海港悬疑与近未来短章，每周三、周六更新。",
            website: "https://linxi.example",
            role: "user",
            initial: "林",
            joinedAt: "2025-04-12",
        },
        emailPending: false,
    },
    "r5-new": {
        user: {
            id: "sa-r5-chenmo",
            displayName: "陈默",
            username: "chenmo",
            avatarUrl: "",
            bio: "",
            website: "",
            role: "user",
            initial: "陈",
            joinedAt: "2026-12-08",
        },
        emailPending: true,
    },
    "r5-admin": {
        user: {
            id: "sa-r5-laomao",
            displayName: "老猫",
            username: "laomao",
            email: "laomao@neurobook.net",
            avatarUrl: "",
            bio: "维护站点基础设施与内容审校。",
            website: "https://neurobook.net",
            role: "admin",
            initial: "老",
            joinedAt: "2024-09-15",
        },
        emailPending: false,
    },
};

export const ACCOUNT_SHELL_SECTIONS: readonly ShellSectionItem[] = [
    {id: "profile", label: "资料", iconClass: "i-lucide-user-round"},
    {id: "security", label: "登录与安全", iconClass: "i-lucide-shield"},
    {id: "sessions", label: "已登录的设备", iconClass: "i-lucide-monitor-smartphone"},
    {id: "invites", label: "邀请码", iconClass: "i-lucide-user-plus"},
    {id: "apps", label: "已授权的应用", iconClass: "i-lucide-blocks"},
];

export const ACCOUNT_ADMIN_SECTIONS: readonly ShellSectionItem[] = [
    {id: "admin-dashboard", label: "看板", iconClass: "i-lucide-chart-line"},
    {id: "admin-surveys", label: "问卷", iconClass: "i-lucide-clipboard-list"},
    {id: "admin-users", label: "用户", iconClass: "i-lucide-users"},
    {id: "admin-codes", label: "注册码与邀请码", iconClass: "i-lucide-ticket"},
    {id: "admin-clients", label: "OAuth 客户端", iconClass: "i-lucide-key-round"},
    {id: "admin-audit", label: "审计", iconClass: "i-lucide-scroll-text"},
];

export const ACCOUNT_SECTION_ORDER: readonly AccountShellSectionId[] = [
    "profile",
    "security",
    "sessions",
    "invites",
    "apps",
    "admin-dashboard",
    "admin-surveys",
    "admin-users",
    "admin-codes",
    "admin-clients",
    "admin-audit",
];

export const SAMPLE_ACCOUNT_SESSIONS: readonly SampleAccountSession[] = [
    {id: "sess-1", device: "Chrome · Windows", current: true, lastUsedLabel: "正在使用"},
    {id: "sess-2", device: "Safari · iOS", current: false, lastUsedLabel: "11月25日"},
    {id: "sess-3", device: "认不出的设备", current: false, lastUsedLabel: "11月24日"},
];

export const SAMPLE_ACCOUNT_SECURITY_ROWS: readonly SampleSimpleRow[] = [
    {id: "sec-pw", main: "登录密码", meta: "已设置 · 上次修改于 90 天前", actionLabel: "修改"},
    {id: "sec-totp", main: "两步验证", badge: "已开启", badgeTone: "success", meta: "验证器应用", actionLabel: "管理"},
    {id: "sec-passkey", main: "通行密钥", meta: "未绑定", actionLabel: "添加"},
];

export const SAMPLE_ACCOUNT_INVITES: readonly SampleSimpleRow[] = [
    {id: "inv-1", main: "NB-84K2-M9XQ", badge: "可用", badgeTone: "success", meta: "剩余 2 次", actionLabel: "复制", mono: true},
    {id: "inv-2", main: "NB-31P7-C4TZ", badge: "已用完", badgeTone: "neutral", meta: "11月18日", mono: true},
];

export const SAMPLE_ACCOUNT_APPS: readonly SampleSimpleRow[] = [
    {id: "app-novels", main: "NeuroBook 小说", meta: "基本资料 · 11月26日授权", actionLabel: "撤销"},
    {id: "app-desktop", main: "NeuroBook 桌面端", meta: "同步与资料 · 10月14日授权", actionLabel: "撤销"},
];

export const SAMPLE_DASHBOARD_FIGURES: Record<"7d" | "30d" | "90d", readonly SampleDashboardFigure[]> = {
    "7d": [
        {id: "dau", label: "活跃账号", value: "1,284", note: "较上周期 +8.4%"},
        {id: "signup", label: "新增注册", value: "96", note: "邀请码占比 74%"},
        {id: "sessions", label: "在线会话", value: "412", note: "峰值 538"},
        {id: "surveys", label: "回收问卷", value: "64", note: "完成率 81%"},
    ],
    "30d": [
        {id: "dau", label: "活跃账号", value: "3,842", note: "较上周期 +14.2%"},
        {id: "signup", label: "新增注册", value: "418", note: "邀请码占比 69%"},
        {id: "sessions", label: "在线会话", value: "436", note: "日均并发"},
        {id: "surveys", label: "回收问卷", value: "287", note: "完成率 79%"},
    ],
    "90d": [
        {id: "dau", label: "活跃账号", value: "7,190", note: "较上周期 +31.0%"},
        {id: "signup", label: "新增注册", value: "1,206", note: "邀请码占比 62%"},
        {id: "sessions", label: "在线会话", value: "398", note: "日均并发"},
        {id: "surveys", label: "回收问卷", value: "814", note: "完成率 77%"},
    ],
};

export const SAMPLE_DASHBOARD_SERIES: Record<"7d" | "30d" | "90d", readonly {readonly label: string; readonly pct: number}[]> = {
    "7d": [
        {label: "12/02", pct: 54},
        {label: "12/03", pct: 62},
        {label: "12/04", pct: 58},
        {label: "12/05", pct: 76},
        {label: "12/06", pct: 84},
        {label: "12/07", pct: 92},
        {label: "12/08", pct: 88},
    ],
    "30d": [
        {label: "第1周", pct: 48},
        {label: "第2周", pct: 61},
        {label: "第3周", pct: 74},
        {label: "第4周", pct: 91},
        {label: "本周", pct: 86},
    ],
    "90d": [
        {label: "9月", pct: 42},
        {label: "10月", pct: 58},
        {label: "11月", pct: 79},
        {label: "12月", pct: 94},
    ],
};

export const SAMPLE_DASHBOARD_CLIENTS: readonly {readonly id: string; readonly label: string; readonly share: number}[] = [
    {id: "c-web", label: "桌面浏览器", share: 52},
    {id: "c-desktop", label: "NeuroBook 桌面端", share: 29},
    {id: "c-mobile", label: "手机浏览器", share: 19},
];

export const SAMPLE_ADMIN_PLACEHOLDER_ROWS: Record<
    "admin-surveys" | "admin-users" | "admin-codes" | "admin-clients" | "admin-audit",
    {readonly title: string; readonly rows: readonly SampleSimpleRow[]}
> = {
    "admin-surveys": {
        title: "问卷",
        rows: [
            {id: "sv-1", main: "小说站阅读器体验回访", badge: "收集中", badgeTone: "success", meta: "142 份回收", actionLabel: "查看"},
            {id: "sv-2", main: "v2 工作区首月反馈", badge: "已结束", badgeTone: "neutral", meta: "287 份回收", actionLabel: "结果"},
        ],
    },
    "admin-users": {
        title: "用户",
        rows: [
            {id: "au-1", main: "root", badge: "管理员", badgeTone: "accent", meta: "alice@example.com · 2024-09-15"},
            {id: "au-2", main: "linxi", meta: "linxi@example.com · 2025-04-12"},
            {id: "au-3", main: "alice", meta: "alice@example.com · 2025-06-02"},
        ],
    },
    "admin-codes": {
        title: "注册码与邀请码",
        rows: [
            {id: "cd-1", main: "REG-2026-W49", badge: "有效", badgeTone: "success", meta: "已用 18 / 50", mono: true},
            {id: "cd-2", main: "NB-84K2-M9XQ", badge: "有效", badgeTone: "success", meta: "alice · 剩余 2 次", mono: true},
        ],
    },
    "admin-clients": {
        title: "OAuth 客户端",
        rows: [
            {id: "cl-1", main: "novels.neurobook.net", badge: "启用", badgeTone: "success", meta: "公开站 · 授权码模式", mono: true},
            {id: "cl-2", main: "neurobook-desktop", badge: "启用", badgeTone: "success", meta: "本地回环 · PKCE", mono: true},
        ],
    },
    "admin-audit": {
        title: "审计",
        rows: [
            {id: "ad-1", main: "session.revoke", meta: "alice · 14 分钟前", mono: true},
            {id: "ad-2", main: "profile.update", meta: "root · 2 小时前", mono: true},
            {id: "ad-3", main: "invite.create", meta: "root · 昨天 19:40", mono: true},
        ],
    },
};
