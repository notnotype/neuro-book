/**
 * 非虚构与出版实操类书目确定性识别器（radar.analytics 输出 2）。
 *
 * 部分网文榜单与书库混有电商运营教程、创业实操指南或机构编著出版物，
 * 这类书不含虚构人物与情节线，纳入题材统计会严重扭曲字数与热度分布。
 * 采用加权判别：书名信号 ×2 + 简介信号 ×1 + 机构作者信号 ×3 - 小说叙事反信号 ×1，得分 ≥ 3 判为非虚构。
 */

const NONFICTION_TITLE_SIGNALS = [
    "一本通", "步法", "7步", "心法", "秘笈", "攻略", "指南", "宝典",
    "手册", "教程", "实战", "运营", "营销", "管理学", "创业", "开店",
    "进化逻辑", "成长逻辑", "之道", "法则", "图解", "入门", "进阶",
    "全书", "解读", "案例", "白皮书", "方法论", "商学",
] as const;

const NONFICTION_INTRO_SIGNALS = [
    "本书", "该书", "全书", "作者在", "读者", "章节", "内容分为",
    "实操", "干货", "方法论", "案例分析", "行业", "企业", "市场份额",
    "数据分析", "经验总结", "讲解", "教你", "帮助你", "出版", "编著",
    "本书的内容", "为您进行解答", "系统性图书", "从业者",
] as const;

const NONFICTION_AUTHOR_SIGNALS = [
    "美团", "饿了么", "编辑部", "营销铁军", "出版社", "研究院", "商学院", "课题组", "委员会",
] as const;

const FICTION_COUNTER_SIGNALS = [
    "系统", "宿主", "重生", "穿越", "金手指", "打脸", "恭喜宿主",
    "我竟然", "没想到", "醒来", "前世", "退婚", "废物", "老祖",
    "修为", "冷笑", "咬牙", "他说", "她说", "剧情", "主角", "穿书", "快穿",
] as const;

export interface NonfictionDetectionResult {
    readonly isNonfiction: boolean;
    readonly score: number;
    readonly evidence: readonly string[];
}

export function detectNonfictionWork(input: {
    readonly title: string;
    readonly introText?: string;
    readonly authorRaw?: string;
    readonly mainCategory?: string;
    readonly channelId?: string | number | null;
}): NonfictionDetectionResult {
    if (String(input.channelId ?? "") === "3" || input.mainCategory === "出版图书" || input.mainCategory === "经管励志") {
        return {isNonfiction: true, score: 10, evidence: ["publishing_channel"]};
    }

    const title = input.title ?? "";
    const intro = input.introText ?? "";
    const author = input.authorRaw ?? "";

    const hitTitle = NONFICTION_TITLE_SIGNALS.filter((kw) => title.includes(kw));
    const hitIntro = NONFICTION_INTRO_SIGNALS.filter((kw) => intro.includes(kw));
    const hitAuthor = NONFICTION_AUTHOR_SIGNALS.filter((kw) => author.includes(kw));
    const hitFiction = FICTION_COUNTER_SIGNALS.filter((kw) => intro.includes(kw) || title.includes(kw));

    const score = hitTitle.length * 2 + hitIntro.length + hitAuthor.length * 3 - hitFiction.length;
    const evidence = [...hitTitle, ...hitAuthor, ...hitIntro.slice(0, 3)];

    return {
        isNonfiction: score >= 3,
        score,
        evidence,
    };
}
