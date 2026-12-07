/** w00039 t48（剧情与设定统一）第 1 轮静态稿共用样本：基于《星瑕》真实世界设定整理。 */

export interface PlotlineSample {
    readonly id: string;
    readonly name: string;
    readonly tier: "main" | "side";
    readonly status: "active" | "paused" | "done";
    readonly theme: string;
    readonly span: string;
    readonly count: number;
    readonly silentChapters?: number;
}

export interface BeatSample {
    readonly id: string;
    readonly at: "backstory" | "chapter" | "unscheduled";
    readonly chapter?: number;
    readonly chapterTitle?: string;
    readonly status: "written" | "planned";
    readonly summary: string;
    readonly actors: readonly string[];
    readonly lines: readonly string[];
    readonly note?: string;
    readonly settingChange?: string;
    readonly tags?: readonly string[];
}

export interface RelationSample {
    readonly id: string;
    readonly target: string;
    readonly relation: string;
    readonly attitude: string;
    readonly address?: string;
    readonly cause?: string;
    readonly note: string;
}

export interface KnowingSample {
    readonly id: string;
    readonly secret: string;
    readonly secrecy: "secret" | "topSecret";
    readonly degree: "knows" | "unaware" | "misbelieves" | "suspects" | "forgot";
    readonly belief?: string;
    readonly how?: string;
    readonly when: string;
}

export interface GoalSample {
    readonly id: string;
    readonly title: string;
    readonly status: "active" | "blocked" | "achieved";
    readonly weight: "major" | "minor";
    readonly layer: "want" | "need";
    readonly why: string;
    readonly conflict?: string;
    readonly hiddenSecret?: string;
}

export interface LedgerNodeSample {
    readonly role: "plant" | "echo" | "mislead" | "partial" | "payoff";
    readonly chapter: number | null;
    readonly written: boolean;
    readonly summary: string;
}

export interface LedgerRowSample {
    readonly id: string;
    readonly name: string;
    readonly importance: "main" | "side" | "minor";
    readonly stage: string;
    readonly last: string;
    readonly silent?: string;
    readonly next: string;
    readonly nextWarning?: boolean;
    readonly linkedRefs: readonly string[];
    readonly monitoredObjects: readonly string[];
    readonly nodes: readonly LedgerNodeSample[];
}

export interface SecretMatrixRow {
    readonly id: string;
    readonly group: string;
    readonly name: string;
    readonly secrecy: "secret" | "topSecret";
    readonly cells: Readonly<Record<string, {readonly degree: "knows" | "unaware" | "misbelieves" | "suspects" | "forgot"; readonly detail?: string; readonly when?: string}>>;
    readonly others: string;
    readonly reader: string;
    readonly plan: string;
    readonly planWarning?: boolean;
}

export interface DecisionSample {
    readonly id: string;
    readonly kind: "open" | "constraint";
    readonly title: string;
    readonly due?: string;
    readonly overdue?: boolean;
    readonly linked: string;
    readonly note: string;
}

export const PLOTLINES: readonly PlotlineSample[] = [
    {id: "brother", name: "做个好哥哥", tier: "main", status: "active", theme: "隐退魔法少女伪装兄长补位家庭日常", span: "前史 – 第 4 章", count: 5},
    {id: "knot", name: "兄妹的心结", tier: "main", status: "active", theme: "失联数年后的信任裂痕与真相接近", span: "第 1 – 4 章", count: 4},
    {id: "corrupt", name: "官方的腐败", tier: "side", status: "paused", theme: "魔法少女部安插罪名与软禁魔偶的内幕", span: "前史 – 第 22 章", count: 3, silentChapters: 18},
    {id: "twins", name: "双王", tier: "side", status: "active", theme: "另一位蓝星强者的试探与旧日约定", span: "第 3 – 22 章", count: 2},
];

export const BEATS: readonly BeatSample[] = [
    {id: "b1", at: "backstory", status: "written", summary: "星瑕被魔法少女部安插罪名软禁，彗留魔偶顶替", note: "对外宣称星瑕失踪，魔法少女部高层封锁档案，只有彗知道软禁旧址里只剩魔偶。", actors: ["星瑕", "彗"], lines: ["官方的腐败", "做个好哥哥"], settingChange: "星瑕身份：蓝星最强 → 隐退伪装", tags: ["知情变化"]},
    {id: "b2", at: "backstory", status: "written", summary: "父母失踪，星瑾被送往刻薄亲戚家寄住数年", note: "星瑾误以为父母已遇难、哥哥抛下自己不管，养成习惯防备他人好意的性格。", actors: ["星瑾", "父母"], lines: ["兄妹的心结"], tags: ["秘密：父母没有死"]},
    {id: "b3", at: "backstory", status: "written", summary: "星瑕脱身隐退，以哥哥模样接回星瑾同住", note: "用变装与改声伪装成普通上班族兄长，搬入旧城公寓重新开始日常。", actors: ["星瑕", "星瑾"], lines: ["做个好哥哥"], settingChange: "星瑾住处：亲戚家 → 旧城公寓"},
    {id: "c1-1", at: "chapter", chapter: 1, chapterTitle: "好哥哥真难当", status: "written", summary: "早餐煎蛋被星瑾原封不动留盘，兄妹气氛僵冷", note: "星瑕照着菜谱起早煎蛋，却不知母亲失踪那天桌上也放着煎蛋；星瑾沉默喝完牛奶起身去上学。", actors: ["星瑕", "星瑾"], lines: ["做个好哥哥", "兄妹的心结"], tags: ["埋伏笔：星瑾不吃煎蛋"]},
    {id: "c1-2", at: "chapter", chapter: 1, chapterTitle: "好哥哥真难当", status: "written", summary: "彗列出五条好哥哥建议，第五条被划掉", note: "前四条都是陪吃饭、给零花钱、别问成绩等俗套建议，被黑笔涂掉的第五条在纸背隐约透出“别让她看见旧伤”。", actors: ["星瑕", "彗"], lines: ["做个好哥哥"], tags: ["埋伏笔：被划掉的第五条"]},
    {id: "c2-1", at: "chapter", chapter: 2, chapterTitle: "用钱说话", status: "written", summary: "星瑕办两万块银行卡并订草莓蛋糕，摘帽露出一缕淡金发", note: "笨拙地执行彗的第二条建议；进门摘鸭舌帽时发梢滑出，星瑾盯着那抹反常的淡金色愣了一秒。", actors: ["星瑕", "星瑾"], lines: ["做个好哥哥", "兄妹的心结"], settingChange: "敏感物件：两万联邦银行卡 → 放在客厅桌上", tags: ["埋伏笔：那张卡", "埋伏笔：淡金色的头发"]},
    {id: "c2-2", at: "chapter", chapter: 2, chapterTitle: "用钱说话", status: "written", summary: "星瑾拒绝碰银行卡，质问失联几年后拿钱敷衍", note: "情绪爆发点：星瑾把卡推回茶几边缘，说自己不需要用钱买的哥哥；星瑕没法解释软禁真相，只能沉默收拾蛋糕。", actors: ["星瑕", "星瑾"], lines: ["兄妹的心结"], settingChange: "星瑾→星瑕态度：防备 → 疏离带刺", tags: ["态度变化"]},
    {id: "c3-1", at: "chapter", chapter: 3, chapterTitle: "旧址的回声", status: "written", summary: "软禁旧址的魔偶出现细微能耗波动，彗暗中示警", note: "巡检组例行扫频时读数偏高 0.4%，彗压下报告并给星瑕发来旧频道暗号，提醒最多再撑两个月。", actors: ["彗", "星瑕"], lines: ["官方的腐败", "双王"], tags: ["埋伏笔：彗做的魔偶"]},
    {id: "c4-1", at: "chapter", chapter: 4, chapterTitle: "家长会与旧账", status: "planned", summary: "星瑕替星瑾去学校，撞见当年经手档案的旧部下", note: "走廊擦肩时对方对星瑕的站姿起了疑；同场星瑾为同学垫付医药费，动了客厅抽屉里那张银行卡。", actors: ["星瑕", "星瑾"], lines: ["做个好哥哥", "官方的腐败"], settingChange: "敏感物件：两万联邦银行卡 → 星瑾首次动用", tags: ["回收计划：那张卡"]},
    {id: "c22-1", at: "chapter", chapter: 22, chapterTitle: "玻璃穹顶之下", status: "planned", summary: "支线收束：软禁档案曝光，星瑕不得不亮出旧日身份", note: "魔法少女部查封旧址发现魔偶，星瑕为保彗与星瑾正面现身，长跨度埋线在此与主线汇合。", actors: ["星瑕", "彗"], lines: ["官方的腐败", "双王"], settingChange: "星瑾知情：星瑕做过魔法少女 → 知道", tags: ["计划揭晓：软禁处留着的是魔偶"]},
];

export const UNSCHEDULED_BEATS: readonly BeatSample[] = [
    {id: "u1", at: "unscheduled", status: "planned", summary: "星瑾无意间听见楼道里淡金长发的邻居议论魔法少女", note: "给星瑾种下把“哥哥的淡金发”与旧英雄联系起来的第一个线索。", actors: ["星瑾"], lines: ["兄妹的心结"], tags: ["呼应：淡金色的头发"]},
    {id: "u2", at: "unscheduled", status: "planned", summary: "刻薄亲戚上门讨要抚养费，被星瑕不动声色堵回", note: "展现星瑕护短的一面，让星瑾第一次对哥哥产生改观。", actors: ["星瑕", "刻薄的亲戚"], lines: ["做个好哥哥"]},
    {id: "u3", at: "unscheduled", status: "planned", summary: "补前史：星瑕左颊泪痣与当年第一次变身脱力的旧伤关联", note: "普通设定引用示例：挂在星瑕条目下的外貌特征，不计入敏感物件。", actors: ["星瑕"], lines: ["双王"], tags: ["待排前史"]},
    {id: "u4", at: "unscheduled", status: "planned", summary: "星瑾发现银行卡余额纹丝未动，反而在抽屉底翻出旧照片", note: "照片背面有哥哥寄往亲戚家却被扣下的汇款回执。", actors: ["星瑾"], lines: ["兄妹的心结"], tags: ["呼应：那张卡"]},
];

export const XINGXIA_RELATIONS: readonly RelationSample[] = [
    {id: "r1", target: "星瑾", relation: "妹妹", attitude: "愧疚、克制地讨好", address: "小瑾", cause: "那几年哥哥是被软禁", note: "相依为命；星瑾还不知道哥哥就是魔法少女"},
    {id: "r2", target: "魔法精灵（名字未定）", relation: "契约精灵", attitude: "嫌弃但信赖", address: "喂 / 别吵", note: "嘴碎，总想劝她复出"},
    {id: "r3", target: "彗", relation: "旧战友", attitude: "托付后背", address: "彗", note: "替她留魔偶顶班，写下五条好哥哥建议"},
    {id: "r4", target: "魔法少女部（暂名）", relation: "前成员", attitude: "戒备、冷漠", cause: "软禁处留着的是魔偶", note: "被安了罪名后隐退"},
];

export const XINGXIA_KNOWING: readonly KnowingSample[] = [
    {id: "k1", secret: "哥哥就是星瑕", secrecy: "secret", degree: "knows", when: "最初"},
    {id: "k2", secret: "星瑕做过魔法少女", secrecy: "secret", degree: "knows", when: "最初"},
    {id: "k3", secret: "那几年哥哥是被软禁", secrecy: "secret", degree: "knows", how: "当时在场", when: "前史"},
    {id: "k4", secret: "软禁处留着的是魔偶", secrecy: "secret", degree: "knows", how: "彗告知", when: "前史"},
    {id: "k5", secret: "父母没有死", secrecy: "topSecret", degree: "unaware", when: "—"},
];

export const XINGXIA_GOALS: readonly GoalSample[] = [
    {id: "g1", title: "把星瑾安稳养大，补回失联的几年", status: "active", weight: "major", layer: "want", why: "把当年被软禁缺席的愧疚全押在当下日常里", conflict: "星瑾：不再轻易相信哥哥的示好"},
    {id: "g2", title: "不让魔法少女部察觉她已经离开软禁处", status: "active", weight: "major", layer: "need", why: "一旦暴露，星瑾会被卷进旧案清算", hiddenSecret: "软禁处留着的是魔偶"},
    {id: "g3", title: "按彗的五条建议试着拉近距离", status: "blocked", weight: "minor", layer: "want", why: "不擅长表达关心，只能照笨办法逐条试"},
];

export const LEDGER_ROWS: readonly LedgerRowSample[] = [
    {
        id: "f1", name: "那张卡", importance: "main", stage: "呼应中", last: "第 2 章", next: "第 4 章 · 收",
        linkedRefs: ["星瑕", "星瑾"], monitoredObjects: ["两万联邦币银行卡"],
        nodes: [
            {role: "plant", chapter: 2, written: true, summary: "星瑕办卡压在蛋糕旁"},
            {role: "echo", chapter: 2, written: true, summary: "星瑾拒绝碰卡"},
            {role: "payoff", chapter: 4, written: false, summary: "星瑾悄悄拿卡替同学垫付医药费"},
        ],
    },
    {
        id: "f2", name: "彗做的魔偶", importance: "main", stage: "已排埋点", last: "—", next: "第 3 章 · 埋",
        linkedRefs: ["彗", "软禁处留着的是魔偶"], monitoredObjects: ["替身魔偶"],
        nodes: [
            {role: "plant", chapter: 3, written: false, summary: "旧址能耗读数异常一闪而过"},
            {role: "payoff", chapter: 22, written: false, summary: "软禁档案穿帮"},
        ],
    },
    {
        id: "f3", name: "淡金色的头发", importance: "side", stage: "埋了", last: "第 2 章", next: "未排章 · 呼应",
        linkedRefs: ["星瑕（形象 · 发色）"], monitoredObjects: [],
        nodes: [
            {role: "plant", chapter: 2, written: true, summary: "镜前把淡金长发拢进帽子"},
            {role: "echo", chapter: null, written: false, summary: "星瑾听见邻居议论金发魔法少女"},
        ],
    },
    {
        id: "f4", name: "星瑾不吃煎蛋", importance: "minor", stage: "埋了", last: "第 1 章", silent: "2 章没提", next: "还没排怎么收", nextWarning: true,
        linkedRefs: ["星瑾"], monitoredObjects: [],
        nodes: [
            {role: "plant", chapter: 1, written: true, summary: "早餐盘里煎蛋原封不动"},
        ],
    },
];

export const SECRET_MATRIX: readonly SecretMatrixRow[] = [
    {
        id: "s1", group: "关于星瑕", name: "哥哥就是星瑕", secrecy: "secret",
        cells: {
            "彗": {degree: "knows", when: "最初"},
            "星瑕": {degree: "knows", when: "最初"},
            "星瑾": {degree: "unaware"},
        },
        others: "没有人知道", reader: "知道，第 1 章第 8 段起", plan: "还没排揭晓", planWarning: true,
    },
    {
        id: "s2", group: "关于星瑕", name: "星瑕做过魔法少女", secrecy: "secret",
        cells: {
            "彗": {degree: "knows", when: "最初"},
            "星瑕": {degree: "knows", when: "最初"},
            "星瑾": {degree: "forgot", when: "前史"},
        },
        others: "魔法精灵（知道）", reader: "知道，第 1 章第 13 段起", plan: "第 22 章亮明",
    },
    {
        id: "s3", group: "关于星瑕", name: "那几年哥哥是被软禁", secrecy: "secret",
        cells: {
            "彗": {degree: "knows", when: "前史"},
            "星瑕": {degree: "knows", when: "前史"},
            "星瑾": {degree: "misbelieves", detail: "哥哥那几年不想回家，也不想管她", when: "最初"},
        },
        others: "没有人知道", reader: "怀疑，第 2 章第 10 段起", plan: "待定：什么时候让星瑾知道（第 3 章到期）", planWarning: true,
    },
    {
        id: "s4", group: "关于父母", name: "父母没有死", secrecy: "topSecret",
        cells: {
            "彗": {degree: "unaware"},
            "星瑕": {degree: "unaware"},
            "星瑾": {degree: "unaware"},
        },
        others: "父母（知道）、魔法精灵（怀疑）", reader: "不知道", plan: "待定：父母以什么身份回来",
    },
];

export const DECISIONS: readonly DecisionSample[] = [
    {id: "d1", kind: "open", title: "什么时候让星瑾知道哥哥那几年是被软禁？", due: "第 3 章到期", overdue: true, linked: "秘密：那几年哥哥是被软禁", note: "太早解开会冲淡兄妹磨合，太晚显得刻意隐瞒"},
    {id: "d2", kind: "open", title: "星瑕左颊泪痣的旧伤来历是否留到双王线再补前史？", due: "第 10 章前", linked: "人物：星瑕", note: "目前先挂进未排章前史灵感"},
    {id: "d3", kind: "open", title: "父母以什么身份回来？", due: "未定章", linked: "秘密：父母没有死", note: "需和官方腐败线收口方式一致"},
    {id: "d4", kind: "constraint", title: "第 15 章之前，星瑾绝不能靠外人嘴里直接得知哥哥曾是魔法少女", linked: "主线：兄妹的心结", note: "必须由星瑕自己选择或突发危机当面揭开"},
    {id: "d5", kind: "constraint", title: "魔法精灵的真名在第一卷结束前保持未定/代称", linked: "人物：魔法精灵", note: "保持日常轻喜剧口吻"},
];
