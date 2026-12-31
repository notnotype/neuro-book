/** 单独摆书籍信息窗口里的一页：下面画出操作栏；返回第一级的按钮由夹具给。 */

import {defineComponent, h, nextTick, onMounted, ref} from "vue";
import type {VNode} from "vue";

import {LabFixtureControls} from "nbook/plugins/lab/web/scene-kit";

import {createTestBookPageHost} from "./book-page-host";
import type {TestBookPageHost} from "./book-page-host";

/** 在调用方的 `setup` 里用：交回宿主与画外框的函数。 */
export function useBookPageFrame(options: {readonly title: string; readonly description?: string; readonly sub?: string | null}): {readonly host: TestBookPageHost; readonly frame: (page: () => VNode) => VNode} {
    const host = createTestBookPageHost(options);
    const bar = ref<HTMLElement | null>(null);
    onMounted(() => void nextTick(() => {
        host.foot.value = bar.value;
    }));
    const Back = defineComponent({setup: () => () => (host.sub.value === null ? null : h(LabFixtureControls, null, {default: () => h("button", {type: "button", onClick: () => host.closeSub()}, "返回第一级")}))});
    return {
        host,
        frame: (page) => h("div", {style: {position: "relative", width: "100%", minHeight: "420px"}}, [
            h(Back),
            page(),
            h("div", {ref: bar, style: {display: "flex", alignItems: "center", gap: "8px", minHeight: "56px"}}),
        ]),
    };
}
