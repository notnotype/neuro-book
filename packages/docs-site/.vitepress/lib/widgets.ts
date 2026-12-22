/**
 * 正文里交互小组件的写法与它的 AI 等价块。
 *
 * 一篇正文里的小组件写成：
 *
 *     :::widget{name="CanonReadingReplay" book="xingxia"}
 *     给开发者看的交互说明（网页与 AI 版都不显示）
 *     :::
 *
 *     <!-- ai-fallback:start -->
 *     与小组件等价的纯文字（表格、引用），AI 版原样保留
 *     <!-- ai-fallback:end -->
 *
 * 每个小组件必须紧跟一份等价块（中间只允许空行），等价块也不能单独出现。网页版把这一对换成
 * `<DocWidget>`，等价块作为它的默认插槽（“看 AI 等价版”与没有交互实现时显示它）；AI 版只留等价块的正文。
 * 配对检查在构建开始时跑，不过关就让构建失败（见 config.ts）。
 *
 * 只认围栏代码块之外的行：讲写法的页面会在代码块里原样展示这段语法。
 */

export interface WidgetBlock {
  name: string;
  attrs: Record<string, string>;
  /** 小组件开始行（从 0 起） */
  startLine: number;
  /** 等价块结束行（含） */
  endLine: number;
  /** 等价块正文（不含首尾标记行） */
  fallback: string;
}

export interface WidgetScan {
  blocks: WidgetBlock[];
  errors: string[];
}

const WIDGET_OPEN = /^:::widget\{(.*)\}\s*$/;
const WIDGET_CLOSE = /^:::\s*$/;
const FALLBACK_START = "<!-- ai-fallback:start -->";
const FALLBACK_END = "<!-- ai-fallback:end -->";
const ATTR = /([A-Za-z][\w-]*)="([^"]*)"/g;

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const m of raw.matchAll(ATTR)) attrs[m[1]] = m[2];
  return attrs;
}

/** 标出每一行是否在围栏代码块里（含围栏行本身） */
function fencedLines(lines: string[]): boolean[] {
  const inside: boolean[] = [];
  let fence: string | null = null;
  for (const line of lines) {
    const m = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (fence === null && m) {
      fence = m[1];
      inside.push(true);
    } else if (fence !== null) {
      inside.push(true);
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length && line.trim() === m[1]) fence = null;
    } else {
      inside.push(false);
    }
  }
  return inside;
}

export function scanWidgets(src: string): WidgetScan {
  const lines = src.split("\n");
  const fenced = fencedLines(lines);
  const blocks: WidgetBlock[] = [];
  const errors: string[] = [];
  const consumedFallback = new Set<number>();

  for (let i = 0; i < lines.length; i++) {
    if (fenced[i]) continue;
    const open = WIDGET_OPEN.exec(lines[i]);
    if (!open) continue;
    const attrs = parseAttrs(open[1]);
    const name = attrs.name;
    if (!name) {
      errors.push(`第 ${i + 1} 行：:::widget 缺少 name`);
      continue;
    }
    delete attrs.name;
    let close = i + 1;
    while (close < lines.length && (fenced[close] || !WIDGET_CLOSE.test(lines[close]))) close++;
    if (close >= lines.length) {
      errors.push(`第 ${i + 1} 行：小组件 ${name} 没有用 ::: 收尾`);
      break;
    }
    let start = close + 1;
    while (start < lines.length && lines[start].trim() === "") start++;
    if (lines[start]?.trim() !== FALLBACK_START) {
      errors.push(`第 ${i + 1} 行：小组件 ${name} 后面没有紧跟 ${FALLBACK_START}`);
      i = close;
      continue;
    }
    let end = start + 1;
    while (end < lines.length && lines[end].trim() !== FALLBACK_END) end++;
    if (end >= lines.length) {
      errors.push(`第 ${start + 1} 行：小组件 ${name} 的等价块没有 ${FALLBACK_END}`);
      break;
    }
    const fallback = lines.slice(start + 1, end).join("\n").trim();
    if (!fallback) errors.push(`第 ${start + 1} 行：小组件 ${name} 的等价块是空的`);
    consumedFallback.add(start);
    blocks.push({ name, attrs, startLine: i, endLine: end, fallback });
    i = end;
  }

  lines.forEach((line, i) => {
    if (!fenced[i] && line.trim() === FALLBACK_START && !consumedFallback.has(i)) {
      errors.push(`第 ${i + 1} 行：等价块前面没有小组件`);
    }
  });
  return { blocks, errors };
}

function replaceBlocks(src: string, render: (block: WidgetBlock) => string): string {
  const { blocks } = scanWidgets(src);
  if (!blocks.length) return src;
  const lines = src.split("\n");
  const out: string[] = [];
  let cursor = 0;
  for (const block of blocks) {
    out.push(...lines.slice(cursor, block.startLine), render(block));
    cursor = block.endLine + 1;
  }
  out.push(...lines.slice(cursor));
  return out.join("\n");
}

/**
 * 网页版：一对换成 `<DocWidget>`。等价块在默认插槽里照常按 Markdown 渲染（没有交互实现的小组件显示它）；
 * 原文另经 `source` 交给外壳，“看 AI 等价版”原样展示 AI 读到的文字。属性值用 URI 编码，免得引号与换行破坏标签。
 */
export function toWebMarkdown(src: string): string {
  return replaceBlocks(src, (block) => {
    const attrs = encodeURIComponent(JSON.stringify(block.attrs));
    const source = encodeURIComponent(block.fallback);
    return `<DocWidget name="${block.name}" attrs="${attrs}" source="${source}">\n\n${block.fallback}\n\n</DocWidget>`;
  });
}

/** AI 版：只留等价块的正文 */
export function toAiMarkdown(src: string): string {
  return replaceBlocks(src, (block) => block.fallback);
}
