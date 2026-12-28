/**
 * 设置窗口标题区的通道（docs/specs/settings/settings-window.md 输出 3、13、19）：窗口 `provide`，页面里的 `SettingsPageActions`
 * 与 `SettingsPageList` 经它与标题区说话。不是公开接口，只给 `src/ui/settings/` 的组件与窗口自己用；页面作者用的是
 * 那两个组件与 `SettingsPageContext`。
 *
 * 通道交给页面的有五样：
 * - 页面级操作的挂载点（`actionsTarget`）：标题区右侧的一个元素，操作 Teleport 到它里面。
 * - 这一层能不能写（`writable`）：操作整体据此停用。
 * - 标题替换（`claim`）：页面里打开了下一级时，标题区换成“‹ 页面标题”返回与下一级的标题。
 * - 标题区右侧的提示文字（`claimNote`）：设置文件视图在保存被拒时把“未保存：第 N 行第 M 列：原因”写到那里。
 * - 动态选项的名字（`optionLabel`）：设置行写“《书名》用 X”“默认是 X”时用，免得把内部 id 写给用户看。
 *
 * 时序：标题区与页面是同一次渲染里的前后两个子树，标题区的元素要等这一次挂载结束才拿得到（模板引用挂载后才设）。
 * 所以 `actionsTarget` 一开始是 null，页面先在原位渲染，目标一到就移过去，两步在同一个渲染周期里完成、不会被画出来。
 * 页面不需要也不应该等目标。
 */

import {computed, inject, shallowRef} from "vue";
import type {InjectionKey, Ref, ShallowRef} from "vue";

import type {SettingOptionLabel} from "./setting-text";

/** 页面登记的标题替换：`title` 画在标题区，`back` 是点“‹ 页面标题”时的动作（由页面决定怎样回到上一级）。 */
export interface SettingsTitleClaim {
    readonly title: string;
    readonly back: () => void;
}

/** 页内子视图条目（如“谁来做”“保护与压缩”）：由设置窗口汇总，交给主页面放在左栏或页内入口。 */
export interface SettingsSubViewItem {
    readonly id: string;
    readonly label: string;
    readonly icon: string;
    readonly alert?: string | null;
    readonly summary?: string | null;
}

/**
 * 复合设置页（如“服务商与模型”）的子视图协调通道：
 * - `mode: "rail"`（方案 A）：子视图并列在主页面的左栏名单里，窗口把活动子视图 Teleport 到 `subViewTarget`，左栏始终不动。
 * - `mode: "drill"`（方案 B）：主页面展示带现状摘要的入口卡，点进去进到下一层并在标题左端显示返回按钮。
 */
export interface SettingsSubViewChannel {
    readonly mode: "rail" | "drill";
    readonly active: Readonly<Ref<string>>;
    readonly items: Readonly<Ref<ReadonlyArray<SettingsSubViewItem>>>;
    select(id: string): void;
    readonly subViewTarget: Readonly<ShallowRef<HTMLElement | null>>;
    attachSubViewTarget(element: HTMLElement): () => void;
}

export interface SettingsPageChrome {
    /** 页面级操作 Teleport 的目标；标题区还没挂载或已卸载时为 null。 */
    readonly actionsTarget: Readonly<ShallowRef<HTMLElement | null>>;
    /** 这一层能不能写（输出 13）。 */
    readonly writable: Readonly<Ref<boolean>>;
    /** 当前生效的标题替换；没有为 null。 */
    readonly titleClaim: Readonly<ShallowRef<SettingsTitleClaim | null>>;
    /**
     * 标题区挂载时登记它的操作挂载点，返回注销函数。注销只在目标还是自己的时候清掉：同一个窗口里标题区换了一份
     * （column 与 fill 两种页面各有一份）时，旧的卸载不会清掉新的。
     */
    attachActions(element: HTMLElement): () => void;
    /**
     * 登记标题替换，返回只撤销这一次登记的函数。后登记的盖过先登记的；撤销时只有自己还是当前登记才清，所以后来的登记
     * 已经撤销、或先后两次登记交错撤销时，旧的撤销不会误清别人的。页面在登记它的位置卸载时必须调用返回的函数。
     */
    claim(claim: SettingsTitleClaim): () => void;
    /** 设置文件视图登记的标题区右侧提示（已按显示语言写好）；没有为 null。 */
    readonly note: Readonly<Ref<string | null>>;
    /** 登记（或换掉）提示，返回只撤销这一次登记的函数；撤销与 `claim` 同一个规矩：只有自己还是当前登记才清。 */
    claimNote(note: string): () => void;
    /** 换到这本书，并指出这一项（行里的“《书名》用 X”）；没有打开作品时为 null。 */
    readonly showProject: ((key: string) => void) | null;
    /** 动态选项里一个值的名字（`setting-text.ts`）；窗口没给时为 null。 */
    readonly optionLabel: SettingOptionLabel | null;
    /** 分区级提醒说明（sectionId → 读屏文字）：供页内导航入口显示红点，离开当前页或关窗口时清零。 */
    readonly sectionAlerts: Readonly<Ref<ReadonlyMap<string, string>>>;
    /** 登记或清除某个分区的提醒说明（`null` 表示清除）。 */
    setSectionAlert(sectionId: string, label: string | null): void;
    /** 清除全部已登记的分区提醒（离开当前页或关闭设置窗口时调用）。 */
    clearSectionAlerts(): void;
    /** 分区级现状摘要（sectionId → 简短现状，如主力模型名）：供钻入式入口卡展示。 */
    readonly sectionSummaries: Readonly<Ref<ReadonlyMap<string, string>>>;
    /** 登记或清除某个分区的现状摘要（`null` 表示清除）。 */
    setSectionSummary(sectionId: string, summary: string | null): void;
    /** 清除全部已登记的分区现状摘要。 */
    clearSectionSummaries(): void;
    /** 当前页的子视图协调通道；普通页为 null。 */
    readonly subView: Readonly<ShallowRef<SettingsSubViewChannel | null>>;
    /** 由设置窗口设置或清除当前页的子视图协调通道。 */
    setSubView(channel: SettingsSubViewChannel | null): void;
}

export const SETTINGS_PAGE_CHROME: InjectionKey<SettingsPageChrome> = Symbol("nbook.settings.page-chrome");

/**
 * 叠在一页里的一个分区用的通道：操作画在这个分区自己的标题右边；它打开下一级、替换了标题时（`leading` 为真）整页只剩它，
 * 操作改画到窗口的标题区。`claimed` 在它登记、撤销标题替换时调用，窗口据此收起同页别的分区。其余都交给窗口那一份。
 */
export function createPartChrome(window: SettingsPageChrome, leading: () => boolean, claimed: (value: boolean) => void): SettingsPageChrome {
    const own = shallowRef<HTMLElement | null>(null);
    let current: symbol | null = null;
    return {
        actionsTarget: computed(() => (leading() ? window.actionsTarget.value : own.value)),
        writable: window.writable,
        titleClaim: window.titleClaim,
        note: window.note,
        claimNote: (note) => window.claimNote(note),
        showProject: window.showProject,
        optionLabel: window.optionLabel,
        sectionAlerts: window.sectionAlerts,
        setSectionAlert: (sectionId, label) => window.setSectionAlert(sectionId, label),
        clearSectionAlerts: () => window.clearSectionAlerts(),
        sectionSummaries: window.sectionSummaries,
        setSectionSummary: (sectionId, summary) => window.setSectionSummary(sectionId, summary),
        clearSectionSummaries: () => window.clearSectionSummaries(),
        subView: window.subView,
        setSubView: (channel) => window.setSubView(channel),
        attachActions: (element) => {
            own.value = element;
            return () => {
                if (own.value === element) own.value = null;
            };
        },
        claim: (claim) => {
            const undo = window.claim(claim);
            const mine = Symbol("claim");
            current = mine;
            claimed(true);
            return () => {
                undo();
                if (current !== mine) return;
                current = null;
                claimed(false);
            };
        },
    };
}

/** 窗口为自己创建一份通道；`writable` 是窗口模型当前标签那一层能不能写。 */
export function createPageChrome(writable: Readonly<Ref<boolean>>, showProject: ((key: string) => void) | null = null, optionLabel: SettingOptionLabel | null = null): SettingsPageChrome {
    const actionsTarget = shallowRef<HTMLElement | null>(null);
    const titleClaim = shallowRef<SettingsTitleClaim | null>(null);
    const note = shallowRef<{readonly text: string} | null>(null);
    const sectionAlerts = shallowRef<ReadonlyMap<string, string>>(new Map());
    const sectionSummaries = shallowRef<ReadonlyMap<string, string>>(new Map());
    const subView = shallowRef<SettingsSubViewChannel | null>(null);
    return {
        actionsTarget,
        writable,
        titleClaim,
        showProject,
        optionLabel,
        sectionAlerts,
        setSectionAlert: (sectionId, label) => {
            const current = sectionAlerts.value.get(sectionId);
            if (label === null) {
                if (current === undefined) return;
                const next = new Map(sectionAlerts.value);
                next.delete(sectionId);
                sectionAlerts.value = next;
                return;
            }
            if (current === label) return;
            const next = new Map(sectionAlerts.value);
            next.set(sectionId, label);
            sectionAlerts.value = next;
        },
        clearSectionAlerts: () => {
            if (sectionAlerts.value.size > 0) sectionAlerts.value = new Map();
        },
        sectionSummaries,
        setSectionSummary: (sectionId, summary) => {
            const current = sectionSummaries.value.get(sectionId);
            if (summary === null) {
                if (current === undefined) return;
                const next = new Map(sectionSummaries.value);
                next.delete(sectionId);
                sectionSummaries.value = next;
                return;
            }
            if (current === summary) return;
            const next = new Map(sectionSummaries.value);
            next.set(sectionId, summary);
            sectionSummaries.value = next;
        },
        clearSectionSummaries: () => {
            if (sectionSummaries.value.size > 0) sectionSummaries.value = new Map();
        },
        subView,
        setSubView: (channel) => {
            subView.value = channel;
        },
        note: computed(() => note.value?.text ?? null),
        claimNote: (text) => {
            // 同 `claim`：按对象身份认，文字相同的两次登记也不会混。
            const mine = {text};
            note.value = mine;
            return () => {
                if (note.value === mine) note.value = null;
            };
        },
        attachActions: (element) => {
            actionsTarget.value = element;
            return () => {
                if (actionsTarget.value === element) actionsTarget.value = null;
            };
        },
        claim: (claim) => {
            // 登记各用一个新对象，撤销按对象身份认：两次登记的内容相同也不会混。
            const mine: SettingsTitleClaim = {title: claim.title, back: claim.back};
            titleClaim.value = mine;
            return () => {
                if (titleClaim.value === mine) titleClaim.value = null;
            };
        },
    };
}

/**
 * 看着一本书、而整个分区只有共用的一份时，窗口交给页面里 `SettingsGroup` 的说明（“所有作品共用”）：画在每组自己的标题右边，
 * 同列表分区。没有带标题的组来接时，窗口自己在分区上面写一行。
 */
export interface SettingsSharedNote {
    /** 已按显示语言写好；不用写时为 null。 */
    readonly text: Readonly<Ref<string | null>>;
    /** 带标题的组挂载时登记，返回注销函数。 */
    take(): () => void;
}

export const SETTINGS_SHARED_NOTE: InjectionKey<SettingsSharedNote> = Symbol("nbook.settings.shared-note");

/** 页面里取窗口的通道；不在窗口里（例如 Lab 单独渲染一个组件）为 null，组件按没有通道的方式工作。 */
export function usePageChrome(): SettingsPageChrome | null {
    return inject(SETTINGS_PAGE_CHROME, null);
}
