<script setup lang="ts">
/** 设置窗口里的“Bot”页（同名 .md）：按页面模型摆顶上一排 bot 与选中那个的详情卡；新建与删除。 */
import {AlertDialog, Button, Spinner, Tooltip} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref, shallowRef, useId} from "vue";

import type {SettingsPageWriteFailure} from "nbook/plugins/settings/web/contracts";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";

import type {BotItem} from "../../shared/contracts";
import {CROP_VIEWFINDER, exportAvatar, prepareAvatarSource} from "../avatar-crop";
import type {AvatarSource, CropView} from "../avatar-crop";
import {failureText, loadFailedText, reasonText} from "../failure-text";
import type {BotMemoryActions} from "../memory-actions";
import type {BotSettingsModel} from "../settings-page";
import {useBotsPageText} from "../text";
import AvatarCropDialog from "./AvatarCropDialog.vue";
import BotIdentity from "./BotIdentity.vue";
import BotMainGroup from "./BotMainGroup.vue";
import BotMemoryGroup from "./BotMemoryGroup.vue";
import BotStrip from "./BotStrip.vue";
import NewBotDialog from "./NewBotDialog.vue";

const props = defineProps<{
    model: BotSettingsModel;
    avatarSource: (bot: BotItem) => string | null;
    reportWriteFailure: (subject: string, failure: SettingsPageWriteFailure) => void;
    /** 解码选中的图片（`avatar-image.ts` 的 `loadAvatarSource`）；解不出时 null。 */
    loadImage: (file: Blob) => Promise<AvatarSource | null>;
    /** “人设与记忆”一组的两个动作；没有绑定作品的窗口（书房）里不传，这一组不画（bots.md 输出 18）。 */
    memory?: BotMemoryActions;
    /** 一个预设的头像地址（新建对话框用，bots.md 输出 20 的预设头像路由）。 */
    presetAvatar: (presetId: string) => string | null;
}>();

const emit = defineEmits<{
    (event: "open-profile", key: string): void;
    (event: "leave"): void;
}>();

const t = useBotsPageText();
const page = ref<HTMLElement | null>(null);
const strip = ref<InstanceType<typeof BotStrip> | null>(null);
const identity = ref<InstanceType<typeof BotIdentity> | null>(null);
const keepOneId = `bot-keep-one-${useId()}`;

const items = computed(() => props.model.bots.value.map((bot) => ({id: bot.id, name: bot.name, avatar: props.avatarSource(bot)})));
/** 换岗位没成写在岗位那一行下，别的写在名字下。 */
const failureOf = (profile: boolean): string | null => {
    const line = props.model.failure.value;
    return line === null || (line.action === "profile") !== profile ? null : failureText(line, t);
};
const error = computed(() => failureOf(false));
const profileError = computed(() => failureOf(true));
const reportApproval = (_subject: string, failure: SettingsPageWriteFailure): void => props.reportWriteFailure(t("main.approvalSubject"), failure);

// ---- 换头像：选文件、调整、导出 ----
const fileInput = ref<HTMLInputElement | null>(null);
/** 正在调整的图：对话框关掉（`closed`）之后才放掉，退场动画里还要显示它。 */
const crop = shallowRef<AvatarSource | null>(null);
/** 换头像给哪个 bot：选文件那一刻选中的。解码要时间，这期间换了选中，头像也不写到后选的那个上。 */
let cropBot: string | null = null;
const cropOpen = ref(false);

function chooseFile(): void {
    fileInput.value?.click();
}

async function onFileChosen(): Promise<void> {
    const input = fileInput.value;
    const file = input?.files?.[0];
    // 清掉选择：再选同一个文件也要发 change。
    if (input) input.value = "";
    const botId = props.model.current.value?.id;
    if (file === undefined || botId === undefined) return;
    const prepared = await prepareAvatarSource(file, () => props.loadImage(file));
    if (!prepared.ok) {
        props.model.avatarRejected(botId, {code: prepared.code});
        return;
    }
    crop.value?.release();
    crop.value = prepared.source;
    cropBot = botId;
    cropOpen.value = true;
}

/** “使用”：先画（同步取完像素），再关对话框；编码与上传在关的同时进行，焦点在 `closed` 里回到头像按钮。 */
function onCropUse(view: CropView): void {
    const source = crop.value;
    const botId = cropBot;
    if (source === null || botId === null) return;
    const encoded = exportAvatar(source, CROP_VIEWFINDER, view);
    cropOpen.value = false;
    void encoded.then((image) => (image === null ? props.model.avatarRejected(botId, {code: "encode-failed"}) : props.model.uploadAvatar(botId, image)));
}

function onCropClosed(): void {
    crop.value?.release();
    crop.value = null;
    cropBot = null;
    identity.value?.focusAvatar();
}

// ---- 新建 ----
const createOpen = ref(false);
const creating = ref(false);
const createStatus = ref("");
/** 建成后等列表跟上的那一步：对话框关完（焦点释放）之后再把焦点放到新 bot 那一格。 */
let created: Promise<string | null> | null = null;

function openCreate(): void {
    createStatus.value = "";
    created = null;
    createOpen.value = true;
    props.model.loadPresets();
}

async function onCreate(preset: string, name: string): Promise<void> {
    if (creating.value) return;
    creating.value = true;
    createStatus.value = "";
    const outcome = await props.model.create(preset, name);
    creating.value = false;
    if (!outcome.ok) {
        createStatus.value = reasonText(outcome.failure, t);
        return;
    }
    created = outcome.settled;
    createOpen.value = false;
}

async function onCreateClosed(): Promise<void> {
    const pending = created;
    created = null;
    if (pending === null) return;
    const botId = await pending;
    if (botId === null) return;
    await nextTick();
    strip.value?.focusItem(botId);
}

// ---- 删除 ----
/** 要删的 bot 在确认框打开时定下：开着时别的窗口可能删掉它、选中跟着换。 */
const removeTarget = shallowRef<{readonly id: string; readonly name: string} | null>(null);
const removeOpen = ref(false);
/** 确认之后的删除：确认框关闭的动画可能先结束，移焦点要等它，否则焦点落在马上要消失的那一格上。 */
let removal: Promise<string | null> | null = null;

/**
 * 只剩一个与删除中都用 `aria-disabled` 而不是 `disabled`：按钮还能聚焦，只剩一个时悬停与读屏能读到原因（ui-development-spec 第 5 节第 8 条），
 * 确认框关掉时焦点也还能回到它。点了不动。
 */
const removeBlocked = computed(() => !props.model.canRemove.value || props.model.removing.value);

function openRemove(): void {
    const bot = props.model.current.value;
    if (bot === null || removeBlocked.value) return;
    removeTarget.value = {id: bot.id, name: bot.name};
    removal = null;
    removeOpen.value = true;
}

function confirmRemove(): void {
    if (removeTarget.value !== null) removal = props.model.remove(removeTarget.value.id);
}

/** 确认框关完：删掉了，焦点到模型交回的那一格；取消或没删成，回到删除按钮。 */
async function onRemoveClosed(): Promise<void> {
    const pending = removal;
    removal = null;
    const next = pending === null ? null : await pending;
    await nextTick();
    if (next !== null) strip.value?.focusItem(next);
    else page.value?.querySelector<HTMLElement>("[data-bot-remove]")?.focus();
}

function openProfile(): void {
    const bot = props.model.current.value;
    if (bot !== null) emit("open-profile", bot.profile);
}

/** 编辑区、资源管理器在设置窗口后面：东西打开了，窗口就让开。 */
function leaveIfShown(shown: boolean): void {
    if (shown) emit("leave");
}

function openPersona(): void {
    const bot = props.model.current.value;
    if (bot !== null) void props.memory?.openPersona(bot.id).then(leaveIfShown);
}

function revealMemory(): void {
    const bot = props.model.current.value;
    if (bot !== null) void props.memory?.revealMemory(bot.id).then(leaveIfShown);
}
</script>

<template>
    <div ref="page" class="bot-page" :data-state="model.state.value" data-bot-settings>
        <div v-if="model.state.value === 'loading'" class="bot-page__state" role="status" aria-busy="true">
            <Spinner />
            <p>{{ t("page.loading") }}</p>
        </div>
        <div v-else-if="model.state.value === 'failed'" class="bot-page__state" role="alert">
            <span class="i-lucide-circle-alert bot-page__state-icon" aria-hidden="true" />
            <p>{{ loadFailedText(model.failedCode.value ?? "", t) }}</p>
            <Button size="sm" variant="secondary" data-bot-settings-retry @click="model.retry()">{{ t("page.retry") }}</Button>
        </div>
        <div v-else-if="model.state.value === 'empty' || model.current.value === null" class="bot-page__state">
            <p>{{ t("page.empty") }}</p>
            <Button size="sm" variant="primary" icon-class="i-lucide-plus" data-bot-create="empty" @click="openCreate">{{ t("page.create") }}</Button>
        </div>
        <template v-else>
            <BotStrip ref="strip" class="bot-page__strip" :items="items" :current="model.current.value.id" @select="model.select" @create="openCreate" />
            <SettingsGroup>
                <!-- 卡片只有这一个直接子元素：头与末尾的删除不要行间的线，几行设置之间的线自己画。 -->
                <div class="bot-page__detail" data-bot-detail>
                    <BotIdentity
                        ref="identity"
                        :name="model.name.value"
                        :stored-name="model.current.value.name"
                        :avatar="avatarSource(model.current.value)"
                        :avatar-state="model.avatarState.value"
                        :can-reset="model.current.value.avatar.custom"
                        :error="error"
                        :removing="model.removing.value"
                        @name-focus="model.nameFocus()"
                        @name-input="model.nameInput"
                        @name-blur="model.nameBlur()"
                        @name-enter="model.nameEnter()"
                        @name-cancel="model.nameCancel()"
                        @upload="chooseFile"
                        @reset="void model.resetAvatar()"
                    />
                    <!-- 删除进行中这个 bot 的详情不能编辑（输出 26）：几行整块 inert、淡下去，直到回执与列表跟上。 -->
                    <div class="bot-page__groups" :class="{'is-removing': model.removing.value}" :inert="model.removing.value" :aria-busy="model.removing.value ? 'true' : undefined" data-bot-groups>
                        <BotMainGroup
                            :profile="model.profile.value"
                            :profiles="model.profileOptions.value"
                            :profile-locked="model.profileLocked.value"
                            :profile-error="profileError"
                            :main="model.main.value"
                            :control="model.approvalControl.value ?? undefined"
                            :report="reportApproval"
                            @profile="(key) => void model.setProfile(key)"
                            @open-profile="openProfile"
                            @retry="model.retryMain()"
                        />
                        <BotMemoryGroup v-if="memory !== undefined" @open-persona="openPersona" @reveal-memory="revealMemory" />
                    </div>
                    <div class="bot-page__foot">
                        <Tooltip :text="t('remove.keepOne')" :disabled="model.canRemove.value">
                            <Button
                                class="bot-page__remove"
                                :class="{'is-blocked': !model.canRemove.value, 'is-busy': model.removing.value}"
                                size="sm"
                                variant="danger-ghost"
                                :aria-disabled="removeBlocked ? 'true' : undefined"
                                :aria-busy="model.removing.value ? 'true' : undefined"
                                :aria-describedby="model.canRemove.value ? undefined : keepOneId"
                                data-bot-remove
                                @click="openRemove"
                            >
                                <Spinner v-if="model.removing.value" size="sm" />
                                <span class="bot-page__remove-label">{{ t("remove.button", {name: model.current.value.name}) }}</span>
                            </Button>
                        </Tooltip>
                        <span v-if="!model.canRemove.value" :id="keepOneId" hidden>{{ t("remove.keepOne") }}</span>
                    </div>
                </div>
            </SettingsGroup>
            <input ref="fileInput" type="file" accept="image/png,image/jpeg,image/webp" class="bot-page__file" tabindex="-1" aria-hidden="true" data-bot-avatar-file @change="onFileChosen" />
            <AvatarCropDialog v-model:open="cropOpen" :source="crop" @use="onCropUse" @closed="onCropClosed" />
        </template>
        <NewBotDialog
            v-model:open="createOpen"
            :presets="model.presets.value"
            :preset-avatar="presetAvatar"
            :busy="creating"
            :status="createStatus"
            @create="onCreate"
            @retry="model.loadPresets()"
            @edit="createStatus = ''"
            @closed="onCreateClosed"
        />
        <AlertDialog
            v-if="removeTarget !== null"
            v-model:open="removeOpen"
            tone="danger"
            :title="t('remove.title', {name: removeTarget.name})"
            :description="t('remove.description')"
            :confirm-label="t('remove.confirm')"
            @confirm="confirmRemove"
            @closed="onRemoveClosed"
        />
    </div>
</template>

<style scoped>
.bot-page {
    min-width: 0;
}

.bot-page__state {
    display: flex;
    min-height: 200px;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    font-size: var(--text-sm);
    color: var(--text-muted);
}

.bot-page__state p {
    margin: 0;
}

.bot-page__state-icon {
    width: 20px;
    height: 20px;
    color: var(--status-danger);
}

.bot-page__strip {
    margin-bottom: var(--space-5);
}

.bot-page__groups {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.bot-page__groups.is-removing {
    opacity: 0.5;
}

.bot-page__groups > * + * {
    border-top: var(--border-w) solid var(--divider);
}

.bot-page__foot {
    display: flex;
    justify-content: flex-end;
    padding-bottom: var(--space-4);
}

/* 按钮自己的内边距往外让出去，字与上面几行控件的右缘对齐。 */
.bot-page__remove {
    max-width: 100%;
    margin-right: calc(var(--space-4) * -1);
}

.bot-page__remove-label {
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}

/* 只剩一个：看起来停用，但仍能聚焦、悬停出原因。 */
.bot-page__remove.is-blocked {
    opacity: 0.4;
    cursor: not-allowed;
}

.bot-page__remove.is-busy {
    cursor: progress;
}

/* 选文件框只经头像菜单打开，输入框本身不显示也不进 Tab 序。 */
.bot-page__file {
    display: none;
}
</style>
