<!-- 首页：黄金分栏首屏（文案与三拍控制条 + 三联舞台）、五分区卷目带、在线文档 Skill 命令条（定稿原型 view-home） -->
<script setup lang="ts">
import { ref, watch } from "vue";
import { withBase } from "vitepress";
import HeroStage from "./HeroStage.vue";
import HomeCatalog from "./HomeCatalog.vue";
import SkillBar from "./SkillBar.vue";

const beat = ref(1);
const auto = ref(true);
const manual = ref(false);
/** 每换一拍加一，让当前节拍的进度条重新播放 */
const cycle = ref(0);
watch(beat, () => cycle.value++);

const BEATS = [
  { num: "第一拍", name: "落笔成文" },
  { num: "第二拍", name: "世界引擎重算" },
  { num: "第三拍", name: "星璃审批落锁" },
];

function pick(i: number) {
  manual.value = true;
  auto.value = false;
  beat.value = i;
  cycle.value++;
}
watch(auto, (on) => {
  if (on) manual.value = false;
});
</script>

<template>
  <div class="home-wrap">
    <div class="hero-fold">
      <div class="hero-copy">
        <div class="edition-seal">
          <svg class="edition-star" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12 2 Q13.6 10.4 22 12 Q13.6 13.6 12 22 Q10.4 13.6 2 12 Q10.4 10.4 12 2 Z" />
          </svg>
          <span>NeuroBook 官方文档 · 附活交互样书《星瑕》</span>
        </div>

        <h1 class="hero-title">写长篇的书房，<br />替你记住每一笔变化。</h1>

        <p class="hero-lead">本地纯文本手稿、顺着章节自动重算的世界引擎，与每一处改动都经你点头的星璃助手。</p>

        <div class="hero-cta-row">
          <a class="btn-primary" :href="withBase('/tutorials/world-engine')">从《星瑕》开始体验</a>
          <a class="btn-secondary" :href="withBase('/reference/uri-schemes')">查阅协议参考</a>
        </div>

        <div class="beat-director" role="tablist" aria-label="演示节拍切换">
          <button
            v-for="(b, i) in BEATS"
            :key="i"
            class="beat-tab"
            :class="{ active: beat === i, manual: beat === i && (manual || !auto) }"
            role="tab"
            type="button"
            :aria-selected="beat === i"
            @click="pick(i)"
          >
            <span class="beat-num">{{ b.num }}</span>
            <span class="beat-name">{{ b.name }}</span>
            <span class="beat-progress-track"><span :key="beat === i ? cycle : -1" class="beat-progress-fill"></span></span>
          </button>
        </div>
      </div>

      <HeroStage v-model:beat="beat" v-model:auto="auto" :manual="manual" />
    </div>

    <div class="open-rule" aria-hidden="true"></div>

    <HomeCatalog />
    <SkillBar />
  </div>
</template>
