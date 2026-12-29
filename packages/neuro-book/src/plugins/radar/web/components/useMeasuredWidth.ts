import {onBeforeUnmount, ref, watch, type Ref} from "vue";

/**
 * 图表画布的实测宽度。SVG 按真实像素画，坐标文字才不会随容器一起放大或缩小；
 * 量不到（未挂载、测试环境没有布局）时用 `fallback`。
 */
export function useMeasuredWidth(el: Ref<HTMLElement | null>, fallback: number): Ref<number> {
    const width = ref(fallback);
    let observer: ResizeObserver | null = null;
    const apply = (next: number): void => {
        if (next > 0) width.value = Math.round(next);
    };
    watch(el, (node) => {
        observer?.disconnect();
        observer = null;
        if (node === null) return;
        apply(node.getBoundingClientRect().width);
        if (typeof ResizeObserver === "undefined") return;
        observer = new ResizeObserver((entries) => apply(entries[0]?.contentRect.width ?? 0));
        observer.observe(node);
    }, {flush: "post", immediate: true});
    onBeforeUnmount(() => observer?.disconnect());
    return width;
}
