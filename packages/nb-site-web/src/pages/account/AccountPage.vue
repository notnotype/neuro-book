<script setup lang="ts">
/**
 * 账号页（t10 计划 3.12；w00037 t14 第 1 条起每节一个子页面 `/account/<节>`）：品牌、导航与账号菜单在站点外壳里（`../SiteShell.vue`），
 * 这里只画当前那一节。五节是同一条路由，节与节之间切换时本组件不重建，进页时取到的列表留着，各节在自己的操作之后重取自己那一份。
 * 节与节之间的过渡在这里做（外壳按路由名换页，看不到换节）；旧的一节离开时告诉外壳，它那时才回到顶上。
 *
 * - 页面级的加载（计划 3.1）：四份列表（`account-lists.ts`）与 `meta` 都回来了才画；超过 200 毫秒才显示“正在载入”，列表失败时
 *   同一位置写原因与重试。`meta` 决定“登录与安全”列出哪几个上游，晚到时那几行会消失，所以一起等；它失败不挡页面，
 *   这时没关联的上游照样列出。
 * - 社交关联回来时上游把人带到 `/account/security`，没完成时带 `social_error=<码>`（`site.accounts` 输出 23）：交给“登录与安全”一节
 *   写在它的状态行，把参数从地址去掉。地址是别的节时（旧的 `/account?social_error=` 先跳到了资料）一并换到“登录与安全”。
 */

import {SOCIAL_ERROR_PARAM} from "@notnotype/nb-site-identity-contract/constants";
import {PageTransition} from "@notnotype/nb-site-shell/transition";
import {Button, Spinner} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, inject, onBeforeUnmount, onMounted, shallowRef, watch} from "vue";
import {useRoute, useRouter} from "vue-router";

import {failureText} from "../../http/failure-text";
import {useSite} from "../../context";
import {useSiteText} from "../../text";
import {SECTION_GONE} from "../section-gone";
import {readSocialError, stripSocialError} from "../social-error";
import {usePageMeta} from "../use-meta";
import {useAccountLists} from "./account-lists";
import GrantsSection from "./GrantsSection.vue";
import InvitesSection from "./InvitesSection.vue";
import ProfileSection from "./ProfileSection.vue";
import {accountSectionOf} from "./sections";
import SecuritySection from "./SecuritySection.vue";
import SessionsSection from "./SessionsSection.vue";

/** 超过这么久还没取到才显示“正在载入”（计划 3.1“页面级的加载”）：快的时候不闪一下。 */
const LOADING_DELAY_MS = 200;

const {identity, account, clock} = useSite();
const route = useRoute();
const router = useRouter();
const t = useSiteText();
const port = useText();
const sectionGone = inject(SECTION_GONE, () => {});

const me = computed(() => (account.state.value.kind === "signed-in" ? account.state.value.me : undefined));
/** 路由表的参数正则只放五节进来，取不到时按资料画。 */
const section = computed(() => accountSectionOf(route.params.section) ?? "profile");
const lists = useAccountLists(identity);
const meta = usePageMeta(identity);
const providers = computed(() => meta.latest.value?.providers);

// ---- 页面级的加载 ----

const loadingShown = shallowRef(false);
/** 第一次取 `meta` 还没有结果（成功失败都算有结果）。之后重取不再挡页面。 */
const metaPending = shallowRef(true);
let stopLoadingDelay: (() => void) | undefined;

function stopDelay(): void {
    stopLoadingDelay?.();
    stopLoadingDelay = undefined;
}

async function load(): Promise<void> {
    stopDelay();
    loadingShown.value = false;
    stopLoadingDelay = clock.every(LOADING_DELAY_MS, () => {
        stopDelay();
        loadingShown.value = true;
    });
    const metaSettled = meta.ensure().then(() => {
        metaPending.value = false;
    });
    await Promise.all([lists.load(), metaSettled]);
    stopDelay();
    loadingShown.value = false;
}

/** 主区画哪一块：列表到了而 `meta` 还没回来时仍是“正在载入”。 */
const pageKind = computed(() => (lists.state.value.kind === "ready" && metaPending.value ? "loading" : lists.state.value.kind));

const loadFailureText = computed(() => (lists.state.value.kind === "failed" ? failureText("identity", lists.state.value.failure) : undefined));

onMounted(() => {
    void load();
});

onBeforeUnmount(stopDelay);

// ---- 社交关联回来时的 `social_error` ----

const socialError = shallowRef<string>();

watch(
    () => route.query[SOCIAL_ERROR_PARAM],
    () => {
        const code = readSocialError(route.query);
        if (code !== undefined) socialError.value = code;
        // 空的码当作没带：只去掉参数，不换节。
        stripSocialError(route, router, code === undefined ? {} : {path: "/account/security"});
    },
    {immediate: true},
);

// 原因只在刚回来的那一次显示：离开“登录与安全”再回来时不再写一遍。
watch(section, (current) => {
    if (current !== "security") socialError.value = undefined;
});

// ---- 改了密码之后重取设备 ----

/** 改密码会结束别的会话（`site.accounts` 输出 16）：设备一节不在页面上，直接重取它那一份，切过去时就是新的。失败留旧的列表。 */
function onPasswordChanged(): void {
    void lists.sessions.reload().then((result) => {
        if (!result.ok) console.warn("改了密码之后没能重取已登录的设备", result.failure);
    });
}
</script>

<template>
    <div class="account-page" data-site-page="account" :data-site-account-current="section">
        <!-- 各节画出来后页名由节的页头给；之前页面上要有一个一级标题。 -->
        <h1 v-if="pageKind !== 'ready'" class="sr-only">{{ t("account.title") }}</h1>
        <PageTransition fill @after-leave="sectionGone">
            <div v-if="pageKind === 'loading'" key="loading" class="account-state" aria-busy="true" data-site-account-loading>
                <template v-if="loadingShown">
                    <Spinner />
                    <p role="status">{{ t("account.loading") }}</p>
                </template>
            </div>
            <div v-else-if="pageKind === 'failed'" key="failed" class="account-state" role="alert" data-site-account-failed>
                <p>{{ t("account.loadFailed") }}</p>
                <p v-if="loadFailureText !== undefined" class="account-state__reason">{{ port.t(loadFailureText) }}</p>
                <Button variant="secondary" @click="load">{{ t("account.retry") }}</Button>
            </div>
            <div v-else-if="me !== undefined" :key="section" class="account-sections" data-site-account-sections>
                <ProfileSection v-if="section === 'profile'" :me="me" />
                <SecuritySection v-else-if="section === 'security'" :me="me" :identities="lists.identities" :providers="providers" :social-error="socialError" @password-changed="onPasswordChanged" />
                <SessionsSection v-else-if="section === 'sessions'" :sessions="lists.sessions" />
                <InvitesSection v-else-if="section === 'invites'" :invites="lists.invites" />
                <GrantsSection v-else :grants="lists.grants" />
            </div>
        </PageTransition>
    </div>
</template>

<style scoped>
.account-page {
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
    font-size: var(--text-md);
}

.account-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    min-height: 240px;
    color: var(--text-secondary);
    text-align: center;
}

.account-state p {
    margin: 0;
}

.account-state__reason {
    font-size: var(--text-sm);
}
</style>
