<script setup lang="ts">
/**
 * 设置页“外部 Agent”的 Lab 夹具：Lab 窗口的端口不登记本插件与设置行的目录，这里另建宿主引擎、只注入给场景里的页面。
 * 场景 id 以 `english` 结尾的用英文界面；`projects-failed` 读不到书架，`copy-failed` 复制失败，场景输入给总开关、地址与窗口打开的作品。
 */
import {computed} from "vue";

import {type LabSceneInput} from "nbook/plugins/lab/web/scene-kit";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import McpServerPage from "../components/McpServerPage.vue";
import {mcpServerCatalogs} from "../text";

const props = defineProps<{scene: string; input?: LabSceneInput}>();

const engine = createHostTextEngine({locale: /(?:^|-)english$/u.test(props.scene) ? "en-US" : "zh-CN"});
engine.register("nbook.settings", settingsCatalogs.catalogs, settingsCatalogs.source);
engine.register("nbook.mcp-server", mcpServerCatalogs.catalogs, mcpServerCatalogs.source);
provideHostText(engine.port);

type Project = {readonly id: string; readonly title: string};

const SHELF: Project[] = [
    {id: "0b7c2f4e-8d51-4a8e-9f3a-2c6d1e5b7a90", title: "星瑕"},
    {id: "5e1a9c3d-7b24-4f6e-8a0d-3c9b2e7f1d48", title: "长夜将尽时，灯塔守望者写给远方的第一百封信"},
    {id: "a4d8e2b6-1c3f-4e7a-9b5d-6f0c8a2e4b17", title: "雾港"},
];

const enabled = computed(() => (props.input?.props?.["enabled"] as boolean | undefined) ?? true);
const origin = computed(() => (props.input?.props?.["origin"] as string | undefined) ?? "http://127.0.0.1:4217");
const current = computed(() => (props.input?.props?.["current"] as Project | null | undefined) ?? null);
const preferCommand = computed(() => (props.input?.props?.["preferCommand"] as boolean | undefined) ?? false);
const defaultStateRoot = computed(() => (props.input?.props?.["defaultStateRoot"] as boolean | undefined) ?? true);
const commandStateRoot = computed(() => (props.input?.props?.["commandStateRoot"] as string | null | undefined) ?? null);
const portShifted = computed(() => (props.input?.props?.["portShifted"] as boolean | undefined) ?? false);
const serviceLabel = computed(() => (props.input?.props?.["serviceLabel"] as string | null | undefined) ?? null);
const loadProjects = async () => (props.scene.startsWith("projects-failed") ? null : SHELF);
const copy = async () => !props.scene.startsWith("copy-failed");
</script>

<template>
    <div class="w-full">
        <McpServerPage
            :key="props.scene"
            data-lab-subject
            :enabled="enabled"
            :origin="origin"
            :current="current"
            :prefer-command="preferCommand"
            :default-state-root="defaultStateRoot"
            :command-state-root="commandStateRoot"
            :port-shifted="portShifted"
            :service-label="serviceLabel"
            :load-projects="loadProjects"
            :copy="copy"
        />
    </div>
</template>
