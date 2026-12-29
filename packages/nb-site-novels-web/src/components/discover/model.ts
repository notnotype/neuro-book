/** 首页与搜索页的列表零件共用的取值与类型：排序、筛选的“全部”占位与条件芯片。 */
import {AI_DISCLOSURES, SERIAL_STATUSES, type AiDisclosure, type SerialStatus} from "@notnotype/nb-site-novels-contract/constants";
import type {DiscoverChip as ShellDiscoverChip} from "@notnotype/nb-site-shell/discover";

import type {NovelsTextKey} from "../../text";

export const DISCOVER_SORTS = ["updated", "newest", "words"] as const;
export type DiscoverSort = (typeof DISCOVER_SORTS)[number];
export const DEFAULT_SORT: DiscoverSort = "updated";
export const SORT_TEXT_KEY = {
    updated: "library.sortUpdated",
    newest: "library.sortNewest",
    words: "library.sortWords",
} as const satisfies Record<DiscoverSort, NovelsTextKey>;

/** `ChoiceGroup` 筛选项里的“全部”占位值，与空值（未筛选）在组件层区分。 */
export const ALL_FILTER_VALUE = "__all__";

export type DiscoverChipId = "tag" | "serial" | "ai" | "sort";

export type DiscoverChip = ShellDiscoverChip<DiscoverChipId>;

export const isDiscoverSort = (value: unknown): value is DiscoverSort => DISCOVER_SORTS.some((sort) => sort === value);
export const isSerialStatus = (value: unknown): value is SerialStatus => SERIAL_STATUSES.some((status) => status === value);
export const isAiDisclosure = (value: unknown): value is AiDisclosure => AI_DISCLOSURES.some((ai) => ai === value);
