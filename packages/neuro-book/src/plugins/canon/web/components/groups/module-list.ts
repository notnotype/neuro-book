/** 技能、物品栏、关系三个分页与组织的成员的一行（`ModuleList.vue`，docs/specs/canon/author-ui.md 输出 58、60）。 */

export type ModuleListShape = "skill" | "bag" | "rel" | "members";

/** 以条目为键的列表：名字是对象条目的链接，第二格是那个子字段（关系、职位），点它改这一项。 */
export const keyedShape = (shape: ModuleListShape): boolean => shape === "rel" || shape === "members";

export interface ModuleListRow {
    readonly id: string;
    /** 名字；`rel` 是对象条目的名字。 */
    readonly name: string;
    /** `skill` 的等级、`rel` 的关系、`members` 的职位；没有时为 null。 */
    readonly tag?: string | null;
    /** `skill` 的消耗。 */
    readonly cost?: string | null;
    /** 说明、备注。 */
    readonly note?: string | null;
    /** `bag` 的数量；未知为 null。 */
    readonly count?: number | null;
    /** `rel` 合并的态度语义档文字（输出 58）。 */
    readonly attitude?: string | null;
    /** `rel` 态度语义档尚未归纳。 */
    readonly attitudeNotReduced?: boolean;
    /** `rel` 的起因知识点 id 与名字。 */
    readonly causeId?: string | null;
    readonly causeName?: string | null;
    /** `rel` 的称呼。 */
    readonly appellation?: string | null;
}

/** 每种分页画哪个列表字段、各子字段放在一行的哪一格（`shared/components.ts` 的三个类型）。 */
export const MODULE_LISTS: Readonly<Record<ModuleListShape, {readonly list: string; readonly tag?: string; readonly cost?: string; readonly note?: string; readonly count?: string}>> = {
    skill: {list: "技能", tag: "等级", cost: "消耗", note: "说明"},
    bag: {list: "物品", note: "说明", count: "数量"},
    rel: {list: "关系", tag: "关系", note: "备注"},
    members: {list: "成员", tag: "职位"},
};

const textOf = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);

/** 列表字段的值折成一行行：名字取元素的 `label`（以条目为键的读取时已带上对象条目的名字），子字段按 `MODULE_LISTS`。 */
export function moduleListRows(
    shape: ModuleListShape,
    value: unknown,
    options?: {readonly refNames?: Readonly<Record<string, string>>; readonly notReducedElements?: readonly string[]},
): ModuleListRow[] {
    const slots = MODULE_LISTS[shape];
    const notReduced = new Set(options?.notReducedElements ?? []);
    return (Array.isArray(value) ? value : []).map((item) => {
        const element = item as Record<string, unknown>;
        const id = String(element.id ?? "");
        const count = slots.count === undefined ? undefined : element[slots.count];
        const causeId = shape === "rel" ? textOf(element["起因"]) : null;
        return {
            id,
            name: typeof element.label === "string" && element.label !== "" ? element.label : (options?.refNames?.[id] ?? ""),
            ...(slots.tag === undefined ? {} : {tag: textOf(element[slots.tag])}),
            ...(slots.cost === undefined ? {} : {cost: textOf(element[slots.cost])}),
            ...(slots.note === undefined ? {} : {note: textOf(element[slots.note])}),
            ...(slots.count === undefined ? {} : {count: typeof count === "number" ? count : null}),
            ...(shape === "rel" ? {
                attitude: textOf(element["态度"]),
                attitudeNotReduced: notReduced.has(id),
                causeId,
                causeName: causeId === null ? null : (options?.refNames?.[causeId] ?? causeId),
                appellation: textOf(element["称呼"]),
            } : {}),
        };
    });
}
