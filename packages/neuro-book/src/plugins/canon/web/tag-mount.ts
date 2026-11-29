/**
 * 把插件的标签组件挂进一个不归 Vue 管的元素（富文本小块的节点视图）：带宿主的 `appContext`（插件组件里的 `useCanonText`、主题这类
 * 注入照常可用），外面包一层出错兜底——组件渲染抛错时不挂它、交回失败，由小块改画“没有界面”（tags.md、author-ui.md 输出 48），
 * 不影响整个编辑器。
 *
 * 同一个元素再挂一次是更新属性（Vue 按同一棵树打补丁）；不用时 `unmount`，节点视图的 `destroy` 必须调它，否则组件实例留在内存里。
 */

import {defineComponent, h, onErrorCaptured, render, shallowRef} from "vue";
import type {AppContext, Component, PropType} from "vue";

import type {TagViewProps} from "./tag-kit";

/**
 * 出错兜底：插件组件渲染抛错以后不再画它，画 `fallback`（阅读视图写描述）或什么都不画（小块由节点视图改画），并调 `onFailed`。
 * 阅读视图直接把它当组件用。
 */
export const TagViewGuard = defineComponent({
    props: {
        view: {type: Object as PropType<Component>, required: true},
        viewProps: {type: Object as PropType<TagViewProps>, required: true},
        fallback: {type: String, default: null},
        onFailed: {type: Function as PropType<(reason: string) => void>, default: null},
    },
    setup(props) {
        const failed = shallowRef(false);
        onErrorCaptured((error) => {
            failed.value = true;
            props.onFailed?.(error instanceof Error ? error.message : String(error));
            // 不再往上传：插件组件的错误到此为止。
            return false;
        });
        return () => (failed.value ? props.fallback : h(props.view, props.viewProps));
    },
});

/** 一个挂载点：`show` 挂上或更新，`unmount` 卸下。 */
export interface TagMount {
    show(view: Component, props: TagViewProps, onFailed: (reason: string) => void): void;
    unmount(): void;
}

export function tagMount(target: HTMLElement, appContext: AppContext | null): TagMount {
    let shown = false;
    return {
        show(view, viewProps, onFailed) {
            const vnode = h(TagViewGuard, {view, viewProps, onFailed});
            vnode.appContext = appContext;
            render(vnode, target);
            shown = true;
        },
        unmount() {
            if (!shown) return;
            render(null, target);
            shown = false;
        },
    };
}
