/** 图鉴墙排成什么样（同目录 `GalleryPage.md`）：哪两份上展签、各类一段、按什么先后。纯函数。 */

import {catalogKinds, matchCatalog, NO_FILTER} from "../../entry-catalog";
import type {CatalogItem} from "../../entry-catalog";

export type GallerySort = "changes" | "latest" | "name";

export interface GalleryLook {
    /** null 是全部。 */
    readonly kind: string | null;
    readonly foreshadowed: boolean;
    readonly sort: GallerySort;
}

export const GALLERY_LOOK: GalleryLook = {kind: null, foreshadowed: false, sort: "changes"};

export interface GallerySection {
    readonly kind: string;
    readonly items: readonly CatalogItem[];
}

export interface GalleryLayout {
    /** 展签上的两份：牵涉它们的剧情最多；只在看全部、不筛时有，凑不齐两份就没有。 */
    readonly featured: readonly CatalogItem[];
    readonly sections: readonly GallerySection[];
}

const FEATURED = 2;

export function galleryLayout(items: readonly CatalogItem[], look: GalleryLook, registered: readonly string[], order: ReadonlyMap<string, number>, foreshadows: ReadonlyMap<string, number> | null, locale?: string): GalleryLayout {
    const shown = matchCatalog(items, "", {...NO_FILTER, kind: look.kind, foreshadowed: look.foreshadowed}, foreshadows);
    const chapterOf = (item: CatalogItem): number => (item.latest === null ? -1 : (order.get(item.latest) ?? -1));
    const names = new Intl.Collator(locale, {numeric: true});
    const compare: Record<GallerySort, (a: CatalogItem, b: CatalogItem) => number> = {
        changes: (a, b) => b.changes - a.changes,
        latest: (a, b) => chapterOf(b) - chapterOf(a) || b.changes - a.changes,
        name: (a, b) => names.compare(a.name, b.name),
    };
    // 排序是稳定的：同样多的照条目表原来的先后。
    const sorted = [...shown].sort(compare[look.sort]);
    const top = look.kind === null && !look.foreshadowed ? [...shown].filter((item) => item.changes > 0).sort(compare.changes).slice(0, FEATURED) : [];
    const featured = top.length === FEATURED && shown.length > FEATURED ? top : [];
    const rest = sorted.filter((item) => !featured.includes(item));
    return {featured, sections: catalogKinds(rest, registered).map(({kind}) => ({kind, items: rest.filter((item) => item.kind === kind)}))};
}
