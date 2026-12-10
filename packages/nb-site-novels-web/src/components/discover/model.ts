/** 首页与搜索页的列表零件共用的取值与类型：排序、筛选的“全部”占位与条件芯片。 */
import {AI_DISCLOSURES, SERIAL_STATUSES, type AiDisclosure, type SerialStatus} from "@notnotype/nb-site-novels-contract/constants";

import type {NovelsTextKey} from "../../text";

export const DISCOVER_SORTS = ["updated", "newest", "words"] as const;
export type DiscoverSort = (typeof DISCOVER_SORTS)[number];
export const DEFAULT_SORT: DiscoverSort = "updated";
export const SORT_TEXT_KEY = {
    updated: "library.sortUpdated",
    newest: "library.sortNewest",
    words: "library.sortWords",
} as const satisfies Record<DiscoverSort, NovelsTextKey>;

/** `SegmentedControl` 的值不能是 null 之外的空缺，“全部”用这个占位值表达。 */
export const ALL_FILTER_VALUE = "__all__";

export type DiscoverChipId = "q" | "tag" | "serial" | "ai" | "sort";

export interface DiscoverChip {
    readonly id: DiscoverChipId;
    readonly label: string;
    /** 读屏名称：说清移除的是哪一项。 */
    readonly removeLabel: string;
}

export const isDiscoverSort = (value: unknown): value is DiscoverSort => DISCOVER_SORTS.some((sort) => sort === value);
export const isSerialStatus = (value: unknown): value is SerialStatus => SERIAL_STATUSES.some((status) => status === value);
export const isAiDisclosure = (value: unknown): value is AiDisclosure => AI_DISCLOSURES.some((ai) => ai === value);
