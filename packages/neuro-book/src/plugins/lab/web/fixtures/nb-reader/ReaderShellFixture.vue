<script setup lang="ts">
/**
 * ReaderShell 的夹具：外壳要的运行期对象（偏好存储、评论插槽内容）由这里补齐，场景输入只给 JSON 数据。
 * 偏好存储按场景换阅读方式与主题，用内存存储，不碰 `localStorage`，场景之间互不影响。
 * 面板的开合、栏的展开是用户操作的结果，场景要“一进来就是开着的”时，挂载后经外壳的 expose 打开，
 * 与读者点按钮走同一条路径。手机场景的宽度看 Lab 画布的尺寸（`vp=390x844`）：外壳自己读容器宽度，夹具不写死。
 */
import {computed, nextTick, onMounted, ref} from "vue";
import {createReaderPrefs, DEFAULT_READER_PREFS} from "@notnotype/nb-reader";
import type {ReaderPrefs, ReaderPrefsStorage} from "@notnotype/nb-reader";
import {ReaderShell} from "@notnotype/nb-reader/lab";
// 内置的宋体与楷体字体片；夹具是按需加载的块，字体不进 Lab 的入口。
import "@notnotype/nb-reader/fonts.css";

import {useLabSubject, type LabFixtureProps} from "../../lab-subject";
import {SAMPLE_COMMENTS} from "./samples";

const props = defineProps<LabFixtureProps>();
const subject = useLabSubject<typeof ReaderShell>(() => props.input, ["back", "select-chapter", "navigate-chapter", "anchor-change", "theme-change", "open-comments", "link-click"]);

/** 场景 id 里的前缀决定偏好：`paged`、`spread` 是阅读方式，`dark` 是主题，`font-*` 是字体，其余走缺省（滚动、跟随）。 */
function scenePrefs(scene: string): Partial<ReaderPrefs> {
    if (scene === "font-serif" || scene === "font-kai" || scene === "font-sans") return {fontFamily: scene.slice("font-".length) as ReaderPrefs["fontFamily"]};
    if (scene.includes("spread")) return {mode: "paged-spread"};
    if (scene.includes("paged") || scene === "oversized") return {mode: "paged-single"};
    if (scene === "dark") return {theme: "dark"};
    return {};
}

function memoryStorage(): ReaderPrefsStorage {
    const data = new Map<string, string>();
    return {getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value)};
}

const prefsStore = computed(() => {
    const storage = memoryStorage();
    storage.setItem("prefs", JSON.stringify({...DEFAULT_READER_PREFS, ...scenePrefs(props.scene)}));
    return createReaderPrefs(storage, "prefs");
});

const shell = ref<InstanceType<typeof ReaderShell> | null>(null);

/** 场景要在挂载后自动打开的面板。 */
function openOnMount(scene: string): void {
    const target = shell.value;
    if (target === null) return;
    if (scene === "desktop-comments") target.openDrawer("paragraph", {paragraphKey: "p_3"});
    else if (scene === "mobile-bars") target.setBarsOpen(true);
    else if (scene === "mobile-toc") target.openDrawer("toc");
    else if (scene === "mobile-progress") target.openDrawer("progress");
    else if (scene === "mobile-settings") target.openDrawer("settings");
    else if (scene === "mobile-comments") target.openDrawer("paragraph", {paragraphKey: "p_3"});
}

onMounted(async () => {
    // 外壳在 onMounted 里读容器宽度、决定手机或桌面版式：等它落定再开面板，否则抽屉按桌面版式开。
    await nextTick();
    await nextTick();
    openOnMount(props.scene);
});
</script>

<template>
    <div class="h-[760px] w-full" data-lab-subject>
        <ReaderShell ref="shell" v-bind="subject.bindings.value" :prefs-store="prefsStore">
            <template v-if="subject.slots.value.comments" #comments="scope">
                <ul class="m-0 flex list-none flex-col gap-4 p-0" data-lab-comments :data-scope="scope.kind">
                    <li v-for="comment in SAMPLE_COMMENTS" :key="comment.id" class="text-sm">
                        <strong>{{ comment.author }}</strong>
                        <p class="m-0">{{ comment.body }}</p>
                    </li>
                </ul>
            </template>
        </ReaderShell>
    </div>
</template>
