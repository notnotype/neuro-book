import type {ComputedRef, InjectionKey, Ref} from "vue";
import type {InboxArtifact} from "./inbox.js";
import type {Appearance, SidebarMode} from "./prefs.js";
import type {LabPoolMeta, SwarmLifecyclePhase, SwarmSummary} from "./types.js";
import type {ShellNotice, StatusLine} from "../parts/ShellStatus.vue";

/** 总控台向主浮岛 44px 岛头同步的当前蜂群状态与顶栏动作（零双层顶栏）。 */
export type SwarmIslandBridge = {
    workId: string;
    title: string;
    lifecyclePhase: SwarmLifecyclePhase;
    needsOwnerCount: number;
    canWrite: boolean;
    writeDisabledReason: string | null;
    onOpenInject: () => void;
};

/**
 * 面板外壳向各页面（含产物画布页与蜂群总控台）开放的统一顶栏与搜索能力。
 */
export type ShellHeaderContext = {
    narrow: ComputedRef<boolean>;
    navFolded: ComputedRef<boolean>;
    sidebarMode: ComputedRef<SidebarMode>;
    openDrawer: () => void;
    expandNav: () => void;
    toggleSidebar: () => void;
    openGlobalSearch: (initialQuery?: string) => void;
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
    /** 当前全仓全部蜂群摘要列表（供多蜂群快速切换器消费）。 */
    swarms: ComputedRef<SwarmSummary[]>;
    /** 专注画布页激活时，外壳收到 `/` 或 `Ctrl+K` 递增此计数。 */
    searchShortcutTick: Ref<number>;
    /** 蜂群总控台挂载期间注册到主岛 44px 岛头的实时桥接状态。 */
    registerSwarmBridge: (bridge: SwarmIslandBridge | null) => void;
};

export const SHELL_HEADER_KEY: InjectionKey<ShellHeaderContext> = Symbol("nbdev-shell-header");
