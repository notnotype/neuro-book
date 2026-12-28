<script setup lang="ts">
/**
 * “服务商与模型”里“服务商”“谁来做”两段的 Lab 场景。两段是页面不是宿主：数据模块建在内存里的远程合同替身上
 * （`models/web/lab/fake-remote.ts`），页面上下文由这里给，写失败交给窗口的通知改记进事件 tab；层能不能写固定为能。场景 id 以 `roles` 开头的画“谁来做”，
 * 其余画服务商；`-narrow` 把页面收到 560px 宽，`-readonly` 是模型服务没有运行，`-write-failed` 写方法都失败；`-focus` 的几个像对话的
 * 提示卡那样带 `focus` 打开（settings-pages.md 输出 18）：取走即清空，同设置窗口。
 */
import {Button} from "@notnotype/nb-ui/components";
import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import {onBeforeUnmount, ref} from "vue";

import ProvidersPage from "nbook/plugins/models/web/components/ProvidersPage.vue";
import RolesPage from "nbook/plugins/models/web/components/RolesPage.vue";
import {createConnectPanel} from "nbook/plugins/models/web/connect/panel-state";
import {createModelsStore} from "nbook/plugins/models/web/models-store";
import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";

import {LabFixtureControls, type LabFixtureProps, useLabEventSink} from "nbook/plugins/lab/web/scene-kit";
import {createFakeModelsRemote} from "./fake-remote";
import {SAMPLE_LOGIN_PROVIDERS, SAMPLE_SNAPSHOT} from "./sample";

const props = defineProps<LabFixtureProps>();
const record = useLabEventSink();

const empty = props.scene.includes("empty");
const chatgpt = props.scene.includes("chatgpt");
const initial = empty ? {providers: [], roles: SAMPLE_SNAPSHOT.roles.map((role) => ({...role, model: null, status: "unbound" as const})), catalog: SAMPLE_SNAPSHOT.catalog} : chatgpt ? {...SAMPLE_SNAPSHOT, providers: [...SAMPLE_LOGIN_PROVIDERS, ...SAMPLE_SNAPSHOT.providers]} : SAMPLE_SNAPSHOT;
const fake = createFakeModelsRemote(initial, {unavailable: props.scene.endsWith("-readonly")});
/** 打开授权页：记进事件；“ChatGPT 登录”场景当作被浏览器拦下，详情里显示成链接。 */
const openExternal = (href: string): "opened" | "blocked" => {
    record("openExternal", {href});
    return "blocked";
};
const failing = ref(props.scene.endsWith("-write-failed"));
fake.failWrites(failing.value);
const store = createModelsStore(fake.remote);
const connect = createConnectPanel({remote: fake.remote, clock: systemClock});
onBeforeUnmount(() => {
    store.dispose();
    connect.dispose();
});

function toggleFailing(): void {
    failing.value = !failing.value;
    fake.failWrites(failing.value);
}

const reportWriteFailure: SettingsPageContext["reportWriteFailure"] = (subject, failure) => record("reportWriteFailure", {subject, ...failure});

const FOCUS: Readonly<Record<string, string>> = {"roles-focus": "polish", "providers-focus-key": "openai", "providers-focus-add": "add", "providers-chatgpt": "chatgpt"};
const focus = ref<string | null>(FOCUS[props.scene] ?? null);
const takeFocus = (): string | null => {
    const value = focus.value;
    focus.value = null;
    return value;
};
</script>

<template>
    <div class="flex h-full w-full flex-col gap-3">
        <LabFixtureControls>
            <Button size="sm" variant="secondary" @click="toggleFailing">{{ failing ? "恢复写入" : "让写入失败" }}</Button>
        </LabFixtureControls>
        <div class="models-page-fixture" :class="{'models-page-fixture--providers': !scene.startsWith('roles'), 'models-page-fixture--narrow': scene.includes('-narrow')}">
            <RolesPage v-if="scene.startsWith('roles')" :store="store" :writable="true" :report-write-failure="reportWriteFailure" :focus="focus" :take-focus="takeFocus" data-lab-subject />
            <ProvidersPage v-else :store="store" :connect="connect" :writable="true" :report-write-failure="reportWriteFailure" :focus="focus" :take-focus="takeFocus" :open-external="openExternal" data-lab-subject />
        </div>
    </div>
</template>

<style scoped>
/* 与设置窗口右边同一种底色与栏宽：“服务商”给双栏足够宽与高，窄场景切到单列下拉。 */
.models-page-fixture {
    width: min(760px, 100%);
    padding: var(--space-5);
}

.models-page-fixture--providers {
    width: min(920px, 100%);
    height: 620px;
}

.models-page-fixture--narrow {
    width: min(560px, 100%);
}
</style>
