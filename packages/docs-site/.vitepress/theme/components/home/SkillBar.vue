<!--
  首页的在线文档 Skill 命令条（定稿原型 agent-skill-shell）。三家 Agent 各给一条真能跑的安装命令：
  把线上 skill.md 存进该 Agent 的 Skill 目录。skill.md 只写“去哪里取最新页面”，装一次不用再更新；
  目录约定以 A2 页的表为准，改这里时一起核对。
-->
<script setup lang="ts">
import { computed, ref } from "vue";
import { withBase } from "vitepress";
import { copyText, useCatalog } from "../../site-state";

const { theme } = useCatalog();

const AGENTS = [
  { key: "claude", label: "Claude Code", dir: "~/.claude/skills" },
  { key: "codex", label: "Codex", dir: "~/.codex/skills" },
  { key: "antigravity", label: "Antigravity", dir: "~/.agents/skills" },
] as const;

const active = ref<(typeof AGENTS)[number]["key"]>("claude");
const command = computed(() => {
  const dir = `${AGENTS.find((a) => a.key === active.value)!.dir}/neurobook-docs`;
  return `mkdir -p ${dir} && curl -fsSL ${theme.value.siteUrl}/skill.md -o ${dir}/SKILL.md`;
});
</script>

<template>
  <section id="agent-skill" class="agent-skill-shell" aria-label="外部 Agent 文档 Skill 接入">
    <div class="agent-skill-inner">
      <div class="agent-skill-left">
        <h3 class="agent-skill-title">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" style="color: var(--accent)" aria-hidden="true">
            <path d="M12 2 Q13.7 10.3 22 12 Q13.7 13.7 12 22 Q10.3 13.7 2 12 Q10.3 10.3 12 2 Z" />
          </svg>
          <span>给外部 Agent 接入实时在线文档 Skill</span>
        </h3>
        <p class="agent-skill-desc">
          免本地下载整站，Agent 每次现取最新页面。
          <a class="underline decoration-dotted underline-offset-4" :href="withBase('/ai/docs-skill')">各家目录与验证方法</a>
        </p>
      </div>
      <div class="agent-skill-right">
        <div class="seg-group" role="tablist" aria-label="选择外部 Agent">
          <button
            v-for="a in AGENTS"
            :key="a.key"
            class="seg-btn"
            :class="{ active: active === a.key }"
            role="tab"
            type="button"
            :aria-selected="active === a.key"
            @click="active = a.key"
          >{{ a.label }}</button>
        </div>
        <div class="cmd-box">
          <code class="cmd-code">{{ command }}</code>
          <button class="cmd-copy-btn" type="button" @click="copyText(command, '安装命令已复制')">复制</button>
        </div>
      </div>
    </div>
  </section>
</template>
