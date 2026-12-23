<script setup lang="ts">
/** 选中的那类事在对话里会是什么样（同名 .md）：做完了、停下来问，或者说一声做不了。 */
import {Button} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import type {RuleAction} from "../../shared/permissions";
import type {DeedId} from "../permission-deeds";
import {useAgentPageText} from "../text";

defineOptions({name: "PermissionTalk"});

const props = defineProps<{
    deed: DeedId;
    action: RuleAction;
    /** 给不给“以后都不用问”：这类事改不了、写不了时没有。 */
    canAllow: boolean;
}>();
const emit = defineEmits<{(event: "always"): void}>();

const text = useAgentPageText();

/** 问的时候给看的东西：改稿子是前后两句，命令是等宽的一行，别的是一句话；看草稿从来不问。 */
const SHOWN: Readonly<Record<DeedId, "text" | "change" | "added" | "command" | null>> = {read: "text", web: "text", scratch: null, edit: "change", canon: "added", command: "command", unsure: "command", settings: "text"};
const shape = computed(() => (props.action === "ask" || (props.action === "deny" && (props.deed === "edit" || props.deed === "canon")) ? SHOWN[props.deed] : null));
const line = computed(() => text(`permissions.deeds.${props.deed}.${({allow: "done", ask: "ask", deny: "deny"} as const)[props.action]}`));
</script>

<template>
    <div class="permission-talk" aria-live="polite" data-permission-talk>
        <div class="permission-talk__past" aria-hidden="true">
            <p class="permission-talk__me">{{ text("permissions.talk.request") }}</p>
            <p>{{ text("permissions.talk.reply") }}</p>
        </div>
        <div :key="`${deed}:${action}`" class="permission-talk__now">
            <p>{{ line }}</p>
            <div v-if="shape !== null" class="permission-talk__card" :data-shape="shape">
                <div class="permission-talk__shown">
                    <del v-if="shape === 'change'">{{ text("permissions.deeds.edit.before") }}</del>
                    <ins v-if="shape === 'change' || shape === 'added'">{{ text(`permissions.deeds.${deed as "edit" | "canon"}.shown`) }}</ins>
                    <code v-else-if="shape === 'command'">{{ text(`permissions.deeds.${deed as "command" | "unsure"}.shown`) }}</code>
                    <template v-else>{{ text(`permissions.deeds.${deed as "read" | "web" | "settings"}.shown`) }}</template>
                </div>
                <!-- 只是画出问的样子，点了没有事发生，所以不进键盘与读屏的顺序。 -->
                <div v-if="action === 'ask'" class="permission-talk__buttons" aria-hidden="true"><span>{{ text("permissions.talk.no") }}</span><span>{{ text("permissions.talk.yes") }}</span></div>
            </div>
            <Button v-if="action === 'ask' && canAllow" class="permission-talk__always" variant="ghost" size="sm" data-permission-always @click="emit('always')">{{ text("permissions.talk.always") }}</Button>
        </div>
    </div>
</template>

<style scoped>
.permission-talk {
    display: flex;
    min-width: 0;
    flex-direction: column;
    justify-content: flex-end;
    gap: 10px;
    padding: 14px;
    overflow: hidden;
    border-radius: var(--radius-panel);
    background: color-mix(in srgb, var(--text-main) 5%, var(--panel-surface));
    box-shadow: 0 0 0 var(--border-w) var(--divider);
    font-size: var(--text-sm);
    line-height: 22px;
}

.permission-talk p {
    margin: 0;
}

.permission-talk__past {
    display: flex;
    flex-direction: column;
    gap: 10px;
    mask-image: linear-gradient(transparent, black 130%);
}

.permission-talk__me {
    align-self: flex-end;
    padding: 6px 11px;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--text-main) 7%, transparent);
}

.permission-talk__now {
    display: flex;
    flex-direction: column;
    animation: permission-talk-in var(--motion-move) both var(--ease-layout);
}

@keyframes permission-talk-in {
    from {
        opacity: 0;
        translate: 0 6px;
    }
}

.permission-talk__card {
    display: grid;
    gap: 12px;
    margin-top: 10px;
    padding: 12px;
    border-radius: var(--radius-menu);
    background: var(--panel-surface);
    box-shadow: 0 0 0 var(--border-w) var(--divider), 0 1px 3px color-mix(in srgb, var(--shadow-color) 9%, transparent);
}

.permission-talk__shown {
    min-width: 0;
    overflow-wrap: anywhere;
}

.permission-talk__card[data-shape="change"] .permission-talk__shown,
.permission-talk__card[data-shape="added"] .permission-talk__shown {
    font-family: var(--font-emphasis);
}

.permission-talk__shown code {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
}

.permission-talk__shown del {
    display: block;
    color: var(--status-danger);
    text-decoration: line-through color-mix(in srgb, var(--status-danger) 60%, transparent);
}

.permission-talk__shown ins {
    background: var(--diff-add-mark);
    text-decoration: none;
}

.permission-talk__buttons {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: 28px;
    text-align: center;
    user-select: none;
}

.permission-talk__buttons span {
    border-radius: var(--radius-button-sm);
    background: color-mix(in srgb, var(--text-main) 8%, transparent);
}

.permission-talk__buttons span:last-child {
    background: var(--accent-main);
    color: var(--text-inverse);
}

.permission-talk__always {
    align-self: center;
    margin-top: 10px;
    color: var(--accent-text);
}
</style>
