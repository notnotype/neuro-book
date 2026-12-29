import type {ComputedRef, InjectionKey, Ref} from "vue";
import type {InboxArtifact} from "./inbox.js";
import type {Appearance} from "./prefs.js";
import type {LabPoolMeta} from "./types.js";
import type {ShellNotice, StatusLine} from "../parts/ShellStatus.vue";

/**
 * 面板外壳向专注画布页（目前为产物页）开放的顶栏能力。
 * 产物页隐藏外壳默认顶栏，把展开左栏、全局搜索、待处理通知、系统状态与“代码已更新”、明暗切换
 * 收成图标并入同一条 ≤48px 的顶栏里，同时提供待审板清单供顶栏标题旁快速切换。
 * 首页、Work 页与会话页照旧使用外壳默认顶栏。
 */
export type ShellHeaderContext = {
    narrow: ComputedRef<boolean>;
    navFolded: ComputedRef<boolean>;
    openDrawer: () => void;
    expandNav: () => void;
    query: Ref<string>;
    submitSearch: () => void;
    attention: ComputedRef<number>;
    statusLines: ComputedRef<StatusLine[]>;
    notices: ComputedRef<ShellNotice[]>;
    labPool: ComputedRef<LabPoolMeta | null>;
    labSleeping: Ref<boolean>;
    sleepLabPool: () => void;
    appearance: Ref<Appearance>;
    appearanceLabel: ComputedRef<string>;
    cycleAppearance: () => void;
    /** 当前等待拍板的产物列表（与首页收件箱共用一份 `/api/overview` 数据）。 */
    inboxArtifacts: ComputedRef<InboxArtifact[]>;
    /** 专注画布页激活时，外壳收到 `/` 或 `Ctrl+K` 递增此计数，由画布顶栏展开搜索浮层并聚焦输入框。 */
    searchShortcutTick: Ref<number>;
};

export const SHELL_HEADER_KEY: InjectionKey<ShellHeaderContext> = Symbol("nbdev-shell-header");
