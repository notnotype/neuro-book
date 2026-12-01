/**
 * 资料卡怎么排（`CharacterView` 的 `shape`，docs/specs/canon/author-ui.md 输出 49、59）：人物、组织、地点、物品、物种各一份，一份绑定层
 * 共用（照 `module-list.ts` 的做法）。字段 id 照 `shared/components.ts` 里各类型的声明；改了声明这里跟着改。
 */

export interface FactsShape {
    /** 短资料一行一项，按这个顺序；条目上自己加的各项排在后面。 */
    readonly short: readonly string[];
    /** “现在”的那一项：卡上单独一行，点了展开细节（语义档）。 */
    readonly condition: string;
    /** 卡上不画、画在别处的固定项（默认版式里的成段文字、别的视图标签画的列表）：不进自己加的各项，也不进下面的通用字段表。 */
    readonly elsewhere: readonly string[];
    /** 图从哪来：人物读形象模块的立绘；别的读本模块的一个图片字段，方形或横版。 */
    readonly image: {readonly from: "look"} | {readonly from: "field"; readonly field: string; readonly shape: "square" | "wide"};
}

export const FACT_SHAPES = {
    person: {
        short: ["性别", "年龄", "身份", "所属", "现在在哪", "生死"],
        condition: "现在的状态",
        // 性格、说话方式、背景是人物默认版式里的“小标题加 `<V />`”（w00055 t08），作者能删、能挪。
        elsewhere: ["性格", "说话方式", "背景"],
        image: {from: "look"},
    },
    org: {
        short: ["性质", "首领", "据点", "存续"],
        condition: "现状",
        // 成员由 `<Members />` 画（以人物为键的列表）。
        elsewhere: ["简介", "成员"],
        image: {from: "field", field: "徽记", shape: "square"},
    },
    place: {
        short: ["性质", "归属"],
        condition: "现状",
        elsewhere: ["风貌"],
        image: {from: "field", field: "图片", shape: "wide"},
    },
    item: {
        short: ["性质", "持有者", "存放地"],
        condition: "状态",
        elsewhere: ["样子", "作用"],
        image: {from: "field", field: "图片", shape: "square"},
    },
    species: {
        short: ["类别", "栖息地"],
        condition: "族群现状",
        elsewhere: ["外貌", "习性与能力", "弱点"],
        image: {from: "field", field: "图片", shape: "square"},
    },
} as const satisfies Readonly<Record<string, FactsShape>>;
