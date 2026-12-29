/**
 * 标题行动作的数据（视图标题 docs/specs/workbench/views.md 输出 10、11，编辑区标题 docs/specs/workbench/editor.md 输出 34）：
 * 按钮一排，“⋯”里按节分好。拥有者（工作台、编辑器）各自算出自己的动作与别的插件贡献的项，用 `assembleTitleActions`
 * 按同一规则拼起来：自己的在前、贡献的在后，按钮有上限，放不下的按钮回到它所在的那一节、收进“⋯”。纯函数，不认识命令。
 */

export interface TitleActionEntry {
    /** 稳定身份：拥有者自己的动作用它自己的写法（例如 `own:0`），贡献来的是贡献 id；执行时按它找回动作。 */
    readonly key: string;
    readonly command: string;
    readonly title: string;
    /** 收进“⋯”的项可以没有图标。 */
    readonly icon: string | null;
    /** 可用时为 null。 */
    readonly disabledReason: string | null;
    /** 按下态；不是开关的动作没有这一项。 */
    readonly pressed?: boolean;
    /** 按平台写好的快捷键，在“⋯”里显示；命令没有声明键位时没有这一项。 */
    readonly shortcut?: string;
    /** 图标后面的一小段数字（例如批注的条数，至多三个字符）；只在按钮上画，收进“⋯”时不画。 */
    readonly badge?: string;
    /** 按钮同时画出短文字标签（例如编辑器右上角的“本章剧情”开关）；窄组放不下时照常收进“⋯”。 */
    readonly showLabel?: boolean;
}

export interface TitleActionsModel {
    readonly buttons: ReadonlyArray<TitleActionEntry>;
    /** 节之间画分隔线；为空时不画“⋯”。 */
    readonly menu: ReadonlyArray<ReadonlyArray<TitleActionEntry>>;
}

export interface TitleActionCandidate {
    readonly entry: TitleActionEntry;
    /** 声明了收进“⋯”（`placement: "menu"`）。 */
    readonly menu: boolean;
}

export const NO_TITLE_ACTIONS: TitleActionsModel = {buttons: [], menu: []};

/** 按钮（`IconButton` 的 xs）与它们之间的间距（`--space-1`），与 `TitleActions.vue` 的样式一致。 */
const BUTTON_PX = 24;
const GAP_PX = 2;

/** 带 `badge` 的按钮比 24px 宽出的部分：三个字符（“99+”）的宽度加图标与数字之间的间距。 */
export const BADGE_EXTRA_PX = 26;
/** 带 `showLabel` 的按钮比 24px 宽出的最小基准：四个汉字加左右内边距与图标间距。 */
export const LABEL_EXTRA_PX = 56;

/** 按标题字符估算带字按钮比 `24px` 图标按钮多占的像素：英文长词（如 "Chapter Plot"）留足余量，窄分屏及时收进“⋯”。 */
export function labelExtraPx(title: string): number {
    let text = 0;
    for (const ch of title) text += (ch.codePointAt(0) ?? 0) > 0x7f ? 12 : 6.5;
    return Math.max(LABEL_EXTRA_PX, Math.ceil(text) + 8);
}

/**
 * 宽度给定时放得下几个按钮：先给别的内容留出 `reserved`，再给“⋯”留一格，剩下的按每格按钮加间距（26px）算，至多 `max` 个。量不到
 * 宽度（还没挂上）时按 `max`。
 */
export function buttonBudget(width: number | null, reserved: number, max: number): number {
    if (width === null) return max;
    return Math.max(0, Math.min(max, Math.floor((width - reserved - BUTTON_PX) / (BUTTON_PX + GAP_PX))));
}

/**
 * 拼出标题行：按钮是自己的按钮在前、贡献来的按钮在后，宽度放得下 `room` 个、至多 `cap` 个。其余的项都进“⋯”，按来源分节：
 * 自己的一节在前（放不下的按钮与声明了 menu 的动作，按声明顺序），贡献来的各节在后、保留原来的分节与节内顺序。没有项的节不出现。
 *
 * `room` 是 `buttonBudget` 算的数，已经另给“⋯”留了一格：全部项都是按钮、只比 `room` 多一个时不会有“⋯”，那一格画这个按钮。
 */
export function assembleTitleActions(own: ReadonlyArray<TitleActionCandidate>, contributed: ReadonlyArray<ReadonlyArray<TitleActionCandidate>>, room: number, cap: number = room): TitleActionsModel {
    const all = [...own, ...contributed.flat()];
    const inline = all.filter((item) => !item.menu);
    const fits = inline.length === all.length && all.length === room + 1 ? all.length : room;
    const buttons = inline.slice(0, Math.max(0, Math.min(fits, cap))).map((item) => item.entry);
    const shown = new Set(buttons);
    const rest = (section: ReadonlyArray<TitleActionCandidate>): TitleActionEntry[] => section.map((item) => item.entry).filter((entry) => !shown.has(entry));
    return {buttons, menu: [rest(own), ...contributed.map(rest)].filter((section) => section.length > 0)};
}

/**
 * 带数字的按钮更宽：先按个数预算拼一次，拼出的按钮里有带 `badge` 的，就把多出的宽度从预算里扣掉再拼一次，免得吃掉给标签条
 * 留的最小宽度（`reserved`，docs/specs/workbench/editor.md 输出 34）。没有带数字的按钮时就是 `buttonBudget` 的结果。
 */
export function titleModelFor(model: (maxButtons: number) => TitleActionsModel, width: number | null, reserved: number, max: number): TitleActionsModel {
    const first = model(buttonBudget(width, reserved, max));
    const extra = first.buttons.reduce((sum, entry) => sum + (entry.badge === undefined ? 0 : BADGE_EXTRA_PX) + (entry.showLabel === true ? labelExtraPx(entry.title) : 0), 0);
    return extra === 0 ? first : model(buttonBudget(width, reserved + extra, max));
}
