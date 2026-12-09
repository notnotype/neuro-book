<script setup lang="ts">
/**
 * 插进对话的一条消息（`source: "custom"`）：平时是信息条目那一行，点开后全文在下面一张轻量卡片里。
 * 为什么不复用 `AgentTurnBlock` 的信息条目：那一个收在“过程”里、正文挂在细竖线上；这里自成一组、带“仅你可见”与卡片，
 * 两种画法不该靠一堆条件拼在同一个模板里。规则见 docs/specs/ui/agent-conversation-view.md 的“分轮视图”。
 */
import {computed, ref} from "vue";
import {Collapsible} from "@notnotype/nb-ui/components";
import type {AgentConversationServices, SystemMessageView} from "../../types";
import AgentMarkdown from "../parts/AgentMarkdown.vue";
import {useAgentRenderers, useAgentText} from "../host";
import type {ViewAction} from "../view-action";

const props = defineProps<{
    message: SystemMessageView;
    services: AgentConversationServices;
    /** 刚到的消息：挂载时淡入一次；打开历史会话时挂上来的不播入场。 */
    entering?: boolean;
}>();

const emit = defineEmits<{
    (e: "action", action: ViewAction): void;
}>();

const {t, text} = useAgentText();
const renderers = useAgentRenderers();

const open = ref(false);
/** 只有显式为 false 才是模型看不到的；缺省按看得到处理。 */
const modelHidden = computed(() => props.message.modelVisible === false);
</script>

<template>
    <div class="acv-inserted" data-inserted :data-model-hidden="modelHidden || undefined" :data-entering="entering || undefined">
        <!-- 正文为空：一行普通的字，不可点开、没有箭头 -->
        <div v-if="props.message.text.trim() === ''" class="acv-inserted__row" data-static>
            <span class="i-lucide-info acv-inserted__icon" aria-hidden="true" />
            <span class="acv-inserted__label">{{ text(props.message.label) }}</span>
            <span v-if="modelHidden" class="acv-inserted__only"><span class="i-lucide-eye-off" aria-hidden="true" />{{ t("inserted.onlyYou") }}</span>
        </div>

        <Collapsible v-else :open="open" @update:open="open = $event">
            <template #trigger>
                <button type="button" class="acv-inserted__row acv-inserted__row--button nb-ui-focus-ring-inset">
                    <span class="i-lucide-info acv-inserted__icon" aria-hidden="true" />
                    <span class="acv-inserted__label">{{ text(props.message.label) }}</span>
                    <span v-if="modelHidden" class="acv-inserted__only"><span class="i-lucide-eye-off" aria-hidden="true" />{{ t("inserted.onlyYou") }}</span>
                    <!-- 展开后首行预览淡出而不是摘掉：箭头留在行尾，行里别的东西不跳。 -->
                    <span class="acv-inserted__preview" :aria-hidden="open || undefined">{{ renderers.markdownPreview(props.message.text) }}</span>
                    <span class="i-lucide-chevron-right acv-inserted__chevron" aria-hidden="true" />
                </button>
            </template>
            <!-- 内边距放在外层：子元素的外边距会穿出内容区，Collapsible 量不到它，高度过渡就会跳。 -->
            <div class="acv-inserted__card-wrap">
                <AgentMarkdown class="acv-inserted__card" :text="props.message.text" :resolve-asset="props.services.resolveMarkdownAsset" @action="emit('action', $event)" />
            </div>
        </Collapsible>
    </div>
</template>

<style scoped>
.acv-inserted {
    min-width: 0;
}

/* 刚到的消息只淡入，没有位移，不推动下面的内容。 */
.acv-inserted[data-entering] {
    animation: acv-inserted-in var(--motion-base) var(--ease-layout);
}

@keyframes acv-inserted-in {
    from {
        opacity: 0;
    }
}

.acv-inserted__row {
    display: flex;
    align-items: center;
    gap: 6px;
    /* 悬停底色左右各伸出 4px，图标与箭头仍与下面卡片的左右边对齐。 */
    width: calc(100% + 8px);
    min-width: 0;
    min-height: 24px;
    padding: 0 4px;
    margin-left: -4px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    text-align: left;
}

.acv-inserted__row--button {
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.acv-inserted__row--button:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.acv-inserted__icon {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
}

/* 标签很长时让它先于“仅你可见”、箭头收缩，不把它们挤出行外；首行预览没有基准宽度，已经收完了。 */
.acv-inserted__label {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 模型看不到：状态标记，不只靠颜色，带图标。 */
.acv-inserted__only {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 3px;
    padding: 0 5px;
    border: var(--border-w, 1px) solid var(--divider);
    border-radius: var(--radius-control);
    color: var(--text-muted);
    font-size: var(--text-2xs);
    line-height: 16px;
}

.acv-inserted__only > span {
    width: 11px;
    height: 11px;
}

/* 首行预览先于标签收缩。 */
.acv-inserted__preview {
    flex: 1 1 0;
    min-width: 0;
    overflow: hidden;
    color: var(--text-muted);
    text-overflow: ellipsis;
    white-space: nowrap;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.acv-inserted__row[aria-expanded="true"] > .acv-inserted__preview {
    opacity: 0;
}

.acv-inserted__chevron {
    flex-shrink: 0;
    width: 12px;
    height: 12px;
    opacity: 0.7;
    transition: transform var(--motion-move) var(--ease-layout);
}

.acv-inserted__row[aria-expanded="true"] > .acv-inserted__chevron {
    transform: rotate(90deg);
}

.acv-inserted__card-wrap {
    padding-top: 4px;
}

/* 轻量卡片：一圈淡框，不铺底色，没有头像与操作栏，一眼看出不是谁说的话。 */
.acv-inserted__card {
    padding: 8px 12px;
    border: var(--border-w, 1px) solid var(--divider);
    border-radius: var(--radius-panel);
    --nb-agent-markdown-color: var(--text-secondary);
    --nb-agent-markdown-size: var(--text-sm);
}
</style>
