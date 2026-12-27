import {defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type SearchDialog from "nbook/plugins/search/web/components/SearchDialog.vue";
import type SearchPanel from "nbook/plugins/search/web/components/SearchPanel.vue";

import {withSearchText} from "./search-text";

export const fixtures: LabFixture[] = [
    defineLabFixture<typeof SearchDialog>({
        component: "SearchDialog",
        noInput: "对话框唯一入参为运行期控制器 SearchController，由夹具按场景构造可控内存替身",
        scenes: [
            {id: "browse", label: "双栏光学浮窗快查（热力断档 + 别名联动）"},
            {id: "replace-diff", label: "安全替换（三级豁免 + 行内红绿 Diff + 讲述预检）"},
            {id: "batch-done", label: "替换完成与一键按组撤回"},
            {id: "english", label: "英文界面"},
        ],
        load: async () => withSearchText((await import("./SearchDialogFixture.vue")).default),
    }),
    defineLabFixture<typeof SearchPanel>({
        component: "SearchPanel",
        scenes: [
            {id: "browse", label: "居中双栏快查态", input: {props: {mode: "modal"}}},
            {id: "split", label: "侧边分屏对照页态", input: {props: {mode: "split"}}},
            {id: "replace-diff", label: "安全替换 Diff 与讲述影响预检", input: {props: {mode: "modal"}}},
            {id: "batch-done", label: "替换完成与一键撤回态", input: {props: {mode: "modal"}}},
            {id: "empty-filtered", label: "筛选为空态", input: {props: {mode: "modal"}}},
            {id: "error", label: "正则语法错误态", input: {props: {mode: "modal"}}},
            {id: "english", label: "英文界面", input: {props: {mode: "modal"}}},
        ],
        load: async () => withSearchText((await import("./SearchPanelFixture.vue")).default),
    }),
];
