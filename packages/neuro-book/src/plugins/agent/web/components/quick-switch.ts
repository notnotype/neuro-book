/**
 * 对话头高频 Bot 小头像快切的纯函数挑选逻辑（`BotQuickSwitch.vue` 与单测共用）：
 * - 窄栏（≤ collapseAt，缺省 340px）返回 0，自动收起其余快切头像仅留当前名牌与未读点；
 * - 中宽（341–439px）最多露 3 位高频搭子（含当前 Bot），宽栏（≥ 440px）最多露 4 位；
 * - 联系人数组由宿主按 `orderContacts`（置顶 → 最近活跃 → 新建）排好，这里只截前 N 位并保证当前 Bot 计入集合。
 */

export interface QuickSwitchContact {
    readonly key: string;
    readonly name: string;
    readonly avatar?: string;
    readonly activity: "idle" | "running" | "waiting";
    readonly unread: number | null;
    readonly othersUnread?: boolean;
    readonly status?: {readonly kind: "waiting" | "running"; readonly text: string} | null;
}

export const QUICK_SWITCH_COLLAPSE_PX = 340;
export const QUICK_SWITCH_FOUR_MIN_PX = 400;
export const QUICK_SWITCH_DEFAULT_MAX = 4;

/** 根据所在面板头宽度算最多露几位高频 Bot（含当前 Bot 计入总量）；返回 0 表示窄栏收起快切条。 */
export function quickSwitchMaxVisible(width: number | null, options: {readonly collapseAt?: number; readonly maxVisible?: number} = {}): number {
    const collapseAt = options.collapseAt ?? QUICK_SWITCH_COLLAPSE_PX;
    const cap = Math.max(1, Math.min(4, options.maxVisible ?? QUICK_SWITCH_DEFAULT_MAX));
    if (width === null) return cap;
    if (width <= collapseAt) return 0;
    if (width < QUICK_SWITCH_FOUR_MIN_PX) return Math.min(3, cap);
    return cap;
}

/**
 * 选出要在对话头快切条里展示的高频/最近活跃 Bot：
 * - 只有 0 或 1 位搭子时无需快切条，返回空数组；
 * - `includeCurrent: true` 时返回最多 `totalLimit` 位（保证当前对话 Bot 在内）；
 * - `includeCurrent: false` 时与当前名牌并排，不重复画当前 Bot 的头像，返回除当前 Bot 外的最多 `totalLimit - 1` 位。
 */
export function pickQuickSwitchContacts<T extends QuickSwitchContact>(
    contacts: readonly T[],
    currentKey: string | null,
    totalLimit: number,
    options: {readonly includeCurrent?: boolean} = {},
): T[] {
    if (totalLimit <= 0 || contacts.length <= 1) return [];
    const includeCurrent = options.includeCurrent ?? true;
    const clampedLimit = Math.min(totalLimit, contacts.length);
    const top = contacts.slice(0, clampedLimit);
    if (currentKey !== null && !top.some((item) => item.key === currentKey)) {
        const current = contacts.find((item) => item.key === currentKey);
        if (current !== undefined && top.length > 0) {
            top[top.length - 1] = current;
        }
    }
    return includeCurrent ? top : top.filter((item) => item.key !== currentKey);
}
