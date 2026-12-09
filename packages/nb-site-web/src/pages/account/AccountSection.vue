<script setup lang="ts">
/**
 * 账号页的一节（t10 计划 3.12）：卡片外一行页名，下面一张卡片放内容，有操作的节卡片底部一行是操作。每节自己保存，结果写在自己的
 * 状态行（`FormStatus`），状态行空着时也占着位置，出现与消失都不推动这一节里的东西。页头与卡片是两站共用的 `PageHeader`、`SectionCard`。
 *
 * `lead` 插槽放在页头与卡片之间（资料页的身份卡）；`count` 是页头右侧的个数。
 *
 * 状态行放在已有的一行里，不另占一行（B4 审查第 6 条：空着的状态行在节底留下一大块空白，定稿里节底就是内边距）：
 * - 有操作（`actions` 插槽）的节：与按钮同一行，在按钮右边。手机宽状态行是两行高（36px），比按钮（34px）只高 2px。
 * - 没有操作的节，或节底已经放满的节（`statusInHead`）：放进页头，跟在页名后面。
 *
 * `ref` 给出根元素，各节标红字段时在它里面找输入框。
 */

import {PageHeader, SectionCard} from "@notnotype/nb-site-shell/shell";
import {computed, useSlots, useTemplateRef} from "vue";

import FormStatus from "../../components/FormStatus.vue";

const props = withDefaults(defineProps<{
    /** 锚点，也是 `data-site-account-section` 的值。 */
    id: string;
    title: string;
    /** 卡片的内边距：一行一项的节用 `list`，上下收窄。 */
    padding?: "default" | "list";
    statusText?: string;
    statusReason?: string;
    statusSpoken?: string;
    statusTone?: "danger" | "success";
    /** 有操作也把状态行放进页头（节底已有别的说明，例如邀请码的配额）。 */
    statusInHead?: boolean;
    /** 页头右侧的一小段说明（“3 台”这样的个数）；空串不画。 */
    count?: string;
    /** 卡片底部一行的左缩进：让按钮对齐表单里输入框的那一列（资料页）。卡片窄到表单换成上下排时不缩进。 */
    actionsInset?: string;
}>(), {padding: "default", statusText: "", statusReason: "", statusSpoken: "", statusTone: "danger", statusInHead: false, count: "", actionsInset: "0px"});

const slots = useSlots();
const inHead = computed(() => props.statusInHead || slots.actions === undefined);

const root = useTemplateRef<HTMLElement>("root");
defineExpose({root});
</script>

<template>
    <div :id="props.id" ref="root" class="account-section" :data-site-account-section="props.id">
        <PageHeader :title="props.title" :title-id="`${props.id}-title`" :title-attrs="{'data-site-account-section-title': ''}">
            <template v-if="inHead || props.count !== ''" #meta>
                <div class="account-section__meta">
                    <FormStatus v-if="inHead" class="account-section__status" :text="props.statusText" :reason="props.statusReason" :spoken="props.statusSpoken" :tone="props.statusTone" />
                    <span v-if="props.count !== ''" class="account-section__count" data-site-account-section-count>{{ props.count }}</span>
                </div>
            </template>
        </PageHeader>
        <slot name="lead" />
        <SectionCard class="account-section__card" :padding="props.padding" :style="{'--account-actions-inset': props.actionsInset}" :aria-labelledby="`${props.id}-title`" data-site-account-card>
            <slot />
            <template v-if="slots.actions !== undefined" #actions>
                <slot name="actions" />
                <FormStatus
                    v-if="!inHead"
                    class="account-section__status"
                    :text="props.statusText"
                    :reason="props.statusReason"
                    :spoken="props.statusSpoken"
                    :tone="props.statusTone"
                />
            </template>
        </SectionCard>
    </div>
</template>

<style scoped>
.account-section {
    display: flex;
    flex-direction: column;
    gap: 20px;
}

/* 节的尺寸容器：资料的两列在卡片窄时并成一列（按卡片里能用的宽度判，不按视口）。 */
.account-section__card {
    container-type: inline-size;
}

.account-section__status {
    flex: 1 1 0;
    min-width: 0;
}

.account-section__card :deep(.nb-site-card__foot) {
    padding-left: var(--account-actions-inset);
}

@container (max-width: 560px) {
    .account-section__card :deep(.nb-site-card__foot) {
        padding-left: 0;
    }
}

/* 页头里跟在页名后面的一行：状态行占满中间，个数靠右（小字、淡色、等宽数字）；只有个数时它也在最右。 */
.account-section__meta {
    display: flex;
    align-items: center;
    gap: 12px;
}

.account-section__count {
    margin-left: auto;
    flex: none;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}
</style>
