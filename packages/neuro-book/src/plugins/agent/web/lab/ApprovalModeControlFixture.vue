<script setup lang="ts">
/**
 * 审批模式控件的夹具：摆成“Bot”页的一行（左边名字，右边控件），值放在这里，选了就照宿主的做法立即换成新的、写入定了再收起转圈。
 * 写入像真实的会话一样是异步的：几十毫秒后采纳；`writing` 场景一直不定；`failed` 场景过一会儿失败、回到原值，并把宿主交给设置窗口的
 * 通知写在下面一行（产品里由设置窗口发通知，见 ApprovalModeControl.md 的“失败还原”）。场景输入的 `reason` 写会话交来的码，夹具按场景
 * 的语言翻成文字（同宿主的 `blockedText`），英文场景因而看得到英文的原因。
 */
import {computed, ref} from "vue";
import {useText} from "@notnotype/nb-ui/text-port";

import {approvalOptionViews, blockedText} from "nbook/plugins/agent/web/approval-mode-control";
import ApprovalModeControl from "nbook/plugins/agent/web/components/ApprovalModeControl.vue";
import {useAgentPageText} from "nbook/plugins/agent/web/text";

import {type LabSceneInput} from "nbook/plugins/lab/web/scene-kit";

const props = defineProps<{scene: string; input?: LabSceneInput}>();
const page = (props.input?.props ?? {}) as {value?: string | null; writing?: boolean; loading?: boolean; reason?: string | null};
const port = useText();
const text = useAgentPageText();
const options = computed(() => approvalOptionViews(port));
const reason = computed(() => (page.reason == null ? null : blockedText(page.reason, port)));
const value = ref<string>(page.value ?? "ask");
const writing = ref(page.writing === true);
const reported = ref<string | null>(null);

function select(key: string): void {
    if (key === value.value) return;
    const before = value.value;
    value.value = key;
    writing.value = true;
    reported.value = null;
    if (props.scene === "writing") return;
    const failing = props.scene === "failed";
    setTimeout(() => {
        writing.value = false;
        if (!failing) return;
        value.value = before;
        reported.value = text("approvalControl.named", {name: text("approvalControl.label"), value: text("approvalControl.rejected.unsupported")});
    }, failing ? 1500 : 40);
}
</script>

<template>
    <div class="approval-control-fixture" :class="{'is-narrow': scene.startsWith('narrow')}" data-lab-subject>
        <div class="approval-control-fixture__row">
            <span class="approval-control-fixture__name">{{ text("approvalControl.label") }}</span>
            <ApprovalModeControl :options="options" :value="page.loading ? null : value" :loading="page.loading === true" :writing="writing" :reason="reason" @select="select" />
        </div>
        <p v-if="reported !== null" class="approval-control-fixture__report" data-lab-report>{{ reported }}</p>
    </div>
</template>

<style scoped>
.approval-control-fixture {
    width: 520px;
    box-sizing: border-box;
    padding: 16px;
    background: var(--surface-panel, var(--surface-base));
}

.approval-control-fixture.is-narrow {
    width: 390px;
}

.approval-control-fixture__row {
    display: grid;
    align-items: start;
    gap: var(--space-3);
    grid-template-columns: minmax(0, 1fr) 220px;
}

.approval-control-fixture.is-narrow .approval-control-fixture__row {
    grid-template-columns: minmax(0, 1fr) 160px;
}

.approval-control-fixture__name {
    padding-top: 4px;
    color: var(--text-main);
    font-size: var(--text-sm);
}

.approval-control-fixture__report {
    margin: var(--space-3) 0 0;
    color: var(--status-danger);
    font-size: var(--text-xs);
}
</style>
