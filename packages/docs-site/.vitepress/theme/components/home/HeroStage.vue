<!--
  首屏右侧的三联舞台：手稿、世界引擎人物卡、星璃审批卡，两段烫金光丝把它们连起来（定稿原型 hero-theater-shell）。
  三拍每 3.6 秒自动轮换，点节拍或舞台按钮随时接管；节拍控制条在左栏，所以当前拍由父组件持有、经 v-model 传入。

  光丝的端点要量三块卡片的实际位置：挂载、换拍、窗口尺寸变化与字体换上后（document.fonts.ready）都重算一次。
  火花沿光丝走用 requestAnimationFrame；减弱动效时不走火花、不自动轮换，存款数字直接跳到终值。
-->
<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";

const beat = defineModel<number>("beat", { required: true });
const auto = defineModel<boolean>("auto", { required: true });
const props = defineProps<{ manual: boolean }>();

const stage = ref<HTMLElement>();
const activeLine = ref<HTMLElement>();
const depositRow = ref<HTMLElement>();
const canonCard = ref<HTMLElement>();
const glassCard = ref<HTMLElement>();
const path1 = ref<SVGPathElement>();
const path2 = ref<SVGPathElement>();
const silk = ref({ d1: "", d2: "", a: [0, 0], b: [0, 0], c: [0, 0] });
const spark1 = ref<[number, number] | null>(null);
const spark2 = ref<[number, number] | null>(null);
const deposit = ref(21800);

let timer: ReturnType<typeof setTimeout> | undefined;
let depositRaf = 0;
let sparkRaf = 0;
let reduced = false;

const fmt = (n: number) => n.toLocaleString("en-US");

function measure() {
  const s = stage.value?.getBoundingClientRect();
  const l = activeLine.value?.getBoundingClientRect();
  const d = depositRow.value?.getBoundingClientRect();
  const c = canonCard.value?.getBoundingClientRect();
  const g = glassCard.value?.getBoundingClientRect();
  if (!s || !l || !d || !c || !g || s.width === 0) return;
  const ax = l.right - s.left;
  const ay = l.top + l.height / 2 - s.top;
  const bx = d.left - s.left;
  const by = d.top + d.height / 2 - s.top;
  const b2x = c.left + c.width / 2 - s.left;
  const b2y = c.bottom - s.top;
  const cx = g.left + g.width / 2 - s.left;
  const cy = g.top - s.top;
  const dx = Math.max(24, (bx - ax) * 0.52);
  const midY = (b2y + cy) / 2;
  const f = (n: number) => n.toFixed(1);
  silk.value = {
    d1: `M ${f(ax)} ${f(ay)} C ${f(ax + dx)} ${f(ay)}, ${f(bx - dx)} ${f(by)}, ${f(bx)} ${f(by)}`,
    d2: `M ${f(b2x)} ${f(b2y)} C ${f(b2x)} ${f(midY)}, ${f(cx)} ${f(midY)}, ${f(cx)} ${f(cy)}`,
    a: [ax, ay],
    b: [bx, by],
    c: [cx, cy],
  };
}

function animateDeposit(to: number) {
  cancelAnimationFrame(depositRaf);
  const from = deposit.value;
  if (reduced || from === to) {
    deposit.value = to;
    return;
  }
  const start = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / 680);
    deposit.value = Math.round(from + (to - from) * (1 - Math.pow(1 - t, 3)));
    if (t < 1) depositRaf = requestAnimationFrame(step);
  };
  depositRaf = requestAnimationFrame(step);
}

function schedule() {
  clearTimeout(timer);
  if (!auto.value || reduced) return;
  timer = setTimeout(() => {
    beat.value = (beat.value + 1) % 3;
    schedule();
  }, 3600);
}

function sparkLoop() {
  let phase = 0;
  const tick = () => {
    phase = (phase + 0.011) % 1;
    const p1 = path1.value;
    const p2 = path2.value;
    if (p1 && beat.value <= 1 && p1.getTotalLength() > 0) {
      const pt = p1.getPointAtLength(p1.getTotalLength() * phase);
      spark1.value = [pt.x, pt.y];
    } else spark1.value = null;
    if (p2 && beat.value === 2 && p2.getTotalLength() > 0) {
      const pt = p2.getPointAtLength(p2.getTotalLength() * phase);
      spark2.value = [pt.x, pt.y];
    } else spark2.value = null;
    sparkRaf = requestAnimationFrame(tick);
  };
  sparkRaf = requestAnimationFrame(tick);
}

watch(beat, (b) => {
  animateDeposit(b === 0 ? 41800 : 21800);
  requestAnimationFrame(measure);
});
watch(auto, schedule);
watch(() => props.manual, schedule);

function toggleAuto() {
  auto.value = !auto.value;
}
function approve() {
  auto.value = false;
  beat.value = 2;
}
function defer() {
  auto.value = false;
  beat.value = 1;
}

onMounted(() => {
  reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  measure();
  void document.fonts?.ready.then(measure);
  window.addEventListener("resize", measure);
  if (!reduced) sparkLoop();
  schedule();
});
onBeforeUnmount(() => {
  clearTimeout(timer);
  cancelAnimationFrame(depositRaf);
  cancelAnimationFrame(sparkRaf);
  window.removeEventListener("resize", measure);
});

const STATUS = [
  { badge: "等待变更", note: "监测到第 2 章新落笔", button: "批准落锁" },
  { badge: "待你确认", note: "改动由你拍板", button: "批准落锁" },
  { badge: "已落锁", note: "已记入第 2 章，可还原", button: "已落锁" },
];
</script>

<template>
  <div class="hero-theater-shell">
    <div class="theater-chrome">
      <div class="theater-title-group">
        <span class="theater-dots" aria-hidden="true"><span></span><span></span><span></span></span>
        <span>《星瑕》 · 实时联动舞台</span>
      </div>
      <button class="theater-mode-btn" :class="{ paused: !auto }" type="button" @click="toggleAuto">
        <span class="pulse-dot" aria-hidden="true"></span>
        <span>{{ auto ? "自动演播中" : "已暂停 · 恢复" }}</span>
      </button>
    </div>

    <div ref="stage" class="theater-stage">
      <svg class="silk-overlay" aria-hidden="true">
        <path class="silk-path-base" :d="silk.d1" />
        <path ref="path1" class="silk-path-lit" :class="{ active: beat >= 1 }" :d="silk.d1" />
        <path class="silk-path-base" :d="silk.d2" />
        <path ref="path2" class="silk-path-lit" :class="{ active: beat === 2 }" :d="silk.d2" />
        <circle class="silk-node active" r="3.5" :cx="silk.a[0]" :cy="silk.a[1]" />
        <circle class="silk-node" :class="{ active: beat >= 1 }" r="3.5" :cx="silk.b[0]" :cy="silk.b[1]" />
        <circle class="silk-node" :class="{ active: beat === 2 }" r="3.5" :cx="silk.c[0]" :cy="silk.c[1]" />
        <circle class="silk-spark" :class="{ visible: spark1 }" r="3.2" :cx="spark1?.[0] ?? 0" :cy="spark1?.[1] ?? 0" />
        <circle class="silk-spark" :class="{ visible: spark2 }" r="3.2" :cx="spark2?.[0] ?? 0" :cy="spark2?.[1] ?? 0" />
      </svg>

      <div class="stage-manuscript" :class="{ focused: beat === 0 }">
        <div>
          <div class="pane-head">
            <span class="pane-label">第二章 · 降温</span>
            <span class="pane-meta mono">ch02.md</span>
          </div>
          <div class="ms-lines">
            <div class="ms-line">走出巷口时风更冷了，星瑕把衣领竖高，终于松开了维持一早上的认知滤镜。</div>
            <div ref="activeLine" class="ms-line active-line">
              <span class="ms-line-tag">新落笔 · 触发记账</span><br />
              街角银行刚开门，她给妹妹办了一张卡，存进两万联邦币。<span class="ms-caret" aria-hidden="true"></span>
            </div>
            <div class="ms-line">把凭条折好塞进外衣内袋，她又拐进街尾的甜品店，订了一个草莓蛋糕。</div>
          </div>
        </div>
        <div class="ms-foot">
          <span>本地纯文本 · 随时可撤</span>
          <span class="mono tnum">第 2 章 · 1,482 字</span>
        </div>
      </div>

      <div class="stage-right-stack">
        <div ref="canonCard" class="stage-canon-card" :class="{ focused: beat === 1 }">
          <div class="pane-head" style="margin-bottom: 8px; padding-bottom: 9px">
            <span class="pane-label">世界引擎 · 星瑕</span>
            <span class="pane-meta">第 2 章 · 实时推演</span>
          </div>
          <div class="canon-mini-rows">
            <div class="canon-mini-row">
              <span class="cm-key">现在的样子</span>
              <span class="cm-val">原身</span>
            </div>
            <div class="canon-mini-row">
              <span class="cm-key">魔力</span>
              <span class="cm-val mono tnum">3,110</span>
            </div>
            <div ref="depositRow" class="canon-mini-row" :class="{ glow: beat >= 1 }">
              <span class="cm-key">存款（联邦币）</span>
              <span class="cm-val-wrap">
                <span class="cm-delta tnum" :class="{ show: beat >= 1 }">-20,000</span>
                <span class="cm-val mono tnum">{{ fmt(deposit) }}</span>
              </span>
            </div>
            <div class="canon-mini-row">
              <span class="cm-key">妹妹的态度</span>
              <span class="cm-val">还在生气</span>
            </div>
          </div>
        </div>

        <div ref="glassCard" class="stage-glass-approval" :class="{ focused: beat === 2, locked: beat === 2 }">
          <div class="approval-head">
            <span class="approval-who">
              <svg class="xingli-star" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12 2 Q13.7 10.3 22 12 Q13.7 13.7 12 22 Q10.3 13.7 2 12 Q10.3 10.3 12 2 Z" />
              </svg>
              <span>星璃 · 账本变更审批</span>
            </span>
            <span class="approval-badge">{{ STATUS[beat].badge }}</span>
          </div>
          <div class="diff-box">
            <div class="diff-row del">
              <span class="diff-sign">-</span>
              <span class="tnum">存款：41,800 联邦币</span>
            </div>
            <div class="diff-row add">
              <span class="diff-sign">+</span>
              <span class="tnum">存款：21,800 联邦币（第 2 章办卡）</span>
            </div>
          </div>
          <div class="approval-actions">
            <span class="approval-note" role="status">{{ STATUS[beat].note }}</span>
            <div class="approval-btns">
              <button class="mini-btn mini-btn-ghost" type="button" @click="defer">暂缓</button>
              <button class="mini-btn mini-btn-approve" :class="{ locked: beat === 2 }" type="button" @click="approve">
                {{ STATUS[beat].button }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
