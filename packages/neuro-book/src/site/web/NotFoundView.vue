<script setup lang="ts">
import NeuroBookMark from "nbook/ui/brand/NeuroBookMark.vue";

import GiltButton from "./GiltButton.vue";

withDefaults(defineProps<{
    night?: boolean;
}>(), {night: true});

const emit = defineEmits<{
    (event: "navigate", path: string): void;
}>();
</script>

<template>
    <main class="nf" :class="{'nf--day': !night}">
        <div class="nf__inner">
            <NeuroBookMark decorative class="nf__mark" />
            <p class="nf__code">404</p>
            <h1 class="nf__title">页面走失了。</h1>
            <p class="nf__desc">你访问的地址不在 NeuroBook 官网中；你可以回到首页或直接前往官方下载中心。</p>
            <div class="nf__actions">
                <GiltButton primary :day="!night" size="regular" href="/" @click.prevent="emit('navigate', '/')">
                    回到首页
                </GiltButton>
                <GiltButton :day="!night" size="regular" href="/download" @click.prevent="emit('navigate', '/download')">
                    前往下载中心
                </GiltButton>
            </div>
        </div>
    </main>
</template>

<style scoped>
.nf {
    min-height: 100vh;
    display: grid;
    place-items: center;
    padding: 32px 20px;
    background: #120c10;
    color: #f7f2ec;
    font-family: "NBHeadlineSerif", "Source Han Serif SC", "Noto Serif CJK SC", "Songti SC", serif;
}

.nf--day {
    background: #eee5d5;
    color: #1f1914;
}

.nf__inner {
    max-width: 520px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
}

.nf__mark {
    width: 44px;
    height: 44px;
    color: #e0b773;
}

.nf--day .nf__mark {
    color: #8c5c26;
}

.nf__code {
    font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
    font-size: 13px;
    letter-spacing: 0.24em;
    color: #e0b773;
}

.nf--day .nf__code {
    color: #8c5c26;
}

.nf__title {
    margin: 0;
    font-size: 32px;
    font-weight: 600;
}

.nf__desc {
    font-size: 15px;
    line-height: 1.75;
    opacity: 0.78;
}

.nf__actions {
    margin-top: 10px;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 14px;
}
</style>
