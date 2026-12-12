/**
 * `Dialog` 与 `FloatingWindow` 共用的外框尺寸：面板宽度的几档预设、宽高写法的换算，以及外框与正文的留白。
 * 外框本身在 `DialogSurface.vue`；两个组件只在定位、叠放与关闭方式上不同。
 */

/** 面板宽度刻度（不是控件尺寸 `ControlSize`）：`default` 是 sm 与 md 之间真实的一档。 */
export type DialogSize = "sm" | "default" | "md" | "lg" | "xl" | "full";

type DialogSizePreset = {
    width: string;
    height: string;
    maxHeight: string;
};

const DIALOG_SIZE_PRESETS: Record<DialogSize, DialogSizePreset> = {
    sm: {width: "min(360px, calc(100cqw - 32px))", height: "auto", maxHeight: "85cqh"},
    default: {width: "min(420px, calc(100cqw - 32px))", height: "auto", maxHeight: "85cqh"},
    md: {width: "min(560px, calc(100cqw - 32px))", height: "auto", maxHeight: "85cqh"},
    lg: {width: "min(720px, calc(100cqw - 32px))", height: "auto", maxHeight: "calc(100cqh - 32px)"},
    xl: {width: "min(1080px, calc(100cqw - 20px))", height: "min(780px, calc(100cqh - 20px))", maxHeight: "calc(100cqh - 20px)"},
    full: {width: "calc(100cqw - 24px)", height: "calc(100cqh - 24px)", maxHeight: "calc(100cqh - 24px)"},
};

export type DialogFrameInput = {
    size: DialogSize;
    /** CSS 宽度，或 px 数字（按容器收窄，不会比容器宽）。 */
    width?: string | number;
    height?: string | number;
    maxHeight?: string;
};

export type DialogFrame = {width: string; height: string; maxHeight: string};

const cssLength = (value: string | number): string => (typeof value === "number" ? `${String(value)}px` : value);

/** 按尺寸档与显式宽高算出面板的宽、高与最大高度；数字宽度和预设一样两侧至少留 16px。 */
export function resolveDialogFrame(input: DialogFrameInput): DialogFrame {
    const preset = DIALOG_SIZE_PRESETS[input.size];
    return {
        width: input.width === undefined ? preset.width : typeof input.width === "number" ? `min(${String(input.width)}px, calc(100cqw - 32px))` : input.width,
        height: cssLength(input.height ?? preset.height),
        maxHeight: input.maxHeight ?? preset.maxHeight,
    };
}

/** 高度写成数字或 `Npx` 时的像素值。 */
export function pxOf(value: string | number | undefined): number | null {
    if (typeof value === "number") return value;
    const match = value === undefined ? null : /^([0-9]+(?:\.[0-9]+)?)px$/u.exec(value.trim());
    return match === null ? null : Number(match[1]);
}

/*
 * 三段的留白由一处算出来，不各写各的。
 *
 * **不设头尾条。** 这是从 Apple 官方 macOS 27 UI Kit 实测回来的结论：那份文件里 Save Dialog 与 Alert
 * 都是**一列 flex，四边留白基本一致**，标题只是这一列的第一个块，按钮只是最后一个块。官方读到的取值：
 * Save Dialog `padding: 20px; gap: 20px`；Alert `padding: 20px 16px 16px; gap: 14px`。上留白比左右多一档，
 * 也是官方原值：标题的字面顶端比它的行盒要低，四边等距时读起来会像偏上。浮动窗口用同一个外框。
 */
const PANEL_TOP = "calc(var(--panel-p) + var(--space-2))";
const PANEL_SIDE = "var(--panel-p)";
const PANEL_BOTTOM = "var(--panel-p)";
/* 14px 是官方 Alert 的原值。这一档是块与块之间的空，不跟着中文放松 */
const BLOCK_GAP = "calc(var(--space-6) - var(--space-1))";

const DIALOG_SURFACE_STYLE = {
    paddingBlockStart: PANEL_TOP,
    paddingInline: PANEL_SIDE,
    paddingBlockEnd: PANEL_BOTTOM,
    gap: BLOCK_GAP,
} as const;

/*
 * `flush`：面板自己不留白，正文贴满面板的宽，从标题栏下沿到页脚上沿（编辑器型窗口在正文里画贴边的属性带、左栏）。
 * 留白挪到标题栏与页脚自己身上，所以它们的位置与不 flush 时相同，只有正文这一块变了。
 */
const DIALOG_FLUSH_SURFACE_STYLE = {padding: "0", gap: "0"} as const;
/*
 * 标题栏与页脚的左右留白读 `--nb-dialog-pad-inline`（缺省 `--panel-p`）：正文各分区自己留白，留得比 `--panel-p` 宽时
 * （例如给 `inline` 输入框借出的那一截让位），宿主在面板上写这个变量，页脚的字与正文同一条左边线。
 */
const FLUSH_SIDE = `var(--nb-dialog-pad-inline, ${PANEL_SIDE})`;
export const DIALOG_FLUSH_HEADER_STYLE = {paddingBlock: `${PANEL_TOP} ${BLOCK_GAP}`, paddingInline: FLUSH_SIDE} as const;
export const DIALOG_FLUSH_FOOTER_STYLE = {paddingBlock: `${BLOCK_GAP} ${PANEL_BOTTOM}`, paddingInline: FLUSH_SIDE} as const;

/** 宿主写在面板上的留白：flush 时为零，见上。 */
export function dialogSurfaceStyle(flush: boolean): Readonly<Record<string, string>> {
    return flush ? DIALOG_FLUSH_SURFACE_STYLE : DIALOG_SURFACE_STYLE;
}

/*
 * 按钮平分整行还是右对齐——Apple 自己就是分两档的（官方 macOS 27 UI Kit 实测）：窄的 Alert 两颗按钮平分整行，
 * 宽的 Save Dialog 按钮右对齐。判据是「这个框窄不窄」：外框量到宽度后看量到的宽度（给了 1080 却被窄视口压到 366 的窗口
 * 也算窄），不超过 default 档的 420px 算窄；还没量到时看宿主给的数字或 px 宽度，都没有时看档位（sm / default 平分，
 * md 以上右对齐）。只按档位判时，给了 1080 宽度却留着缺省档的窗口两颗按钮各占半行。
 */
const NARROW_FOOTER_MAX_PX = 420;

export function footerFillsRow(size: DialogSize, widthPx: number | null = null, force?: boolean): boolean {
    // 宿主直接指定时不再按宽度判（确认框加宽到 480 仍要两颗按钮平分整行）。
    if (force !== undefined) return force;
    if (widthPx !== null) return widthPx <= NARROW_FOOTER_MAX_PX;
    return size === "sm" || size === "default";
}
