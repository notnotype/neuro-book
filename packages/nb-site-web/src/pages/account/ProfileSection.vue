<script setup lang="ts">
/**
 * 账号页的“资料”一节（t10 计划 3.12；`site.accounts` 输出 8；审定 D10 加“头像地址”）：显示名、邮箱、网站、头像地址、签名，
 * 用户名只读。只发改过的项（`PATCH me`）；头像、网站、签名清空时发 `null`，邮箱不能清空（合同里它不能是 `null`）。
 *
 * 版式（w00062 t01 定稿，`site.accounts` 的资料页呈现）：上面一张身份卡，下面一张表单卡。身份卡是 72px 头像、28px 名字、
 * `@用户名 · 加入时间`（管理员再加一个标记）与楷体签名，随表单里的显示名、签名实时变，头像在离开地址格之后才换（`committedAvatar`）；头像下的“更换”就地展开头像地址一行。
 * 用户名不改，只在身份卡里以文字出现。表单卡按谁看得到分“公开资料”与“仅自己可见”两组，只有“保存”是主按钮。
 * 两张卡与页头都在同一个 `<form>` 里：头像地址一格在身份卡里，输入事件、离开事件与标红后找格子都要覆盖到它。
 *
 * 没有邮箱的账号（`me.emailPending`）只在邮箱格里多一枚“待补”（t09 第 11 条）。那枚徽标的位置一直留着、有邮箱时看不见，
 * 所以两种账号的输入框一样宽、版式相同；填了字就收起来。
 *
 * 规则取自合同包的字段规则，与服务端同一条：离开一个填了字的格子时查，不合就标红、状态行写规则；保存按钮在没改过或有不合规则的项时
 * 不可用。服务端回的 `email_taken`、`validation_failed` 标对应的格子（做法同稿纸页，`form-feedback.ts`）。
 */

import {BIO, DISPLAY_NAME, EMAIL, WEB_URL, codePointLength, isWebUrl} from "@notnotype/nb-site-identity-contract/constants";
import type {MeResponse, PatchMeRequest} from "@notnotype/nb-site-identity-contract/constants";
import {SectionCard, SiteAvatar} from "@notnotype/nb-site-shell/shell";
import {Badge, Button, Field, Input, Textarea} from "@notnotype/nb-ui/components";
import {computed, nextTick, shallowRef, useTemplateRef, watch} from "vue";
import type {ShallowRef} from "vue";

import type {Failure} from "../../http/core";
import {useSite} from "../../context";
import {locale} from "../../locale";
import {siteRef, useSiteText} from "../../text";
import {useFormFeedback} from "../form-feedback";
import type {FieldRule} from "../form-feedback";
import AccountSection from "./AccountSection.vue";

type ProfileField = "displayName" | "email" | "website" | "avatarUrl" | "bio";

/** 表单里的先后：标红时焦点给最靠前的那一项。名字也是 `PATCH me` 请求体里的键（`validation_failed` 的 `fields`）。 */
const FIELDS: readonly ProfileField[] = ["displayName", "email", "website", "avatarUrl", "bio"];

const EMAIL_RULE = new RegExp(EMAIL.pattern, "u");

const props = defineProps<{me: MeResponse}>();

const {identity, account, clock} = useSite();
const t = useSiteText();

/** 资料里一项的原值，按输入框里的写法（没有的是空串）。 */
function original(me: MeResponse, field: ProfileField): string {
    return me[field] ?? "";
}

const drafts: Record<ProfileField, ShallowRef<string>> = {
    displayName: shallowRef(original(props.me, "displayName")),
    email: shallowRef(original(props.me, "email")),
    website: shallowRef(original(props.me, "website")),
    avatarUrl: shallowRef(original(props.me, "avatarUrl")),
    bio: shallowRef(original(props.me, "bio")),
};
const {displayName, email, website, avatarUrl, bio} = drafts;

// 资料换了（保存成功、别的节改了密码之后换上的新资料）：没动过的格子跟着换，正在改的格子留着他写的。
watch(
    () => props.me,
    (next, previous) => {
        for (const field of FIELDS) {
            if (drafts[field].value !== original(previous, field)) continue;
            drafts[field].value = original(next, field);
            if (field === "avatarUrl") committedAvatar.value = drafts[field].value;
        }
    },
);

/** 各项的规则；合规则回 `undefined`，否则回说明规则的那句话。 */
const RULES: Record<ProfileField, FieldRule> = {
    // 显示名不去首尾空白（字段规则），不能留空。
    displayName: () => {
        const length = codePointLength(displayName.value);
        return length < DISPLAY_NAME.minLength || length > DISPLAY_NAME.maxLength ? siteRef("account.rules.displayName") : undefined;
    },
    // 没有邮箱的账号留空就是还没填；有邮箱的不能清空（`PatchMeRequest.email` 不能是 `null`）。
    email: () => {
        if (email.value === "") return props.me.email === null ? undefined : siteRef("account.rules.emailRequired");
        return EMAIL_RULE.test(email.value) ? undefined : siteRef("account.rules.email");
    },
    website: () => (website.value === "" || isWebUrl(website.value) ? undefined : siteRef("account.rules.webUrl")),
    avatarUrl: () => (avatarUrl.value === "" || isWebUrl(avatarUrl.value) ? undefined : siteRef("account.rules.webUrl")),
    bio: () => (codePointLength(bio.value) > BIO.maxLength ? siteRef("account.rules.bio") : undefined),
};

const saving = shallowRef(false);
const form = useTemplateRef<HTMLFormElement>("form");
const feedback = useFormFeedback<ProfileField>(form, clock, {rules: RULES});
const {status, statusText, statusSpoken, fieldError} = feedback;

const pendingBadgeShown = computed(() => props.me.emailPending && email.value === "");

const changed = computed(() => FIELDS.filter((field) => drafts[field].value !== original(props.me, field)));
const broken = computed(() => FIELDS.filter((field) => RULES[field]() !== undefined));
const canSave = computed(() => changed.value.length > 0 && broken.value.length === 0 && !saving.value && !feedback.waiting.value);

/** 请求体：只放改过的项。头像、网站、签名留空是清掉（`null`）；邮箱留空的情形规则已经挡下了。 */
function patchBody(): PatchMeRequest {
    const body: {-readonly [Key in keyof PatchMeRequest]: PatchMeRequest[Key]} = {};
    for (const field of changed.value) {
        const value = drafts[field].value;
        if (field === "displayName" || field === "email") body[field] = value;
        else body[field] = value === "" ? null : value;
    }
    return body;
}

function showFailure(failure: Failure): void {
    if (!feedback.showFailure(failure) || failure.kind !== "code") return;
    switch (failure.code) {
        case "email_taken":
            void feedback.mark(["email"]);
            return;
        case "validation_failed":
            void feedback.mark(FIELDS.filter((field) => failure.fields?.includes(field) === true));
            return;
    }
}

// ---- 身份卡 ----

/** 名字留空（只剩空白）时身份卡写用户名，头像的首字也取它。 */
const previewName = computed(() => (displayName.value.trim() === "" ? props.me.username : displayName.value));
const previewBio = computed(() => bio.value.trim());
/**
 * 头像预览用的地址：只在离开地址格、按回车（`change`）、清空、换了资料时才跟上格子里的值，逐字输入时不动。图片是浏览器拿地址去取的，
 * 写到一半的地址（`https://i` 已经合规则）每个字符都会成为一次请求，把用户没有确认过的半截主机名送去解析；名字与签名的预览不碰网络，仍随输入。
 */
const committedAvatar = shallowRef(avatarUrl.value);
/** 只在地址合规则时交给头像；哪些地址真去请求图片由 `SiteAvatar` 把关（只有 `https:`）。 */
const previewAvatar = computed(() => (isWebUrl(committedAvatar.value) ? committedAvatar.value : null));

function commitAvatar(): void {
    committedAvatar.value = avatarUrl.value;
}

/** 输入框自带的清空“×”：只改值、不发 `input`，标红与预览要自己跟上，与手动删空一致。 */
function clearAvatar(): void {
    committedAvatar.value = "";
    feedback.edited("avatarUrl");
}

const joined = computed(() => t("account.profile.joined", {date: new Intl.DateTimeFormat(locale.value, {year: "numeric", month: "long"}).format(new Date(props.me.createdAt))}));
const identityMeta = computed(() => [`@${props.me.username}`, joined.value, ...(props.me.role === "admin" ? [t("account.profile.admin")] : [])].join(" · "));

const bioLength = computed(() => codePointLength(bio.value));

const avatarOpen = shallowRef(false);
const avatarEditor = useTemplateRef<HTMLElement>("avatarEditor");

function toggleAvatar(): void {
    // 地址不合规则时不收起：收起会把红框与规则说明一起藏掉，状态行却还在说它。改对、清空之后再收。
    const rule = avatarOpen.value ? RULES.avatarUrl() : undefined;
    if (rule !== undefined) {
        feedback.showRule(["avatarUrl"], rule, {focus: true});
        return;
    }
    avatarOpen.value = !avatarOpen.value;
    if (avatarOpen.value) void nextTick(() => avatarEditor.value?.querySelector("input")?.focus());
}

// 头像地址标红时（服务端说它不合规则）那一行要开着：状态行指的是它，焦点也要落在它上面。
watch(
    () => feedback.isInvalid("avatarUrl"),
    (invalid) => {
        if (invalid) avatarOpen.value = true;
    },
);

async function save(): Promise<void> {
    if (!canSave.value) return;
    saving.value = true;
    feedback.reset();
    const sent = new Map(changed.value.map((field) => [field, drafts[field].value]));
    try {
        const result = await identity.patchMe(patchBody());
        if (!result.ok) {
            showFailure(result.failure);
            return;
        }
        account.update(result.value);
        // 服务端回的才是存下的（邮箱会被转成小写）：发出去的格子换成它，否则格子里仍是原文、表单一直算有改动。请求在路上时
        // 他又改过的格子留着他写的。
        for (const [field, value] of sent) {
            if (drafts[field].value !== value) continue;
            drafts[field].value = original(result.value, field);
            if (field === "avatarUrl") commitAvatar();
        }
        feedback.showSuccess("saved", siteRef("account.saved"));
    } finally {
        saving.value = false;
    }
}
</script>

<template>
    <form id="account-profile-form" ref="form" class="account-profile" novalidate data-site-account-profile-form @submit.prevent="save" @input="feedback.onEdited" @change="feedback.onEdited" @focusout="feedback.onLeave">
        <AccountSection id="profile" :title="t('account.profile.title')" :status-text="statusText" :status-reason="status?.reason" :status-spoken="statusSpoken" :status-tone="status?.tone === 'success' ? 'success' : 'danger'" actions-inset="96px">
            <template #lead>
                <SectionCard class="account-profile__identity" data-site-account-identity-card>
                    <div class="account-profile__frontispiece">
                        <div class="account-profile__avatar-col">
                            <SiteAvatar :name="previewName" :src="previewAvatar" :size="72" data-site-account-preview-avatar />
                            <Button variant="ghost" size="sm" :aria-expanded="avatarOpen" aria-controls="account-profile-avatar-row" data-site-account-avatar-toggle @click="toggleAvatar">{{ avatarOpen ? t("account.profile.avatarClose") : t("account.profile.avatarChange") }}</Button>
                        </div>
                        <div class="account-profile__who">
                            <p class="account-profile__name" data-site-account-preview-name>{{ previewName }}</p>
                            <p class="account-profile__meta" data-site-account-preview-meta>{{ identityMeta }}</p>
                            <template v-if="previewBio !== ''">
                                <span class="account-profile__rule" aria-hidden="true"></span>
                                <p class="account-profile__bio" data-site-account-preview-bio>{{ previewBio }}</p>
                            </template>
                        </div>
                    </div>
                    <Transition name="account-profile-reveal">
                        <div v-if="avatarOpen" id="account-profile-avatar-row" ref="avatarEditor" class="account-profile__avatar-row" data-site-account-avatar-row @change="commitAvatar">
                            <Field class="account-profile__row" :label="t('account.profile.avatarUrl')" :error="fieldError('avatarUrl')">
                                <Input v-model="avatarUrl" name="avatarUrl" inputmode="url" autocomplete="photo" placeholder="https://" clearable :maxlength="WEB_URL.maxLength" @clear="clearAvatar" />
                            </Field>
                        </div>
                    </Transition>
                </SectionCard>
            </template>

            <section class="account-profile__group" aria-labelledby="account-profile-public">
                <h2 id="account-profile-public" class="account-profile__group-title">{{ t("account.profile.groupPublic") }}</h2>
                <div class="account-profile__fields">
                    <Field class="account-profile__row account-profile__row--name" :label="t('account.profile.displayName')" :error="fieldError('displayName')">
                        <Input v-model="displayName" name="displayName" autocomplete="nickname" />
                    </Field>
                    <Field class="account-profile__row" :label="t('account.profile.website')" :error="fieldError('website')">
                        <Input v-model="website" name="website" inputmode="url" autocomplete="url" placeholder="https://" :maxlength="WEB_URL.maxLength" />
                    </Field>
                    <Field class="account-profile__row account-profile__row--top" :label="t('account.profile.bio')" :error="fieldError('bio')">
                        <div class="account-profile__counted">
                            <Textarea v-model="bio" name="bio" :rows="2" autosize :max-rows="6" />
                            <span class="account-profile__count" :class="{'is-over': bioLength > BIO.maxLength}" data-site-account-bio-count>{{ bioLength }} / {{ BIO.maxLength }}</span>
                        </div>
                    </Field>
                </div>
            </section>

            <section class="account-profile__group account-profile__group--divided" aria-labelledby="account-profile-private">
                <h2 id="account-profile-private" class="account-profile__group-title">{{ t("account.profile.groupPrivate") }}</h2>
                <div class="account-profile__fields">
                    <Field class="account-profile__row account-profile__row--email" :label="t('account.profile.email')" :error="fieldError('email')">
                        <Input v-model="email" name="email" inputmode="email" autocomplete="email" :maxlength="EMAIL.maxLength">
                            <!-- 徽标一直在，没有待补时只是看不见：输入框的宽度不随有没有邮箱变。 -->
                            <template #suffix>
                                <Badge class="account-pending" :class="{'is-shown': pendingBadgeShown}" tone="warning" variant="soft" size="sm" :aria-hidden="pendingBadgeShown ? undefined : 'true'" data-site-account-email-pending>{{ t("account.profile.emailPending") }}</Badge>
                            </template>
                        </Input>
                    </Field>
                </div>
            </section>

            <template #actions>
                <Button variant="primary" type="submit" :disabled="!canSave" :loading="saving" data-site-account-save>{{ t("account.save") }}</Button>
            </template>
        </AccountSection>
    </form>
</template>

<style scoped>
/* 表单是页面的最外层：版式交给里面的 `AccountSection`，这里只让它占满一列。 */
.account-profile {
    display: flex;
    flex-direction: column;
}

/* ---- 身份卡：头像、名字、`@用户名 · 加入时间`、签名。72px 头像加 24px 间距，与下面表单的 72px 标签加 24px 间距同一根轴 ---- */

.account-profile__identity {
    container-type: inline-size;
    padding-block: 36px;
    /* 两张卡之间 16px：`AccountSection` 的列间距是 20px。 */
    margin-bottom: -4px;
}

.account-profile__frontispiece {
    display: grid;
    grid-template-columns: 72px minmax(0, 1fr);
    align-items: start;
    gap: 24px;
}

.account-profile__avatar-col {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
}

.account-profile__who {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    min-width: 0;
    padding-top: 2px;
}

/* 全页唯一的字号例外：28px，与小说站的资料页一致。 */
.account-profile__name {
    margin: 0;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: calc(var(--text-xl) * 1.4);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
    overflow-wrap: anywhere;
}

.account-profile__meta {
    margin: 8px 0 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    overflow-wrap: anywhere;
}

.account-profile__rule {
    display: block;
    width: 32px;
    height: var(--border-w);
    margin-block: 16px;
    background-color: var(--divider);
}

.account-profile__bio {
    margin: 0;
    max-width: 34em;
    color: var(--text-secondary);
    font-family: var(--font-emphasis);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    overflow-wrap: anywhere;
    /* 签名里的换行照写的样子留着。 */
    white-space: pre-line;
}

/* 头像地址一行：在身份卡里就地展开，标签与输入框的列同下面的表单。 */
.account-profile__avatar-row {
    margin-top: 22px;
    padding-top: 20px;
    border-top: var(--border-w) solid var(--divider);
}

.account-profile-reveal-enter-active,
.account-profile-reveal-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout), transform var(--motion-base) var(--ease-layout);
}

.account-profile-reveal-enter-from,
.account-profile-reveal-leave-to {
    opacity: 0;
    transform: translateY(-4px);
}

/* ---- 表单卡：按谁看得到分组，一行是 72px 的标签列加输入框 ---- */

.account-profile__group {
    display: flex;
    flex-direction: column;
    gap: 16px;
}

.account-profile__group--divided {
    margin-top: 24px;
    padding-top: 22px;
    border-top: var(--border-w) solid var(--divider);
}

.account-profile__group-title {
    display: flex;
    align-items: center;
    min-height: var(--control-h-sm);
    margin: 0;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-medium);
    line-height: var(--leading-tight);
}

.account-profile__fields {
    display: flex;
    flex-direction: column;
    gap: 14px;
}

/*
 * `Field` 的根是上下排的块：这一行把它改成左标签右控件的网格。输入框的宽度按内容定：显示名约 20 个字宽，邮箱（含待补徽标的位置）
 * 中等，网址与签名占满；`--account-profile-control` 是控件列的最大宽度。下面几条样式要压过 `Field` 自己的原子类（标题的字重、
 * 字色与 `space-y`），所以不分层。
 */
.account-profile__row {
    display: grid;
    grid-template-columns: 72px minmax(0, var(--account-profile-control, 1fr));
    align-items: center;
    column-gap: 24px;
    min-height: var(--control-h-md);
}

.account-profile__row > :deep(*) {
    margin: 0;
}

.account-profile__row > :deep([id$="-label"]) {
    color: var(--text-secondary);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    white-space: nowrap;
}

.account-profile__row--top {
    align-items: start;
}

.account-profile__row--top > :deep([id$="-label"]) {
    padding-top: 7px;
}

.account-profile__row--name {
    --account-profile-control: calc(20em + 32px);
}

.account-profile__row--email {
    --account-profile-control: 384px;
}

.account-profile__counted {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.account-profile__count {
    align-self: flex-end;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    font-variant-numeric: tabular-nums;
}

.account-profile__count.is-over {
    color: var(--status-danger);
}

/* 节窄到放不下标签列时标签放到输入框上面，头像与名字的间距收窄（`AccountSection` 与身份卡都是尺寸容器）。 */
@container (max-width: 560px) {
    .account-profile__row {
        grid-template-columns: minmax(0, 1fr);
        row-gap: 6px;
        min-height: 0;
    }

    .account-profile__row--top > :deep([id$="-label"]) {
        padding-top: 0;
    }
}

@container (max-width: 520px) {
    .account-profile__frontispiece {
        gap: 16px;
    }
}

.account-pending {
    visibility: hidden;
    opacity: 0;
    transition: opacity var(--motion-base) var(--ease-layout), visibility 0s linear var(--motion-base);
}

.account-pending.is-shown {
    visibility: visible;
    opacity: 1;
    transition: opacity var(--motion-base) var(--ease-layout), visibility 0s;
}

@media (prefers-reduced-motion: reduce) {
    .account-profile-reveal-enter-active,
    .account-profile-reveal-leave-active,
    .account-pending {
        transition-duration: 0ms;
    }

    .account-profile-reveal-enter-from,
    .account-profile-reveal-leave-to {
        transform: none;
    }
}
</style>
