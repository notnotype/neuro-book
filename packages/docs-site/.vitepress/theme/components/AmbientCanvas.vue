<!-- 全站最底层的星尘微动（定稿原型 ambientCanvas）：减弱动效时不画；页面隐藏时停帧 -->
<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";

const canvas = ref<HTMLCanvasElement>();
let raf = 0;
let resize: (() => void) | undefined;

onMounted(() => {
  const el = canvas.value;
  const ctx = el?.getContext("2d");
  if (!el || !ctx || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  let w = 0;
  let h = 0;
  const motes = Array.from({ length: 34 }, (_, i) => ({
    x: Math.random(),
    y: Math.random(),
    r: 0.9 + (i % 3) * 0.55,
    vx: (Math.random() - 0.5) * 0.00014,
    vy: -0.00006 - Math.random() * 0.00011,
    phase: Math.random() * Math.PI * 2,
    speed: 0.008 + Math.random() * 0.01,
  }));
  resize = () => {
    w = window.innerWidth;
    h = window.innerHeight;
    el.width = Math.floor(w * dpr);
    el.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  window.addEventListener("resize", resize);
  const frame = () => {
    raf = requestAnimationFrame(frame);
    if (document.hidden) return;
    ctx.clearRect(0, 0, w, h);
    const dark = document.documentElement.getAttribute("data-theme") === "dark";
    for (const m of motes) {
      m.x = (m.x + m.vx + 1) % 1;
      m.y = (m.y + m.vy + 1) % 1;
      m.phase += m.speed;
      const alpha = (dark ? 0.16 : 0.13) * (0.45 + 0.55 * Math.sin(m.phase));
      ctx.beginPath();
      ctx.arc(m.x * w, m.y * h, m.r, 0, Math.PI * 2);
      ctx.fillStyle = dark ? `rgba(218, 184, 122, ${alpha.toFixed(3)})` : `rgba(148, 108, 48, ${alpha.toFixed(3)})`;
      ctx.fill();
    }
  };
  raf = requestAnimationFrame(frame);
});

onBeforeUnmount(() => {
  cancelAnimationFrame(raf);
  if (resize) window.removeEventListener("resize", resize);
});
</script>

<template>
  <canvas ref="canvas" id="ambientCanvas" aria-hidden="true"></canvas>
</template>
