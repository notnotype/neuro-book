<script setup lang="ts">
import {AlertDialog, Badge, Button, Spinner} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref, watch} from "vue";

import SettingsDisclosureRow from "nbook/ui/settings/SettingsDisclosureRow.vue";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";

import {FOLLOW_MODEL} from "../profile-edits";
import type {ProfileView, ToolChange} from "../profile-view";
import {useAgentPageText} from "../text";
import NewProfileDialog from "./NewProfileDialog.vue";
import ProfileDetail from "./ProfileDetail.vue";
import ProfileToolsSection from "./ProfileToolsSection.vue";

/** 设置窗口“Bot”页里的“岗位”一组（同名 .md）：只管点开的是哪一个与布局，取数与写入在 `profile-page.ts`。 */
const props = withDefaults(defineProps<{
    state: "loading" | "ready" | {failed: string};
    profiles: readonly ProfileView[];
    writable?: boolean;
    initial?: string;
    /** 打开设置时要定位到的 Profile key（页面上下文的 `focus`，profile-settings.md 输出 30）；列表到了再经 `takeFocus` 取走。 */
    focus?: string | null;
    /** 取走 `focus` 并清空（页面上下文的 `takeFocus`）。写成函数类型的理由同 models 的 `RolesPage`：写成 `SettingsPageContext["takeFocus"]` 时 Vue 编译器生成错的运行时校验。 */
    takeFocus?: () => string | null;
    /** “添加工具”的“完成”：交回失败原因，成功交回 null。 */
    addTools?: (key: string, change: ToolChange) => Promise<string | null>;
    /** “添加子代理”的“完成”：同上（profile-settings.md 输出 25）。 */
    addAgents?: (key: string, change: ToolChange) => Promise<string | null>;
    /** “添加 Skill”的“完成”：同上（skills.md 的白名单）。 */
    addSkills?: (key: string, change: ToolChange) => Promise<string | null>;
    /** “添加表情包”的“完成”：同上（stickers.md 输出 19）。 */
    addStickers?: (key: string, change: ToolChange) => Promise<string | null>;
    /** “新建并打开”：交回新的 key，或失败原因；交回时目录里已经有它。 */
    createProfile?: (name: string) => Promise<{readonly key: string} | {readonly reason: string}>;
    /** 确认后的删除：交回时目录里已经没有它，失败由包装通知。 */
    deleteProfile?: (key: string) => Promise<void>;
}>(), {writable: true, initial: undefined, focus: null, takeFocus: () => null, addTools: async () => null, addAgents: async () => null, addSkills: async () => null, addStickers: async () => null, createProfile: async () => ({reason: ""}), deleteProfile: async () => undefined});

const emit = defineEmits<{
    (e: "retry"): void;
    (e: "model", key: string, value: string): void;
    (e: "open-file", key: string): void;
    (e: "remove-tool", key: string, id: string): void;
    (e: "restore-tools", key: string): void;
    (e: "remove-agent", key: string, id: string): void;
    (e: "restore-agents", key: string): void;
    (e: "remove-skill", key: string, id: string): void;
    (e: "add-back-skill", key: string, id: string): void;
    (e: "restore-skills", key: string): void;
    (e: "remove-sticker", key: string, id: string): void;
    (e: "add-back-sticker", key: string, id: string): void;
    (e: "restore-stickers", key: string): void;
}>();

const text = useAgentPageText();
/** 可选的在前，后台的在后。 */
const ordered = computed(() => [...props.profiles.filter((profile) => !profile.hidden), ...props.profiles.filter((profile) => profile.hidden)]);
/** 点开的那一个；同时只开一个，没有时全收着。点开的没了（删了、重载后没了）时那一行跟着没了，不用另外收。 */
const opened = ref<string | null>(props.initial ?? null);

/** 名字下面那行：有问题写问题，否则写用什么模型、几件工具、几样本领。 */
function summaryOf(profile: ProfileView): string {
    if (profile.notice !== null) return profile.notice.text;
    const model = profile.model.options.find((option) => option.value === profile.model.value);
    // 跟随默认时写它跟到的那个角色（选项的 `description`）；模型还没取到时跟到谁不知道，不写这一段。
    const name = profile.model.value === FOLLOW_MODEL ? model?.description : model?.label;
    return [
        ...(name === undefined ? [] : [text("profiles.row.model", {model: name})]),
        ...(profile.tools === null ? [] : [text("profiles.row.tools", {count: profile.tools.count})]),
        ...(profile.skills === null ? [] : [text("profiles.row.skills", {count: profile.skills.count})]),
    ].join(text("profiles.row.separator"));
}
const statusOf = (profile: ProfileView) => (profile.statusText === null ? null : {tone: profile.statusText.tone, text: profile.statusText.text});

const page = ref<HTMLElement | null>(null);
const itemOf = (key: string): HTMLElement | null => page.value?.querySelector<HTMLElement>(`[data-profile-item="${CSS.escape(key)}"]`) ?? null;

/**
 * 打开时定位（输出 30，“Bot”页的“看这个岗位”用）：列表到了再取走，是某个 Profile 的 key 就点开它、滚到眼前；后台的也一样。
 * 认不出的取走后忽略，点开的不变。
 */
watch([() => props.focus, () => props.state, () => props.profiles], async ([focus, state, profiles]) => {
    if (focus === null || state !== "ready") return;
    const key = props.takeFocus();
    if (key === null || !profiles.some((profile) => profile.key === key)) return;
    opened.value = key;
    await nextTick();
    itemOf(key)?.scrollIntoView({block: "start"});
}, {immediate: true});

// ---- 新建 ----
const creating = ref(false);
const createBusy = ref(false);
const createStatus = ref("");
function openCreate(): void {
    createStatus.value = "";
    creating.value = true;
}
async function create(name: string): Promise<void> {
    createBusy.value = true;
    const result = await props.createProfile(name);
    createBusy.value = false;
    if ("reason" in result) {
        createStatus.value = result.reason;
        return;
    }
    creating.value = false;
    opened.value = result.key;
    await nextTick();
    itemOf(result.key)?.scrollIntoView({block: "nearest"});
}

// ---- 删除 ----
/** 打开确认框时定下：确认框不跟着当前项挂载，删掉之后当前项变了它还要发 `closed`。 */
const removing = ref(false);
const removeTarget = ref<ProfileView | null>(null);
function openRemove(profile: ProfileView): void {
    removeTarget.value = profile;
    removing.value = true;
}
/** 确认之后的删除：确认框关闭的动画可能先结束，移焦点要等它，否则焦点落在马上要消失的项上。 */
let removal: Promise<void> | null = null;
/** 删掉之后焦点去哪几行找：先是它下面的，再是它上面的，由近到远。确认时记下，那时它还在列表里。 */
let neighbours: readonly string[] = [];
function confirmRemove(): void {
    const target = removeTarget.value;
    if (target === null) return;
    const order = ordered.value.map((profile) => profile.key);
    const at = order.indexOf(target.key);
    neighbours = [...order.slice(at + 1), ...order.slice(0, Math.max(at, 0)).reverse()];
    removal = props.deleteProfile(target.key);
}
/** 确认框关闭后移焦点（输出 23）：删掉了就到补位的那一行，没删掉（取消、失败）不动。 */
async function onRemoveClosed(): Promise<void> {
    if (removal === null) return;
    await removal;
    removal = null;
    await nextTick();
    const target = removeTarget.value;
    if (target === null || itemOf(target.key) !== null) return;
    neighbours.map(itemOf).find((element) => element !== null)?.focus();
}
</script>

<template>
    <div ref="page" class="profile-page" data-agent-profiles-page>
        <SettingsGroup :title="text('settingsPages.profiles.title')">
            <template #actions>
                <Button size="sm" variant="secondary" icon-class="i-lucide-plus" :disabled="!writable || state !== 'ready'" data-profile-create @click="openCreate">{{ text("profiles.row.new") }}</Button>
            </template>
            <div v-if="state === 'loading'" class="profile-page__state" role="status" aria-busy="true" data-profile-loading>
                <Spinner />
                <p>{{ text("profiles.loading") }}</p>
            </div>
            <div v-else-if="state !== 'ready'" class="profile-page__state" role="alert" data-profile-load-failed>
                <span class="i-lucide-circle-alert profile-page__state-icon" aria-hidden="true" />
                <p>{{ text("profiles.loadFailed", {code: state.failed}) }}</p>
                <Button class="profile-page__retry" size="sm" variant="secondary" data-profile-retry @click="emit('retry')">{{ text("profiles.retry") }}</Button>
            </div>
            <template v-else>
                <SettingsDisclosureRow
                    v-for="profile in ordered"
                    :key="profile.key"
                    :title="profile.name"
                    :description="summaryOf(profile)"
                    :status="statusOf(profile)"
                    :open="opened === profile.key"
                    :toggle-attrs="{'data-profile-item': profile.key}"
                    @toggle="opened = opened === profile.key ? null : profile.key"
                >
                    <template #leading><span :class="profile.icon" class="profile-page__icon" aria-hidden="true" /></template>
                    <template v-if="profile.hidden" #badge><Badge size="sm" variant="soft">{{ text("profiles.row.background") }}</Badge></template>
                    <ProfileDetail
                        :profile="profile"
                        :disabled="!writable"
                        @model="(value) => emit('model', profile.key, value)"
                        @open-file="emit('open-file', profile.key)"
                        @delete="openRemove(profile)"
                    >
                        <ProfileToolsSection
                            v-if="profile.tools !== null"
                            :tools="profile.tools"
                            :disabled="!writable"
                            :add-tools="(change) => addTools(profile.key, change)"
                            @remove="(id) => emit('remove-tool', profile.key, id)"
                            @restore="emit('restore-tools', profile.key)"
                        />
                        <!-- 工具一节下面，有 agent_spawn 时才有 -->
                        <ProfileToolsSection
                            v-if="profile.agents !== null"
                            kind="agents"
                            :tools="profile.agents"
                            :disabled="!writable"
                            :add-tools="(change) => addAgents(profile.key, change)"
                            data-profile-agents
                            @remove="(id) => emit('remove-agent', profile.key, id)"
                            @restore="emit('restore-agents', profile.key)"
                        />
                        <!-- 工具与可派的子代理下面 -->
                        <ProfileToolsSection
                            v-if="profile.skills !== null"
                            kind="skills"
                            :tools="profile.skills"
                            :disabled="!writable"
                            :add-tools="(change) => addSkills(profile.key, change)"
                            data-profile-skills
                            @remove="(id) => emit('remove-skill', profile.key, id)"
                            @add-back="(id) => emit('add-back-skill', profile.key, id)"
                            @restore="emit('restore-skills', profile.key)"
                        />
                        <!-- 本领一节下面（profile-settings.md 输出 27）：有表情包时才有 -->
                        <ProfileToolsSection
                            v-if="profile.stickers !== null"
                            kind="stickers"
                            :tools="profile.stickers"
                            :disabled="!writable"
                            :add-tools="(change) => addStickers(profile.key, change)"
                            data-profile-stickers
                            @remove="(id) => emit('remove-sticker', profile.key, id)"
                            @add-back="(id) => emit('add-back-sticker', profile.key, id)"
                            @restore="emit('restore-stickers', profile.key)"
                        />
                    </ProfileDetail>
                </SettingsDisclosureRow>
            </template>
        </SettingsGroup>
        <NewProfileDialog v-model:open="creating" :busy="createBusy" :status="createStatus" @create="create" @edit="createStatus = ''" />
        <AlertDialog
            v-if="removeTarget !== null"
            v-model:open="removing"
            :title="text('profiles.remove.title', {name: removeTarget.name})"
            :description="text('profiles.remove.description')"
            :confirm-label="text('profiles.remove.confirm')"
            data-profile-remove
            @confirm="confirmRemove"
            @closed="onRemoveClosed"
        />
    </div>
</template>

<style scoped>
/* 滚到某一行时上面留一点，看得出它在一张卡片里。 */
.profile-page :deep([data-profile-item]) {
    scroll-margin-top: var(--space-6);
}

.profile-page__state {
    display: flex;
    min-height: 60px;
    align-items: center;
    gap: var(--space-3);
    font-size: var(--text-sm);
    color: var(--text-muted);
}

.profile-page__state p {
    margin: 0;
}

.profile-page__retry {
    margin-left: auto;
}

.profile-page__state-icon {
    width: 16px;
    height: 16px;
    flex: none;
    color: var(--status-danger);
}

.profile-page__icon {
    width: 18px;
    height: 18px;
    flex: none;
    color: var(--text-secondary);
}
</style>
