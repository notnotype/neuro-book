<script setup lang="ts">
/** 给一场对话改名的小窗与删除的确认（同名 `.md`）：会话面板与 Bot 名单共用。菜单动作交给 `handle`，这里问过再发给宿主。 */
import {nextTick, ref} from "vue";

import type {AgentViewAction} from "@notnotype/nb-agent-ui";
import {AlertDialog, Button, Input, Popover} from "@notnotype/nb-ui/components";

import type {SessionHost} from "../session-host";
import {useAgentPageText} from "../text";

const props = defineProps<{
    host: Pick<SessionHost, "act">;
    /** 找这一场的那一行，小窗贴在它上面；行已不在时给整个名单。 */
    rowOf: (id: string) => HTMLElement | null;
    /** 这一场的标题与来源（哪个引擎），写在删除的确认里。 */
    describe: (id: string) => {readonly title: string; readonly source: string} | null;
    /** 改了名：名单重取完才交回，焦点要还给重排之后的那一行。 */
    renamed: () => Promise<void>;
}>();

const t = useAgentPageText();

const renaming = ref<{id: string; title: string} | null>(null);
const renameOpen = ref(false);
/** 打开时定下，浮层开着时名单重画也不换。 */
const renameAnchor = ref<HTMLElement | null>(null);
const removing = ref<{id: string; title: string; source: string} | null>(null);
const removeOpen = ref(false);

async function confirmRename(): Promise<void> {
    const target = renaming.value;
    renameOpen.value = false;
    if (target === null || target.title.trim() === "") return;
    props.host.act({type: "session.rename", sessionId: target.id, title: target.title.trim()});
    await props.renamed();
    // 改名算一次活动，名单按最近活动重排：这一行被挪走时焦点掉到 body，还给它（焦点在别处时不动）。
    await nextTick();
    const active = document.activeElement;
    if (active === null || active === document.body) props.rowOf(target.id)?.focus({preventScroll: true});
}
function confirmRemove(): void {
    if (removing.value !== null) props.host.act({type: "session.delete", sessionId: removing.value.id});
}

defineExpose({
    /** 改名、删除收下并交回 true；别的动作不管。 */
    handle(action: AgentViewAction): boolean {
        if (action.type === "session.rename") {
            renaming.value = {id: action.sessionId, title: action.title};
            renameAnchor.value = props.rowOf(action.sessionId);
            renameOpen.value = renameAnchor.value !== null;
            return true;
        }
        if (action.type !== "session.delete") return false;
        const {title, source} = props.describe(action.sessionId) ?? {title: "", source: ""};
        removing.value = {id: action.sessionId, title: title === "" ? t("conversation.messages.untitled") : title, source};
        removeOpen.value = true;
        return true;
    },
});
</script>

<template>
    <Popover v-model:open="renameOpen" :anchor="renameAnchor" side="bottom" align="start" :label="t('conversation.renameTitle')" content-class="w-72">
        <div v-if="renaming !== null" class="flex flex-col gap-2" data-session-rename>
            <Input v-model="renaming.title" size="sm" :aria-label="t('conversation.renameTitle')" data-session-rename-input @keydown.enter="confirmRename" />
            <div class="flex items-center justify-end gap-1.5">
                <Button size="sm" variant="subtle" @click="renameOpen = false">{{ t("conversation.cancel") }}</Button>
                <Button size="sm" variant="primary" data-session-rename-confirm @click="confirmRename">{{ t("conversation.rename") }}</Button>
            </div>
        </div>
    </Popover>
    <AlertDialog
        v-model:open="removeOpen"
        :title="t('externalChats.removeTitle', {title: removing?.title ?? ''})"
        :description="t('externalChats.removeDescription', {agent: removing?.source ?? ''})"
        :confirm-label="t('externalChats.remove')"
        :cancel-label="t('conversation.cancel')"
        data-external-chat-remove
        @confirm="confirmRemove"
        @closed="removing = null"
    />
</template>
