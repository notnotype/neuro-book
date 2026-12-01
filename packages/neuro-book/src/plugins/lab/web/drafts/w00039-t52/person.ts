/** 星瑕的人物模块（同 `canon/web/lab/groups.scenes.ts` 的“填好的人物”，抄自 w00055-t08 的草稿），说话方式空着。 */
export const FACTS = [
    {id: "性别", label: "性别", text: "女"},
    {id: "年龄", label: "年龄", text: "17 岁"},
    {id: "身份", label: "身份", text: "隐退的魔法少女"},
    {id: "所属", label: "所属", text: "对策委员会魔法少女部", link: true},
    {id: "现在在哪", label: "现在在哪", text: "星家老宅", link: true, mark: "第 2 章改过"},
    {id: "生死", label: "生死", text: "活着"},
    {id: "喜好", label: "喜好", text: "甜食，尤其是妹妹做的布丁", own: true},
];
export const CONDITION = {id: "现在的状态", label: "现在的状态", text: "以哥哥的样子和妹妹同住，魔力还没恢复到能变身的程度", hint: "受伤、被通缉、刚搬家……此刻的处境", mark: "第 2 章改过"};
export const PASSAGES = [
    {id: "性格", label: "性格", text: "迟钝，情商不高，做事认真。想对妹妹好，常常用错方法，过后才知道搞砸了。", hint: "遇事怎么反应，最在意什么"},
    {id: "说话方式", label: "说话方式", text: null, hint: "口头禅、语气、对不同的人怎么称呼"},
    {id: "背景", label: "背景", text: "六岁那年的城市大灾难里失去了父母。之后觉醒了时间系的天赋，被对策委员会带进魔法少女部，几年里成了蓝星最强；灾难平息后，官方给她安了罪名，她顺势隐退。", hint: "从哪里来，经历过什么"},
];
export const PORTRAIT = {status: "image" as const, path: "插图/星瑕-立绘.png", alt: "星瑕的立绘"};
