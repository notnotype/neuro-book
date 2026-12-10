<script setup lang="ts">
/**
 * `feedback_draft` 卡片的 Lab 场景。摘要来源是内存里的 `MemoryMessages`（订阅与事件都是真接口），按场景 id 放好草稿的位置；
 * 控件条里的按钮像服务端那样改它：确认（待发先出现、草稿随后移走）、发送完成、取消发送（草稿先回来、待发随后移走）、删除、改标题，
 * 卡片跟着变，看得到高度不变与动作位的过渡。“打开反馈窗口”由宿主给，这里记进事件 tab。
 * 场景 id 以 `english` 或 `-english` 结尾的用英文样本与英文界面。
 */
import {Button} from "@notnotype/nb-ui/components";
import {onBeforeUnmount, provide, watch} from "vue";

import {LabFixtureControls, type LabFixtureProps, useLabEventSink, useLabSubject} from "nbook/plugins/lab/web/scene-kit";

import {openFeedbackDraftKey} from "../card-context";
import {provideDraftIndexApi} from "../draft-index";
import FeedbackDraftCard from "../components/FeedbackDraftCard.vue";
import {sceneLocale} from "./feedback-text";
import {createMemoryMessages} from "./memory-messages";
import type {MemoryMessages} from "./memory-messages";
import {draftOf, outboxOf, SAMPLE_DRAFT_ID} from "./tool-cards-samples";

const props = defineProps<LabFixtureProps>();
const record = useLabEventSink();
const subject = useLabSubject<typeof FeedbackDraftCard>(() => props.input);

provide(openFeedbackDraftKey, (draftId: string) => record("openFeedbackDraft", {draftId}));

const localeOf = (): "zh-CN" | "en-US" => (sceneLocale(props.scene) === "en-US" ? "en-US" : "zh-CN");

let memory: MemoryMessages = createMemoryMessages();
let withdraw: () => void = () => undefined;
let held: {release(): void} | null = null;

/** 场景 id 的第一段决定草稿在哪里；`loading` 是第一份摘要卡着没交回。 */
function reset(): void {
    withdraw();
    const locale = localeOf();
    const place = ["pending", "sent", "missing", "loading"].find((name) => props.scene.startsWith(name));
    memory = createMemoryMessages({
        // 正在发送、已发送、已不在的场景里草稿不在草稿列表里；其余场景草稿在。
        drafts: place === "pending" || place === "sent" || place === "missing" ? [] : [draftOf(locale)],
        outbox: outboxOf(locale, place === "pending" || place === "sent" ? place : "none"),
    });
    held = place === "loading" ? memory.holdNextIndex() : null;
    withdraw = provideDraftIndexApi(memory);
}
watch(() => props.scene, reset, {immediate: true});
onBeforeUnmount(() => withdraw());


function confirmSend(): void {
    memory.setOutbox(outboxOf(localeOf(), "pending"));
    memory.removeDraft(SAMPLE_DRAFT_ID);
}
function finishSend(): void {
    memory.setOutbox(outboxOf(localeOf(), "sent"));
}
function cancelSend(): void {
    memory.setDraft(draftOf(localeOf(), {version: 2, owner: "user"}));
    memory.setOutbox(outboxOf(localeOf(), "none"));
}
function deleteDraft(): void {
    memory.removeDraft(SAMPLE_DRAFT_ID);
    memory.setOutbox(outboxOf(localeOf(), "none"));
}
function retitle(): void {
    const current = memory.data.drafts.find((draft) => draft.id === SAMPLE_DRAFT_ID);
    if (current !== undefined) memory.setDraft({...current, title: `${current.title}（改）`, version: current.version + 1});
}
function releaseIndex(): void {
    held?.release();
    held = null;
}
</script>

<template>
    <div class="fb-card-fixture">
        <LabFixtureControls>
            <Button size="sm" variant="secondary" @click="confirmSend">确认发送</Button>
            <Button size="sm" variant="secondary" @click="finishSend">发送完成</Button>
            <Button size="sm" variant="secondary" @click="cancelSend">取消发送</Button>
            <Button size="sm" variant="secondary" @click="deleteDraft">删除草稿</Button>
            <Button size="sm" variant="secondary" @click="retitle">改标题</Button>
            <Button size="sm" variant="secondary" @click="releaseIndex">读到摘要</Button>
        </LabFixtureControls>
        <FeedbackDraftCard v-bind="subject.bindings.value" data-lab-subject />
    </div>
</template>

<style scoped>
/* 对话列的宽度：卡片在对话里不会铺满整个视口。 */
.fb-card-fixture {
    width: 100%;
    max-width: 560px;
}
</style>
