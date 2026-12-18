import type {NbColorwayVars} from "../../src/colorway/colorway-contract";
import type {ColorwayMeta} from "../../src/colorway/colorway-store";

/**
 * nbook 自带的两套配色。两套都写全 33 色，不从内置 dark spread。
 *
 * 理由是整套色都换了基准：内置 dark 与 macos-dark 是**通体冷中性**（#18181b / #1c1c1e 一系），
 * nbook 是**通体暖色**，spread 之后要改的项比留下的还多，反而看不出哪些是刻意的。
 *
 * 身份是**暖的桌面，象牙的纸**：器械（窗体底、侧栏、工具栏、菜单、按钮，走 --bg-main / --bg-sidebar）与纸
 * （--bg-panel，内容面板与稿面都从它派生）同一色相，靠明度分层，纸比桌亮一档。
 *
 * 器械原先是冷灰（冷暖分家）。2026-10-12 工作台改成卡片外壳，窗体底大面积露在卡片之间，冷灰的底衬着暖色卡片
 * 显得不协调，开发者看过对照稿后选了暖灰（t79 第六到第八轮静态稿）。早先试过的「整套都偏暖一点」看不出来，是因为
 * 偏移只有 3～5 个通道单位；现在桌与纸的明度差有十来个单位，分层靠的就是它，不是色相。
 *
 * 强调色保持 System Blue 不动：整页都是暖色，冷的强调色在哪里都跳得出来——
 * 「当前章节」「主操作」这些恰恰都出现在纸的附近。
 *
 * 三条不变量，任何一条破了这套主题的论点就没了：
 *
 * ① **--bg-panel 必须比 --bg-main 亮**，明暗两档都是。稿面消费 --bg-panel（经 --page-surface），
 *    窗体底消费 --bg-main，「纸比桌亮」全靠这一条。反过来就退回成普通 IDE。
 * ② **--bg-input 不许暗于 --bg-panel**。上一轮实测的原话是「浏览器原生的那一条黑线好像没有删掉」，
 *    根因是暗色下 --bg-input 比窗体底还暗，输入框成了挖在面板上的黑洞。
 * ③ **--accent-main 必须与 --status-warning 明显不同**。内置 dark 这两项是同一个色值（#f59e0b），
 *    于是「当前章节」和「草稿状态」在屏幕上分不出来——而写作工具里满屏都是草稿。
 *
 * 状态色取自 Apple 系统色板（暗色档直接用，亮色档压深一档以保证在近白底上可读），
 * 且 --status-info 刻意选青而不是蓝：强调色已经占了蓝，两个蓝在一起分不出「当前」和「运行中」。
 */

/** 夜（纸墨夜）：沉静墨黑案台，微暖炭灰侧栏，柔和稿纸，克制夜青黛主色 */
const NBOOK_DARK: NbColorwayVars = {
    "--color-scheme": "dark",
    // 案台底，全屏最沉
    "--bg-main": "#181614",
    // 稿纸主面，全屏最净。不变量 ①：必须亮于 --bg-main
    "--bg-panel": "#26231f",
    // 器物/侧栏面（活动栏、侧栏、右栏、底栏）
    "--bg-sidebar": "#201d1a",
    "--bg-subtle": "#221f1c",
    // 不变量 ②：亮于 --bg-panel。输入框是从纸上抬起，不是挖下去
    "--bg-input": "#302c27",
    // 列表/按钮悬停态
    "--bg-hover": "#332f2a",
    // 松烟暖白墨色，纯中性白落在暖纸上会显得发青
    "--text-main": "#ede7dc",
    "--text-secondary": "#c2bab0",
    "--text-muted": "#a49c91",
    "--text-inverse": "#181614",
    "--border-color": "#38332d",
    "--border-strong": "#4b453e",
    "--border-accent": "color-mix(in srgb, #6da4c4 46%, #38332d)",
    // 夜青黛：沉静克制，与暖黑案台及纸面和谐共处
    "--accent-main": "#6da4c4",
    "--accent-bg": "rgba(109, 164, 196, 0.16)",
    "--accent-text": "#7eb5d6",
    "--selection-bg": "rgba(109, 164, 196, 0.30)",
    // 信息青与主青黛拉开色相；状态色均与主强调色及草稿琥珀黄清晰区分
    "--status-info": "#6bc4d8",
    "--status-info-bg": "rgba(107, 196, 216, 0.14)",
    "--status-info-border": "rgba(107, 196, 216, 0.30)",
    "--status-success": "#52bd77",
    "--status-success-bg": "rgba(82, 189, 119, 0.14)",
    "--status-success-border": "rgba(82, 189, 119, 0.30)",
    "--status-warning": "#e3a247",
    "--status-warning-bg": "rgba(227, 162, 71, 0.14)",
    "--status-warning-border": "rgba(227, 162, 71, 0.30)",
    "--status-danger": "#ed877c",
    "--status-danger-bg": "rgba(237, 135, 124, 0.14)",
    "--status-danger-border": "rgba(237, 135, 124, 0.30)",
    "--shadow-color": "#000000",
    "--shadow-panel": "0 1px 2px rgba(0, 0, 0, 0.50), 0 20px 48px rgba(0, 0, 0, 0.60)",
    /*
     * 模态遮罩 0.38：压住后层的同时给玻璃浮层保留可采结构。
     */
    "--overlay-bg": "rgba(0, 0, 0, 0.38)",
};

/** 昼（宣纸白）：暖灰案台，素净侧栏，温润宣纸稿面，克制青黛主色 */
const NBOOK_LIGHT: NbColorwayVars = {
    "--color-scheme": "light",
    "--bg-main": "#edeae2",
    "--bg-panel": "#fdfbf7",
    "--bg-sidebar": "#f5f2eb",
    "--bg-subtle": "#f1ede4",
    "--bg-input": "#fdfbf7",
    "--bg-hover": "#e6e1d7",
    "--text-main": "#1f1d1a",
    "--text-secondary": "#4d4942",
    "--text-muted": "#605b52",
    "--text-inverse": "#fdfbf7",
    "--border-color": "#dcd6ca",
    "--border-strong": "#c3bcb0",
    "--border-accent": "color-mix(in srgb, #2b5f7e 46%, #dcd6ca)",
    // 青黛主色：克制沉静，压得住暖纸
    "--accent-main": "#2b5f7e",
    "--accent-bg": "rgba(43, 95, 126, 0.11)",
    "--accent-text": "#235370",
    "--selection-bg": "rgba(43, 95, 126, 0.22)",
    "--status-info": "#1d637d",
    "--status-info-bg": "rgba(29, 99, 125, 0.11)",
    "--status-info-border": "rgba(29, 99, 125, 0.26)",
    "--status-success": "#256d3d",
    "--status-success-bg": "rgba(37, 109, 61, 0.11)",
    "--status-success-border": "rgba(37, 109, 61, 0.26)",
    "--status-warning": "#8b5413",
    "--status-warning-bg": "rgba(139, 84, 19, 0.12)",
    "--status-warning-border": "rgba(139, 84, 19, 0.28)",
    "--status-danger": "#b4372d",
    "--status-danger-bg": "rgba(180, 55, 45, 0.10)",
    "--status-danger-border": "rgba(180, 55, 45, 0.26)",
    // 阴影基色跟着暖案台走：落在暖灰上的冷阴影会发青
    "--shadow-color": "#352f27",
    "--shadow-panel": "0 1px 2px rgba(53, 47, 39, 0.10), 0 18px 44px rgba(53, 47, 39, 0.14)",
    /* 同暗色：保留背后微弱纹理，给玻璃浮层留出可采结构 */
    "--overlay-bg": "rgba(53, 47, 39, 0.18)",
};

export const nbookColorways: Record<string, NbColorwayVars> = {
    "nbook-light": NBOOK_LIGHT,
    "nbook-dark": NBOOK_DARK,
};

export const nbookColorwayMeta: Record<string, ColorwayMeta> = {
    "nbook-light": {label: "宣纸白", appearance: "light"},
    "nbook-dark": {label: "纸墨夜", appearance: "dark"},
};
