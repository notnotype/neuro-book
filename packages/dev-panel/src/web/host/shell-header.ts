import type {ComputedRef, InjectionKey, Ref} from "vue";
import type {InboxArtifact} from "./inbox.js";
import type {Appearance, SidebarMode} from "./prefs.js";
import type {LabPoolMeta, OverviewWork, SwarmLifecyclePhase, SwarmSummary} from "./types.js";
import type {ShellNotice, StatusLine} from "../parts/ShellStatus.vue";

/** 总控台向主浮岛 44px 岛头同步的当前蜂群状态。 */
export type SwarmIslandBridge = {
    workId: string;
    title: string;
    lifecyclePhase: SwarmLifecyclePhase;
    needsOwnerCount: number;
};

export type ShellCrumb = {label: string; href?: string};

/**
 * 面板外壳向各页面（含产物画布页与蜂群总控台）开放的统一顶栏与搜索能力。
 */
export type ShellHeaderContext = {
    narrow: ComputedRef<boolean>;
    navFolded: ComputedRef<boolean>;
    sidebarMode: ComputedRef<SidebarMode>;
    openDrawer: () => void;
    expandNav: () => void;
    /** 岛头在不在、画不画面包屑：窄屏与画布页没有，页面自己画。 */
    crumbsInHeader: ComputedRef<boolean>;
    /**
     * 把这一页的面包屑交给岛头。`owner` 是页面实例自己的标记：换页时新页面先登记、旧页面后卸载，
     * 按标记清除才不会把新页面的面包屑一起清掉。
     */
    registerCrumbs: (owner: symbol, crumbs: readonly ShellCrumb[] | null) => void;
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
    /** 在亮与暗之间切换。 */
    toggleAppearance: () => void;
    /** 当前等待拍板的产物列表（与首页收件箱共用一份 `/api/overview` 数据）。 */
    inboxArtifacts: ComputedRef<InboxArtifact[]>;
    /** 当前全仓全部蜂群摘要列表（供多蜂群快速切换器消费）。 */
    swarms: ComputedRef<SwarmSummary[]>;
    /** 当前全仓 Work 概览列表（供 `/now` 与 `/swarm/:workId` 解析标题而无需重复拉取 `/api/overview`）。 */
    overviewWorks?: ComputedRef<readonly OverviewWork[] | null>;
    /** 主浮岛唯一 44px 岛头中部页面级控制挂载槽（桌面宽屏非 null，窄屏为 null）。 */
    headerPortalTarget?: ComputedRef<HTMLElement | null>;
    /** 蜂群总控台挂载期间注册到主岛 44px 岛头的实时桥接状态。 */
    registerSwarmBridge: (bridge: SwarmIslandBridge | null) => void;
};

export const SHELL_HEADER_KEY: InjectionKey<ShellHeaderContext> = Symbol("nbdev-shell-header");
