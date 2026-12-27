<script setup lang="ts">
/**
 * `Ctrl+Shift+F` 居中双栏单层光学毛玻璃大浮窗（同名 .md）：
 * - 唯一材质轴层由 nb-ui `ModalDialog` 承载（`flush`、关闭默认头尾条），内部挂载纯不透明纸墨色阶的 `SearchPanel`；
 * - 关闭后完整保留会话原位记忆（`:dirty="false"`）。
 */
import {ModalDialog} from "@notnotype/nb-ui/components";

import type {SearchController} from "../search-controller";
import {useSearchText} from "../text";
import SearchPanel from "./SearchPanel.vue";

defineOptions({name: "SearchDialog"});

const props = defineProps<{
    controller: SearchController;
}>();

const text = useSearchText();
</script>

<template>
    <!-- 挡页面：只看，全书多域检索与安全替换大浮窗聚焦审阅语境，一键可切侧边对照页 -->
    <ModalDialog
        :open="props.controller.open.value"
        :title="text('ui.dialogTitle')"
        :show-header="false"
        :show-footer="false"
        :flush="true"
        :dirty="false"
        width="min(1120px, calc(100cqw - 32px))"
        height="min(804px, calc(100cqh - 32px))"
        max-height="calc(100cqh - 24px)"
        body-class="flex min-h-0 flex-1 flex-col !overflow-hidden !p-0"
        data-search-dialog
        @update:open="(val: boolean) => { if (!val) props.controller.closeOverlay(); }"
    >
        <SearchPanel
            :controller="props.controller"
            mode="modal"
            :focus-seq="props.controller.openSeq.value"
            @close="props.controller.closeOverlay()"
        />
    </ModalDialog>
</template>
