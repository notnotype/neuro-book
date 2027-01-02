<script setup lang="ts">
/** 书籍信息窗口的“作品文件”（同名 .md）：作品放在哪、设置文件怎么打开，与设置文件的只读全文。 */
import {Button, Tooltip} from "@notnotype/nb-ui/components";
import {computed, onBeforeUnmount, ref} from "vue";

import BookGroup from "nbook/ui/book-dialog/BookGroup.vue";
import BookRow from "nbook/ui/book-dialog/BookRow.vue";

import {useProjectsText} from "../text";

defineOptions({name: "BookFilesPage"});

const props = defineProps<{
    /** 作品目录；还没取到为空串。 */
    path: string;
    /** 设置文件的全文；没有这个文件为空串，读不到为 null。 */
    readSettings: () => Promise<string | null>;
}>();

const emit = defineEmits<{(event: "open-settings-file"): void}>();

const text = useProjectsText();
const shown = ref(false);
const content = ref<string | null>("");
const reading = ref(false);

const COPIED_MS = 1500;
const copyState = ref<"idle" | "copied" | "failed">("idle");
let copyTimer: ReturnType<typeof setTimeout> | undefined;
async function copyPath(): Promise<void> {
    clearTimeout(copyTimer);
    try {
        await navigator.clipboard.writeText(props.path);
        copyState.value = "copied";
    } catch {
        // 浏览器不给写剪贴板：按钮上如实写，路径本身可以选中手动复制。
        copyState.value = "failed";
    }
    copyTimer = setTimeout(() => {
        copyState.value = "idle";
    }, COPIED_MS);
}
onBeforeUnmount(() => clearTimeout(copyTimer));

/** 家目录写成 `~`，一行放得下。页面不知道家目录在哪，按各系统的写法认；复制的仍是完整路径。 */
const shownPath = computed(() => props.path.replace(/^(?:\/home\/[^/]+|\/Users\/[^/]+|[A-Za-z]:\\Users\\[^\\]+)(?=[\\/]|$)/u, "~"));

async function toggle(): Promise<void> {
    if (shown.value) {
        shown.value = false;
        return;
    }
    reading.value = true;
    content.value = await props.readSettings();
    reading.value = false;
    shown.value = true;
}
</script>

<template>
    <div class="book-files">
        <BookGroup :title="text('bookInfo.files.local')">
            <BookRow :title="text('bookInfo.files.location')" :description="shownPath" data-book-files-location>
                <Button v-if="path !== ''" size="sm" variant="paper" data-book-files-copy @click="copyPath"><span role="status">{{ text(`bookInfo.files.copy.${copyState}`) }}</span></Button>
                <Tooltip :text="text('bookInfo.files.revealLater')">
                    <span class="book-files__later" tabindex="0" :aria-label="text('bookInfo.files.revealLater')"><Button size="sm" variant="paper" disabled data-book-files-reveal>{{ text('bookInfo.files.reveal') }}</Button></span>
                </Tooltip>
            </BookRow>
            <BookRow :title="text('bookInfo.files.settings')" :description="text('bookInfo.files.settingsHint')">
                <Button size="sm" variant="paper" data-book-files-open-settings @click="emit('open-settings-file')">{{ text('bookInfo.files.openJson') }}</Button>
            </BookRow>
        </BookGroup>
        <BookGroup :title="text('bookInfo.files.preview')">
            <template #actions><Button size="xs" variant="accent" :loading="reading" :aria-expanded="shown" data-book-files-preview @click="toggle">{{ text(shown ? 'bookInfo.files.collapse' : 'bookInfo.files.expand') }}</Button></template>
            <pre v-if="shown && content !== null && content.trim() !== ''" class="book-files__code nb-ui-scrollbar-thin" data-book-files-json>{{ content }}</pre>
            <BookRow v-else :description="shown ? text(content === null ? 'bookInfo.files.unreadable' : 'bookInfo.files.none') : text('bookInfo.files.previewHint')" />
        </BookGroup>
    </div>
</template>

<style scoped>
.book-files__later {
    display: inline-flex;
    border-radius: 8px;
}

.book-files__code {
    margin: 0;
    padding: 14px 16px;
    overflow: auto;
    color: var(--text-secondary);
    font: 12px/1.6 var(--font-mono);
    user-select: text;
    white-space: pre;
}
</style>
