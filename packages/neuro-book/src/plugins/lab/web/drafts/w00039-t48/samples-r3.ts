/**
 * w00039 t48 第 3 轮静态稿样本：一物两坐标（承载树 × 因果树）的《星瑕》数据模型。
 * 每条情节唯一持有 1 个承载坐标（前史 / 卷·章 / 未排章）与 0..N 条因果前因（causedBy），
 * 并支持独立日常标记（standalone）以区分“待收编游离”与“有意为之的日常过渡戏”。
 */

export interface VolumeSample {
    readonly id: string;
    readonly title: string;
    readonly chapters: readonly ChapterSample[];
}

export interface ChapterSample {
    readonly id: string;
    readonly number: number;
    readonly title: string;
    readonly written: boolean;
}

export interface StoryBeatR3 {
    readonly id: string;
    readonly at: "backstory" | "chapter" | "unscheduled";
    readonly chapterId?: string;
    readonly order: number;
    readonly status: "written" | "planned";
    readonly summary: string;
    readonly note: string;
    readonly lines: readonly string[];
    readonly actors: readonly string[];
    readonly causedBy: readonly string[];
    /** 作者显式确认的独立日常/过渡戏：不进“游离待收编”提醒。 */
    readonly standalone?: boolean;
    readonly settingChange?: string;
    readonly tags?: readonly string[];
}

export const VOLUMES_R3: readonly VolumeSample[] = [
    {
        id: "vol-1",
        title: "第一卷 · 伪装日常",
        chapters: [
            {id: "ch-1", number: 1, title: "好哥哥真难当", written: true},
            {id: "ch-2", number: 2, title: "用钱说话", written: true},
            {id: "ch-3", number: 3, title: "旧址的回声", written: true},
            {id: "ch-4", number: 4, title: "家长会与旧账", written: false},
            {id: "ch-5", number: 5, title: "暗流初动", written: false},
        ],
    },
    {
        id: "vol-2",
        title: "第二卷 · 穹顶之下",
        chapters: [
            {id: "ch-22", number: 22, title: "玻璃穹顶之下", written: false},
        ],
    },
];

export const CHAPTER_BY_ID: Readonly<Record<string, ChapterSample>> = Object.fromEntries(
    VOLUMES_R3.flatMap((v) => v.chapters).map((c) => [c.id, c]),
);

export const BEATS_R3: readonly StoryBeatR3[] = [
    // 前史（故事源头）
    {
        id: "b1",
        at: "backstory",
        order: 1,
        status: "written",
        summary: "星瑕被魔法少女部安插罪名软禁，彗留魔偶顶替",
        note: "高层对外宣称星瑕失踪，只有彗知晓软禁旧址里只剩维持能耗的魔偶。",
        lines: ["官方的腐败", "做个好哥哥"],
        actors: ["星瑕", "彗"],
        causedBy: [],
        settingChange: "星瑕身份：蓝星最强 → 隐退伪装",
        tags: ["秘密：软禁处是魔偶"],
    },
    {
        id: "b2",
        at: "backstory",
        order: 2,
        status: "written",
        summary: "父母失踪，星瑾被送往刻薄亲戚家寄住数年",
        note: "星瑾误以为父母遇难、哥哥抛弃自己，对一切突如其来的善意保持防备。",
        lines: ["兄妹的心结"],
        actors: ["星瑾", "父母"],
        causedBy: [],
        tags: ["秘密：父母没有死"],
    },
    {
        id: "b3",
        at: "backstory",
        order: 3,
        status: "written",
        summary: "星瑕脱身隐退，伪装普通哥哥接回星瑾同住",
        note: "变装改声搬进旧城公寓，决心用寻常兄长的身份弥补欠下的几年。",
        lines: ["做个好哥哥"],
        actors: ["星瑕", "星瑾"],
        causedBy: ["b1"],
        settingChange: "星瑾住处：亲戚家 → 旧城公寓",
    },

    // 第 1 章（已写）
    {
        id: "c1-1",
        at: "chapter",
        chapterId: "ch-1",
        order: 1,
        status: "written",
        summary: "早餐煎蛋被星瑾原封不动留盘，兄妹气氛僵冷",
        note: "星瑕照菜谱起早煎蛋，却不知母亲失踪那早桌上也是煎蛋；星瑾沉默离开。",
        lines: ["做个好哥哥", "兄妹的心结"],
        actors: ["星瑕", "星瑾"],
        causedBy: ["b3", "b2"],
        tags: ["埋伏笔：星瑾不吃煎蛋"],
    },
    {
        id: "c1-2",
        at: "chapter",
        chapterId: "ch-1",
        order: 2,
        status: "written",
        summary: "彗列出五条好哥哥建议，第五条被黑笔划掉",
        note: "前四条是陪吃饭、给零花钱等俗套点子；划掉的第五条隐约写着“别让她看见旧伤”。",
        lines: ["做个好哥哥"],
        actors: ["星瑕", "彗"],
        causedBy: ["b3"],
        tags: ["埋伏笔：被划掉的第五条"],
    },

    // 第 2 章（已写）
    {
        id: "c2-1",
        at: "chapter",
        chapterId: "ch-2",
        order: 1,
        status: "written",
        summary: "星瑕办两万块银行卡并订草莓蛋糕，摘帽露出一缕淡金发",
        note: "笨拙执行第二条建议；进门摘鸭舌帽时发梢滑出，星瑾盯着反常的淡金色一愣。",
        lines: ["做个好哥哥", "兄妹的心结"],
        actors: ["星瑕", "星瑾"],
        causedBy: ["c1-2"],
        settingChange: "敏感物件：两万银行卡 → 放在客厅桌",
        tags: ["埋伏笔：那张卡", "埋伏笔：淡金色的头发"],
    },
    {
        id: "c2-2",
        at: "chapter",
        chapterId: "ch-2",
        order: 2,
        status: "written",
        summary: "星瑾拒绝碰银行卡，质问失联几年后拿钱敷衍",
        note: "情绪爆发，把卡推回茶几边缘；星瑕无法道出软禁真相，只沉默收起蛋糕。",
        lines: ["兄妹的心结"],
        actors: ["星瑕", "星瑾"],
        causedBy: ["c2-1", "b2"],
        settingChange: "星瑾→星瑕态度：防备 → 疏离带刺",
    },

    // 第 3 章（已写）
    {
        id: "c3-1",
        at: "chapter",
        chapterId: "ch-3",
        order: 1,
        status: "written",
        summary: "软禁旧址的魔偶出现细微能耗波动，彗暗中示警",
        note: "巡检组扫频读数偏高 0.4%，彗压下报告发来暗号，提醒最多再撑两个月。",
        lines: ["官方的腐败", "双王"],
        actors: ["彗", "星瑕"],
        causedBy: ["b1"],
        tags: ["埋伏笔：彗做的魔偶"],
    },

    // 第 4 章（计划 · 当前正在编排的章）
    {
        id: "c4-1",
        at: "chapter",
        chapterId: "ch-4",
        order: 1,
        status: "planned",
        summary: "星瑕替星瑾开家长会，走廊撞见当年经手档案的旧部下",
        note: "擦肩时对方对星瑕的站姿起了疑心，开始暗中比对旧址失踪案卷。",
        lines: ["做个好哥哥", "官方的腐败"],
        actors: ["星瑕", "星瑾"],
        causedBy: ["b3", "c3-1"],
    },
    {
        id: "c4-2",
        at: "chapter",
        chapterId: "ch-4",
        order: 2,
        status: "planned",
        summary: "星瑾替同学垫付医药费，悄悄动了客厅抽屉里的银行卡",
        note: "嘴硬不领情却在急事面前用了卡，回来发现密码竟然是自己的生日。",
        lines: ["兄妹的心结"],
        actors: ["星瑾"],
        causedBy: ["c2-1"],
        settingChange: "敏感物件：两万银行卡 → 星瑾首次动用",
        tags: ["回收计划：那张卡"],
    },
    {
        id: "c4-3",
        at: "chapter",
        chapterId: "ch-4",
        order: 3,
        status: "planned",
        summary: "放学顺路在便利店帮星瑾挑创可贴与暖贴",
        note: "写第 4 章时临时想到的一段轻日常，缓和家长会后的紧绷气氛。",
        lines: ["做个好哥哥"],
        actors: ["星瑕", "星瑾"],
        causedBy: [],
        // 尚未标 standalone：自然处于「游离」态，可一键接因或标为独立日常
    },

    // 第 5 章（计划 · 空章或待承接示例）
    {
        id: "c5-1",
        at: "chapter",
        chapterId: "ch-5",
        order: 1,
        status: "planned",
        summary: "魔法少女部巡检组突然下令重查旧址魔偶底账",
        note: "节奏突然加速的转折点——目前还没接上前因（缺“谁在背后推了一把”）。",
        lines: ["官方的腐败"],
        actors: ["彗"],
        causedBy: [],
        // 被 c22-1 依赖、但自身无前因且非前史 → 落入「无源缺因」
    },

    // 第 22 章（计划）
    {
        id: "c22-1",
        at: "chapter",
        chapterId: "ch-22",
        order: 1,
        status: "planned",
        summary: "软禁档案曝光，星瑕不得不亮出旧日身份现身",
        note: "巡检组查封旧址拆穿魔偶，星瑕为护彗与星瑾正面现身，长跨度暗线汇合。",
        lines: ["官方的腐败", "双王"],
        actors: ["星瑕", "彗"],
        causedBy: ["c4-1", "c5-1"],
        settingChange: "星瑾知情：星瑕做过魔法少女 → 知道",
        tags: ["揭晓计划：软禁处是魔偶"],
    },

    // 未排章（不同因果状态）
    {
        id: "u1",
        at: "unscheduled",
        order: 1,
        status: "planned",
        summary: "星瑾在楼道听见邻居议论淡金长发的传说魔法少女",
        note: "把哥哥那缕淡金发与传说英雄挂上钩的第一颗怀疑种子。",
        lines: ["兄妹的心结"],
        actors: ["星瑾"],
        causedBy: ["c2-1"],
        tags: ["呼应：淡金色的头发"],
    },
    {
        id: "u2",
        at: "unscheduled",
        order: 2,
        status: "planned",
        summary: "星瑾在书桌夹层翻出当年被亲戚扣下的汇款回执",
        note: "得知哥哥这几年其实从未断过寄钱与书信，态度开始松动。",
        lines: ["兄妹的心结"],
        actors: ["星瑾"],
        causedBy: ["c4-2", "b2"],
        tags: ["呼应：那张卡"],
    },
    {
        id: "u3",
        at: "unscheduled",
        order: 3,
        status: "planned",
        summary: "刻薄亲戚找上门讨要抚养费，被星瑕不动声色堵回",
        note: "灵感池里记下的爽点桥段，还没决定接哪条因果、落哪一章。",
        lines: ["做个好哥哥"],
        actors: ["星瑕", "刻薄的亲戚"],
        causedBy: [],
    },
];

/** 用于检查因果倒置：返回承载顺序值（前史 < 第 N 章；未排章返回 null 不参与倒置判定）。 */
export function carrierRank(beat: Pick<StoryBeatR3, "at" | "chapterId" | "order">): number | null {
    if (beat.at === "backstory") return beat.order;
    if (beat.at === "unscheduled") return null;
    const ch = beat.chapterId ? CHAPTER_BY_ID[beat.chapterId] : undefined;
    if (!ch) return null;
    return ch.number * 1000 + beat.order;
}

export function carrierLabel(beat: Pick<StoryBeatR3, "at" | "chapterId">): string {
    if (beat.at === "backstory") return "前史";
    if (beat.at === "unscheduled") return "未排章";
    const ch = beat.chapterId ? CHAPTER_BY_ID[beat.chapterId] : undefined;
    return ch ? `第 ${ch.number} 章` : "未排章";
}
