/**
 * 读出条目目录（`entry-catalog.ts`）：条目表与剧情变更各翻到最后一页。只在 `wanted` 时读，读到过的留着（`useKeptRead`），
 * 界面停放回来时先画旧的。同一个窗口里左栏与图鉴墙读的是读取层里的同一份，不会翻两遍。
 */

import {computed, watch} from "vue";
import type {ComputedRef} from "vue";

import type {ListMethod} from "../shared/reads";
import {buildCatalog} from "./entry-catalog";
import type {CatalogItem} from "./entry-catalog";
import {volumeSets} from "./components/entry-page/timeline-band";
import {defaultPosition} from "./positions";
import type {ChapterRef} from "./positions";
import {useKeptRead, useWorldList, useWorldRead} from "./use-reads";
import type {CanonWorld} from "./world";

/** 一页读这么多条，远程一页的上限。 */
const PAGE = 500;

export interface EntryCatalog {
    /** 条目表读全了才有；变更还没读完时先给条目，次数是 0（`counted` 为假）。 */
    readonly items: ComputedRef<readonly CatalogItem[] | null>;
    readonly counted: ComputedRef<boolean>;
    readonly failed: ComputedRef<boolean>;
    readonly chapters: ComputedRef<readonly ChapterRef[]>;
    readonly volumes: ComputedRef<ReturnType<typeof volumeSets>>;
}

/** `counting` 为假时只读条目表：不用“变过几次”“在哪几卷”的地方（总数、简介）不翻整本书的剧情变更。 */
export function useEntryCatalog(world: CanonWorld, wanted: () => boolean, hiddenKinds: readonly string[], counting: () => boolean = () => true): EntryCatalog {
    const chaptersLive = useWorldRead(world, "chapters", () => (wanted() ? {} : null));
    const chaptersRead = useKeptRead(() => chaptersLive.value);
    const chapters = computed<readonly ChapterRef[]>(() => chaptersRead.value?.data?.items ?? []);
    const groups = computed(() => chaptersRead.value?.data?.groups ?? []);

    const whole = <M extends ListMethod>(list: ReturnType<typeof useWorldList<M>>) => {
        watch(() => list.state.value, (state) => {
            if (state !== null && state.more && !state.loading && state.error === null) void list.more();
        }, {immediate: true});
        return useKeptRead(() => list.state.value);
    };
    const entries = whole(useWorldList(world, "entries", () => (wanted() && chaptersRead.value?.data !== undefined ? {position: defaultPosition(chapters.value)} : null), PAGE));
    const changes = whole(useWorldList(world, "changes", () => (wanted() && counting() ? {filter: {order: "asc" as const}} : null), PAGE));

    const counted = computed(() => changes.value?.data !== undefined && !changes.value.more);
    /** 翻页途中先不给：列表一截一截地长出来，数与分组跟着跳。读全过一次以后重读时照旧画。 */
    let last: readonly CatalogItem[] | null = null;
    const items = computed(() => {
        const read = entries.value;
        if (read === null || read.data === undefined || read.more) return last;
        last = buildCatalog({entries: read.items, changes: counted.value ? changes.value!.items : [], chapters: chapters.value, groups: groups.value, hiddenKinds});
        return last;
    });
    return {
        items,
        counted,
        failed: computed(() => items.value === null && ((chaptersRead.value?.error ?? null) !== null || (entries.value?.error ?? null) !== null)),
        chapters,
        volumes: computed(() => volumeSets(groups.value)),
    };
}
