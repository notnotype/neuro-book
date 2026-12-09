<script setup lang="ts">
/**
 * 账号站 `profile` 资料分节（w00062-t01 r5）。
 * - 上卡（扉页式身份卡）：与小说站 `NovelsShellMeProfile` 同源——72px 圆形头像（支持图片与加载失败/留空回退名字首字）、
 *   正下方 ghost“更换”按钮（点击在纸内就地展开头像网址行）、28px 宋体显示名（全页唯一字号例外）、
 *   `@用户名 · 某年某月加入` 单行辅助信息（仅管理员追加 ` · 管理员`）、32px 短细横线与 14px 楷体签名；
 *   编辑显示名、签名或头像网址时实时联动。用户名只在此处以文字呈现，不再画成只读灰框。
 * - 下卡（编辑表单卡）：与小说站 `NovelsShellMeSettings` 同源——单张纸内以 `--divider` 按可见范围分
 *   “公开资料”（显示名、个人网站、签名）与“仅自己可见”（邮箱，保留待补徽标占位）两组；
 *   统一 72px 左定宽标签 + 24px 间距（与上卡 72px 头像 + 24px 间距同轴），输入框按内容定宽；
 *   底栏仅保留一个实底“保存”按钮与常驻状态槽，保存后显示“已保存”且纸面高度不变。
 * - 字段校验规则对照 `packages/nb-site-identity-contract/src/field-rules.ts` 与 `ProfileSection.vue`。
 */
import {Badge, Button, Input, Textarea} from "@notnotype/nb-ui/components";
import {computed, nextTick, onMounted, reactive, ref, useId, useTemplateRef, watch} from "vue";

import NovelsShellSectionCard from "./NovelsShellSectionCard.vue";
import {resolveSampleAvatarSrc, type ShellUser} from "./samples";

export interface AccountProfileSavePayload {
    readonly displayName: string;
    readonly email: string | null;
    readonly emailPending: boolean;
    readonly website: string | null;
    readonly avatarUrl: string | null;
    readonly bio: string | null;
}

type ProfileField = "displayName" | "email" | "website" | "avatarUrl" | "bio";

const FIELDS: readonly ProfileField[] = ["displayName", "avatarUrl", "website", "bio", "email"];

// 字段规则常量（同步自 packages/nb-site-identity-contract/src/field-rules.ts）
const DISPLAY_NAME_MIN = 1;
const DISPLAY_NAME_MAX = 50;
const EMAIL_MAX = 254;
const EMAIL_RULE = new RegExp(
    "^(?=.{1,254}$)(?!.*\\.[Ii][Nn][Vv][Aa][Ll][Ii][Dd]$)[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$",
    "u",
);
const WEB_URL_MAX = 500;
const WEB_URL_FORBIDDEN = "\\s\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u202A-\\u202E\\u2066-\\u2069";
const WEB_URL_PREFIX = new RegExp(`^(?=[^${WEB_URL_FORBIDDEN}]{1,500}$)[Hh][Tt][Tt][Pp][Ss]?://`, "u");
const BIO_MAX = 200;

function codePointLength(value: string): number {
    let count = 0;
    for (const _ of value) count += 1;
    return count;
}

function isWebUrl(value: string): boolean {
    if (!WEB_URL_PREFIX.test(value)) return false;
    const parsed = URL.parse(value);
    return parsed !== null && (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.host !== "";
}

function firstGlyph(displayName: string, username: string): string {
    const trimmed = displayName.trim();
    const source = trimmed !== "" ? trimmed : username.trim();
    for (const ch of source) {
        return /^[a-z]$/u.test(ch) ? ch.toUpperCase() : ch;
    }
    return "?";
}

const props = withDefaults(
    defineProps<{
        /** 当前账号已保存资料。 */
        user: ShellUser;
        /** 是否处于邮箱待补状态（无邮箱账号显示“待补”徽标）。 */
        emailPending?: boolean;
        /** 外壳透传的次要提示（无表单状态时回退显示）。 */
        notice?: string;
        /** 卡外页标题 id，供扉页身份卡 aria-labelledby 引用。 */
        headingId?: string;
    }>(),
    {
        emailPending: false,
        notice: "",
        headingId: "sa-heading-profile",
    },
);

const emit = defineEmits<{
    (event: "save", payload: AccountProfileSavePayload): void;
}>();

const idPrefix = useId();
const formId = `${idPrefix}-form`;
const avatarPanelId = `${idPrefix}-avatar-panel`;
const avatarInputId = `${idPrefix}-avatar-url`;
const displayNameInputId = `${idPrefix}-display-name`;
const websiteInputId = `${idPrefix}-website`;
const bioInputId = `${idPrefix}-bio`;
const emailInputId = `${idPrefix}-email`;
const publicGroupId = `${idPrefix}-group-public`;
const privateGroupId = `${idPrefix}-group-private`;

function snapshotFromUser(user: ShellUser): Record<ProfileField, string> {
    return {
        displayName: user.displayName,
        email: user.email ?? "",
        website: user.website,
        avatarUrl: user.avatarUrl ?? "",
        bio: user.bio,
    };
}

const baseline = reactive<Record<ProfileField, string>>(snapshotFromUser(props.user));
const draft = reactive<Record<ProfileField, string>>(snapshotFromUser(props.user));
const touched = reactive<Record<ProfileField, boolean>>({
    displayName: false,
    email: false,
    website: false,
    avatarUrl: false,
    bio: false,
});

const savedStatus = ref(false);
const avatarEditorOpen = ref(false);
const avatarLoaded = ref(false);
const avatarLoadError = ref(false);
const avatarImgRef = useTemplateRef<HTMLImageElement>("avatarImgRef");

// 账号切换（例如 Lab 控制条切换身份或场景重置）时重置草稿；同一账号保存回写只同步未改动字段。
watch(
    () => props.user,
    (next, prev) => {
        const nextSnap = snapshotFromUser(next);
        if (prev === undefined || next.id !== prev.id) {
            Object.assign(baseline, nextSnap);
            Object.assign(draft, nextSnap);
            for (const field of FIELDS) touched[field] = false;
            savedStatus.value = false;
            avatarEditorOpen.value = false;
            return;
        }
        const prevSnap = snapshotFromUser(prev);
        for (const field of FIELDS) {
            if (draft[field] === prevSnap[field]) {
                draft[field] = nextSnap[field];
            }
            baseline[field] = nextSnap[field];
        }
    },
);

// ---- 校验规则（与线上 ProfileSection.vue 一致） ----

function validateField(field: ProfileField): string | undefined {
    switch (field) {
        case "displayName": {
            // 显示名不去首尾空白，1 到 50 个码点。
            const len = codePointLength(draft.displayName);
            return len < DISPLAY_NAME_MIN || len > DISPLAY_NAME_MAX ? "显示名要 1 到 50 个字" : undefined;
        }
        case "email": {
            // 原本没有邮箱时留空表示暂未补填；已有邮箱的账号不能清空。
            if (draft.email === "") {
                return props.user.email === undefined ? undefined : "邮箱不能留空";
            }
            return EMAIL_RULE.test(draft.email) ? undefined : "邮箱的写法不对";
        }
        case "website":
            return draft.website === "" || isWebUrl(draft.website)
                ? undefined
                : "地址要以 http:// 或 https:// 开头，至多 500 个字符";
        case "avatarUrl":
            return draft.avatarUrl === "" || isWebUrl(draft.avatarUrl)
                ? undefined
                : "地址要以 http:// 或 https:// 开头，至多 500 个字符";
        case "bio":
            return codePointLength(draft.bio) > BIO_MAX ? "签名至多 200 个字" : undefined;
    }
}

const fieldErrors = computed<Record<ProfileField, string | undefined>>(() => ({
    displayName: validateField("displayName"),
    avatarUrl: validateField("avatarUrl"),
    website: validateField("website"),
    bio: validateField("bio"),
    email: validateField("email"),
}));

const firstVisibleError = computed<string | undefined>(() => {
    for (const field of FIELDS) {
        if (touched[field] && fieldErrors.value[field] !== undefined) {
            return fieldErrors.value[field];
        }
    }
    return undefined;
});

function visibleFieldError(field: ProfileField): string | undefined {
    return touched[field] ? fieldErrors.value[field] : undefined;
}

function isFieldInvalid(field: ProfileField): boolean {
    return visibleFieldError(field) !== undefined;
}

function fieldErrorId(field: ProfileField): string | undefined {
    return isFieldInvalid(field) ? `${idPrefix}-err-${field}` : undefined;
}

const isDirty = computed(() => FIELDS.some((field) => draft[field] !== baseline[field]));
const hasAnyError = computed(() => FIELDS.some((field) => fieldErrors.value[field] !== undefined));
const canSave = computed(() => isDirty.value && !hasAnyError.value);

const bioLength = computed(() => codePointLength(draft.bio));
const bioOverLimit = computed(() => bioLength.value > BIO_MAX);

const pendingBadgeShown = computed(() => props.emailPending && draft.email === "");

const statusText = computed(() => {
    if (firstVisibleError.value !== undefined) return firstVisibleError.value;
    if (savedStatus.value) return "已保存";
    return props.notice;
});

const statusTone = computed<"neutral" | "success" | "danger">(() => {
    if (firstVisibleError.value !== undefined) return "danger";
    if (savedStatus.value) return "success";
    return "neutral";
});

// ---- 扉页身份区实时预览 ----

const previewDisplayNameEmpty = computed(() => draft.displayName.trim() === "");
const previewDisplayName = computed(() => (previewDisplayNameEmpty.value ? props.user.username : draft.displayName));
const avatarInitial = computed(() => firstGlyph(draft.displayName, props.user.username));
const previewBio = computed(() => draft.bio.trim());

const joinedLabel = computed(() => {
    const parts = props.user.joinedAt.split("-");
    if (parts.length >= 2) {
        const month = Number.parseInt(parts[1] ?? "1", 10);
        return `${parts[0]} 年 ${month} 月加入`;
    }
    return `${props.user.joinedAt} 加入`;
});

const identityMetaLine = computed(() => {
    const parts = [`@${props.user.username}`, joinedLabel.value];
    if (props.user.role === "admin") parts.push("管理员");
    return parts.join(" · ");
});

const validAvatarUrl = computed(() => (draft.avatarUrl !== "" && isWebUrl(draft.avatarUrl) ? draft.avatarUrl : ""));
const resolvedAvatarSrc = computed(() => (validAvatarUrl.value !== "" ? resolveSampleAvatarSrc(validAvatarUrl.value) : ""));
const showAvatarImg = computed(() => resolvedAvatarSrc.value !== "" && !avatarLoadError.value);

const avatarState = computed<"image" | "loading" | "fallback">(() => {
    if (!showAvatarImg.value) return "fallback";
    return avatarLoaded.value ? "image" : "loading";
});

function syncCachedAvatarImage(): void {
    const img = avatarImgRef.value;
    if (img === null || !showAvatarImg.value) return;
    if (img.complete) {
        if (img.naturalWidth > 0) {
            avatarLoaded.value = true;
            avatarLoadError.value = false;
        } else {
            avatarLoaded.value = false;
            avatarLoadError.value = true;
        }
    }
}

watch(resolvedAvatarSrc, (next, prev) => {
    if (next === prev) return;
    avatarLoaded.value = false;
    avatarLoadError.value = false;
    if (next !== "") {
        void nextTick(syncCachedAvatarImage);
    }
});

onMounted(() => {
    syncCachedAvatarImage();
});

function onAvatarLoad(): void {
    avatarLoaded.value = true;
    avatarLoadError.value = false;
}

function onAvatarError(): void {
    avatarLoaded.value = false;
    avatarLoadError.value = true;
}

function toggleAvatarEditor(): void {
    avatarEditorOpen.value = !avatarEditorOpen.value;
    if (avatarEditorOpen.value) {
        void nextTick(() => {
            const el = document.getElementById(avatarInputId);
            if (el instanceof HTMLInputElement) el.focus();
        });
    }
}

function onFieldInput(field: ProfileField): void {
    if (savedStatus.value) savedStatus.value = false;
    // 已标红的字段在改到合法后立刻解除标红。
    if (touched[field] && fieldErrors.value[field] === undefined) {
        touched[field] = false;
    }
}

function isProfileFieldName(name: string): name is ProfileField {
    return (FIELDS as readonly string[]).includes(name);
}

function onFormFocusOut(event: FocusEvent): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
    if (!isProfileFieldName(target.name)) return;
    const field = target.name;
    // 只有改动过或非空字段在离开时提示规则错误，避免刚切过空格就标红。
    if (draft[field] !== "" || draft[field] !== baseline[field]) {
        touched[field] = fieldErrors.value[field] !== undefined;
    }
}

function save(): void {
    if (hasAnyError.value) {
        for (const field of FIELDS) {
            if (fieldErrors.value[field] !== undefined) {
                touched[field] = true;
            }
        }
        if (fieldErrors.value.avatarUrl !== undefined) {
            avatarEditorOpen.value = true;
        }
        return;
    }
    if (!isDirty.value) return;

    const normalizedEmail = draft.email === "" ? null : draft.email.toLowerCase();
    if (normalizedEmail !== null) {
        draft.email = normalizedEmail;
    }
    Object.assign(baseline, {
        displayName: draft.displayName,
        email: draft.email,
        website: draft.website,
        avatarUrl: draft.avatarUrl,
        bio: draft.bio,
    });
    for (const field of FIELDS) touched[field] = false;
    savedStatus.value = true;

    emit("save", {
        displayName: draft.displayName,
        email: normalizedEmail,
        emailPending: normalizedEmail === null ? props.emailPending : false,
        website: draft.website === "" ? null : draft.website,
        avatarUrl: draft.avatarUrl === "" ? null : draft.avatarUrl,
        bio: draft.bio === "" ? null : draft.bio,
    });
}
</script>

<template>
    <form
        :id="formId"
        class="sap-stack"
        novalidate
        data-account-profile-form
        @submit.prevent="save"
        @focusout="onFormFocusOut"
    >
        <!-- 上卡：扉页式身份卡（与小说站账号资料同源，72px 头像 + 24px 间距） -->
        <NovelsShellSectionCard
            id="profile-identity"
            :aria-labelledby="props.headingId"
            padding="spacious"
        >
            <div class="sap-frontispiece">
                <div class="sap-avatar-col">
                    <div
                        class="sap-avatar select-none"
                        :class="{'has-image': avatarState === 'image'}"
                        :data-avatar-state="avatarState"
                        aria-hidden="true"
                    >
                        <span
                            class="sap-avatar__glyph"
                            :class="{'is-hidden': avatarState === 'image'}"
                            data-account-avatar-glyph
                        >
                            {{ avatarInitial }}
                        </span>
                        <img
                            v-if="showAvatarImg"
                            ref="avatarImgRef"
                            class="sap-avatar__img"
                            :class="{'is-loaded': avatarLoaded}"
                            :src="resolvedAvatarSrc"
                            alt=""
                            data-account-avatar-img
                            @load="onAvatarLoad"
                            @error="onAvatarError"
                        />
                    </div>
                    <Button
                        variant="ghost"
                        size="sm"
                        class="sap-avatar-btn"
                        :aria-expanded="avatarEditorOpen ? 'true' : 'false'"
                        :aria-controls="avatarPanelId"
                        data-account-avatar-toggle
                        @click="toggleAvatarEditor"
                    >
                        {{ avatarEditorOpen ? "收起" : "更换" }}
                    </Button>
                </div>

                <div class="sap-identity">
                    <p
                        class="sap-name select-text"
                        :class="{'is-empty': previewDisplayNameEmpty}"
                        data-account-preview-name
                    >
                        {{ previewDisplayName }}
                    </p>
                    <p class="sap-meta tabular-nums select-text" data-account-preview-meta>
                        {{ identityMetaLine }}
                    </p>
                    <span class="sap-colophon-rule" aria-hidden="true" />
                    <p
                        class="sap-bio select-text"
                        :class="{'is-empty': previewBio === ''}"
                        data-account-preview-bio
                    >
                        {{ previewBio || "尚未填写个人签名。" }}
                    </p>
                </div>
            </div>

            <Transition name="sap-reveal">
                <div
                    v-if="avatarEditorOpen"
                    :id="avatarPanelId"
                    class="sap-avatar-editor"
                    data-account-avatar-editor
                >
                    <div class="sap-form-row">
                        <label class="sap-form-row__label select-none" :for="avatarInputId">头像网址</label>
                        <div class="sap-field sap-field--wide">
                            <Input
                                :id="avatarInputId"
                                v-model="draft.avatarUrl"
                                name="avatarUrl"
                                inputmode="url"
                                autocomplete="photo"
                                clearable
                                :maxlength="WEB_URL_MAX"
                                :invalid="isFieldInvalid('avatarUrl')"
                                :aria-describedby="fieldErrorId('avatarUrl')"
                                placeholder="https://"
                                data-account-input="avatarUrl"
                                @update:model-value="onFieldInput('avatarUrl')"
                            />
                            <span
                                v-if="visibleFieldError('avatarUrl')"
                                :id="fieldErrorId('avatarUrl')"
                                class="sr-only"
                            >
                                {{ visibleFieldError("avatarUrl") }}
                            </span>
                        </div>
                    </div>
                </div>
            </Transition>
        </NovelsShellSectionCard>

        <!-- 下卡：编辑资料（按“谁看得到”用分隔线分为公开资料与仅自己可见两组） -->
        <NovelsShellSectionCard
            id="profile"
            aria-label="编辑资料"
            :status-text="statusText"
            :status-tone="statusTone"
            actions-inset="96px"
        >
            <section class="sap-group" :aria-labelledby="publicGroupId">
                <div class="sap-group__head select-none">
                    <h2 :id="publicGroupId" class="sap-group__title">公开资料</h2>
                </div>

                <div class="sap-fields">
                    <div class="sap-form-row">
                        <label class="sap-form-row__label select-none" :for="displayNameInputId">显示名</label>
                        <div class="sap-field sap-field--name">
                            <Input
                                :id="displayNameInputId"
                                v-model="draft.displayName"
                                name="displayName"
                                autocomplete="nickname"
                                :invalid="isFieldInvalid('displayName')"
                                :aria-describedby="fieldErrorId('displayName')"
                                data-account-input="displayName"
                                @update:model-value="onFieldInput('displayName')"
                            />
                            <span
                                v-if="visibleFieldError('displayName')"
                                :id="fieldErrorId('displayName')"
                                class="sr-only"
                            >
                                {{ visibleFieldError("displayName") }}
                            </span>
                        </div>
                    </div>

                    <div class="sap-form-row">
                        <label class="sap-form-row__label select-none" :for="websiteInputId">个人网站</label>
                        <div class="sap-field sap-field--wide">
                            <Input
                                :id="websiteInputId"
                                v-model="draft.website"
                                name="website"
                                inputmode="url"
                                autocomplete="url"
                                :maxlength="WEB_URL_MAX"
                                :invalid="isFieldInvalid('website')"
                                :aria-describedby="fieldErrorId('website')"
                                placeholder="https://"
                                data-account-input="website"
                                @update:model-value="onFieldInput('website')"
                            />
                            <span
                                v-if="visibleFieldError('website')"
                                :id="fieldErrorId('website')"
                                class="sr-only"
                            >
                                {{ visibleFieldError("website") }}
                            </span>
                        </div>
                    </div>

                    <div class="sap-form-row sap-form-row--top">
                        <label class="sap-form-row__label sap-form-row__label--top select-none" :for="bioInputId">签名</label>
                        <div class="sap-field sap-field--wide sap-counted-stack">
                            <Textarea
                                :id="bioInputId"
                                v-model="draft.bio"
                                name="bio"
                                :rows="2"
                                autosize
                                :max-rows="6"
                                :invalid="isFieldInvalid('bio')"
                                :aria-describedby="fieldErrorId('bio')"
                                class="sap-textarea"
                                data-account-input="bio"
                                @update:model-value="onFieldInput('bio')"
                            />
                            <span
                                class="sap-field-count tabular-nums select-none"
                                :class="{'is-error': bioOverLimit}"
                                data-account-bio-count
                            >
                                {{ bioLength }} / {{ BIO_MAX }}
                            </span>
                            <span
                                v-if="visibleFieldError('bio')"
                                :id="fieldErrorId('bio')"
                                class="sr-only"
                            >
                                {{ visibleFieldError("bio") }}
                            </span>
                        </div>
                    </div>
                </div>
            </section>

            <section class="sap-group sap-group--divided" :aria-labelledby="privateGroupId">
                <div class="sap-group__head select-none">
                    <h2 :id="privateGroupId" class="sap-group__title">仅自己可见</h2>
                </div>

                <div class="sap-fields">
                    <div class="sap-form-row">
                        <label class="sap-form-row__label select-none" :for="emailInputId">邮箱</label>
                        <div class="sap-field sap-field--email">
                            <Input
                                :id="emailInputId"
                                v-model="draft.email"
                                name="email"
                                inputmode="email"
                                autocomplete="email"
                                :maxlength="EMAIL_MAX"
                                :invalid="isFieldInvalid('email')"
                                :aria-describedby="fieldErrorId('email')"
                                data-account-input="email"
                                @update:model-value="onFieldInput('email')"
                            >
                                <!-- 徽标常驻占位，有邮箱或已输入时仅隐藏，输入框内宽不抖动。 -->
                                <template #suffix>
                                    <Badge
                                        class="sap-pending-badge"
                                        :class="{'is-shown': pendingBadgeShown}"
                                        tone="warning"
                                        variant="soft"
                                        size="md"
                                        :aria-hidden="pendingBadgeShown ? undefined : 'true'"
                                        data-account-email-pending
                                    >
                                        待补
                                    </Badge>
                                </template>
                            </Input>
                            <span
                                v-if="visibleFieldError('email')"
                                :id="fieldErrorId('email')"
                                class="sr-only"
                            >
                                {{ visibleFieldError("email") }}
                            </span>
                        </div>
                    </div>
                </div>
            </section>

            <template #actions>
                <Button
                    variant="primary"
                    size="md"
                    type="submit"
                    :form="formId"
                    :disabled="!canSave"
                    data-account-save-profile
                >
                    保存
                </Button>
            </template>
        </NovelsShellSectionCard>
    </form>
</template>

<style scoped>
.sap-stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
}

/* ---- 上卡：扉页式身份区（72px 头像 + 24px 间距，与下卡 72px 标签 + 24px 间距同轴） ---- */

.sap-frontispiece {
    display: grid;
    grid-template-columns: 72px minmax(0, 1fr);
    align-items: start;
    gap: 24px;
}

.sap-avatar-col {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
}

.sap-avatar {
    position: relative;
    display: grid;
    flex: none;
    place-items: center;
    width: 72px;
    height: 72px;
    overflow: hidden;
    border-radius: var(--radius-pill);
    background-color: var(--accent-bg);
    color: var(--accent-text);
    font-family: var(--font-display);
    font-weight: var(--weight-medium);
    line-height: 1;
}

.sap-avatar.has-image {
    box-shadow: inset 0 0 0 var(--border-w) var(--divider);
}

.sap-avatar__glyph {
    font-size: calc(var(--text-xl) * 1.4);
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.sap-avatar__glyph.is-hidden {
    opacity: 0;
    visibility: hidden;
}

.sap-avatar__img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.sap-avatar__img.is-loaded {
    opacity: 1;
}

.sap-avatar-btn {
    max-width: 100%;
}

.sap-identity {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    min-width: 0;
    padding-top: 2px;
}

/* 全页唯一字号例外：28px 宋体（500），与小说站资料页一致。 */
.sap-name {
    margin: 0;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: calc(var(--text-xl) * 1.4);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
    overflow-wrap: anywhere;
}

.sap-meta {
    margin: 8px 0 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
}

.sap-colophon-rule {
    display: block;
    width: 32px;
    height: var(--border-w);
    margin-block: 16px;
    background-color: var(--page-rule);
}

.sap-bio {
    margin: 0;
    max-width: 34em;
    color: var(--text-secondary);
    font-family: var(--font-emphasis);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    overflow-wrap: anywhere;
}

.is-empty {
    color: var(--text-muted);
}

/* ---- 扉页内就地展开的头像网址输入行 ---- */

.sap-avatar-editor {
    margin-top: 22px;
    padding-top: 20px;
    border-top: var(--border-w) solid var(--divider);
}

.sap-reveal-enter-active,
.sap-reveal-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout), transform var(--motion-base) var(--ease-layout);
}

.sap-reveal-enter-from,
.sap-reveal-leave-to {
    opacity: 0;
    transform: translateY(-4px);
}

/* ---- 下卡：按可见范围分组的表单（与小说站设置页同源） ---- */

.sap-group {
    display: flex;
    flex-direction: column;
    gap: 16px;
}

.sap-group--divided {
    margin-top: 24px;
    padding-top: 22px;
    border-top: var(--border-w) solid var(--divider);
}

.sap-group__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-height: var(--control-h-sm);
}

.sap-group__title {
    margin: 0;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
}

.sap-fields {
    display: flex;
    flex-direction: column;
    gap: 14px;
}

.sap-form-row {
    display: grid;
    grid-template-columns: 72px minmax(0, 1fr);
    align-items: center;
    gap: 24px;
    min-height: var(--control-h-md);
}

.sap-form-row--top {
    align-items: start;
}

.sap-form-row__label {
    color: var(--text-secondary);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    white-space: nowrap;
}

.sap-form-row__label--top {
    padding-top: 7px;
}

/* 按内容定宽：显示名约 20 个字宽，邮箱中等偏宽（含待补徽标占位），网址与签名占满控件列。 */
.sap-field {
    width: 100%;
    min-width: 0;
}

.sap-field--name {
    max-width: calc(20em + 32px);
}

.sap-field--email {
    max-width: 384px;
}

.sap-field--wide {
    max-width: 100%;
}

.sap-counted-stack {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.sap-field-count {
    align-self: flex-end;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    text-align: right;
    white-space: nowrap;
}

.sap-field-count.is-error {
    color: var(--status-danger);
}

.sap-textarea {
    resize: none;
}

.sap-pending-badge {
    visibility: hidden;
    opacity: 0;
    transition: opacity var(--motion-base) var(--ease-layout), visibility 0s linear var(--motion-base);
}

.sap-pending-badge.is-shown {
    visibility: visible;
    opacity: 1;
    transition: opacity var(--motion-base) var(--ease-layout), visibility 0s;
}

@container (max-width: 560px) {
    .sap-form-row {
        grid-template-columns: minmax(0, 1fr);
        gap: 6px;
        min-height: 0;
    }

    .sap-form-row__label--top {
        padding-top: 0;
    }

    .sap-field--name,
    .sap-field--email {
        max-width: none;
    }
}

@container (max-width: 520px) {
    .sap-frontispiece {
        grid-template-columns: 56px minmax(0, 1fr);
        gap: 16px;
    }

    .sap-avatar {
        width: 56px;
        height: 56px;
    }
}

@media (prefers-reduced-motion: reduce) {
    .sap-avatar__glyph,
    .sap-avatar__img,
    .sap-pending-badge,
    .sap-reveal-enter-active,
    .sap-reveal-leave-active {
        transition-duration: 0ms;
    }

    .sap-reveal-enter-from,
    .sap-reveal-leave-to {
        transform: none;
    }
}
</style>
