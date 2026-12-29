/**
 * 人物卡记录（抽屉与主区宽表共用）的知情状态单行筛选选项与按状态条数查询。
 *
 * `FilterBar` 开启 `hide-empty` 时，条数为 0 且未选中的状态会自动收起；加载中 `count` 为 `undefined` 时先保留选项，
 * 避免切换人物或刚打开页签时筛选条空白闪烁。
 */
import {computed, type ComputedRef} from "vue";

import {useStoryQuery} from "./query";

export type KnowledgeFilterState = "knows" | "believes" | "suspects" | "heard" | "unaware";

export interface KnowledgeStateOption {
    value: "" | KnowledgeFilterState;
    label: string;
    iconClass: string;
    count?: number;
}

export const KNOWLEDGE_STATE_SPECS: ReadonlyArray<{value: KnowledgeFilterState; label: string; iconClass: string}> = [
    {value: "knows", label: "知道", iconClass: "i-lucide-circle-check"},
    {value: "believes", label: "认为", iconClass: "i-lucide-message-circle"},
    {value: "suspects", label: "怀疑", iconClass: "i-lucide-circle-help"},
    {value: "heard", label: "听说", iconClass: "i-lucide-ear"},
    {value: "unaware", label: "不知道", iconClass: "i-lucide-eye-off"},
];

export type KnowledgeStateCounts = {
    all?: number;
} & Partial<Record<KnowledgeFilterState, number>>;

/** 拼出知情状态单行筛选的 6 项选项（含“全部”与各状态线条图标、等宽计数）。 */
export function buildKnowledgeStateOptions(counts: KnowledgeStateCounts): KnowledgeStateOption[] {
    return [
        {value: "", label: "全部", iconClass: "i-lucide-layers", ...(counts.all !== undefined ? {count: counts.all} : {})},
        ...KNOWLEDGE_STATE_SPECS.map(spec => {
            const count = counts[spec.value];
            return {
                value: spec.value,
                label: spec.label,
                iconClass: spec.iconClass,
                ...(count !== undefined ? {count} : {}),
            };
        }),
    ];
}

/**
 * 为抽屉人物卡或主区记录表按需查询各知情态的条数（`limit: 1`），供 `FilterBar` 显示计数并隐藏 0 条状态。
 * `active()` 为假时不发任何请求。
 */
export function useKnowledgeStateOptions(input: {
    active: () => boolean;
    entity: () => string;
    query: () => string;
    allTotal: () => number | undefined;
}): ComputedRef<KnowledgeStateOption[]> {
    const trimmed = () => input.query().trim();
    const allFiltered = useStoryQuery("entity.knowledge", () => {
        const text = trimmed();
        return input.active() && text ? {entity: input.entity(), limit: 1, query: text} : null;
    });
    const perState = KNOWLEDGE_STATE_SPECS.map(spec => ({
        state: spec.value,
        query: useStoryQuery("entity.knowledge", () => {
            if (!input.active()) return null;
            const text = trimmed();
            return {entity: input.entity(), state: spec.value, limit: 1, ...(text ? {query: text} : {})};
        }),
    }));

    return computed(() => {
        const counts: KnowledgeStateCounts = {
            all: trimmed() ? allFiltered.data.value?.total : input.allTotal(),
        };
        for (const entry of perState) {
            const total = entry.query.data.value?.total;
            if (total !== undefined) counts[entry.state] = total;
        }
        return buildKnowledgeStateOptions(counts);
    });
}
