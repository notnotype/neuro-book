import {onBeforeUnmount, ref, type Ref} from "vue";

/** 与顶栏、版心的窄屏断点一致（`layouts/SiteLayout.vue`、`@notnotype/nb-site-shell` 的 `SiteTopBar`）。 */
const NARROW_QUERY = "(max-width: 720px)";

/** 视口是否在窄屏断点内：窄屏的筛选用抽屉、书目的标签收到两个。没有 `matchMedia` 的环境按宽屏。 */
export function useNarrowViewport(): Readonly<Ref<boolean>> {
    const narrow = ref(false);
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return narrow;
    const query = window.matchMedia(NARROW_QUERY);
    narrow.value = query.matches;
    const onChange = (event: MediaQueryListEvent): void => {
        narrow.value = event.matches;
    };
    query.addEventListener("change", onChange);
    onBeforeUnmount(() => query.removeEventListener("change", onChange));
    return narrow;
}
