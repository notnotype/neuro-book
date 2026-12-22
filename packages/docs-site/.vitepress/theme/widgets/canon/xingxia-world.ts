/**
 * 在浏览器里用真实的 nb-canon 世界服务重放样书《星瑕》：样本的十一次写入逐条 publish，之后按“读到哪一处”
 * 查人物在那一刻的样子，或改一笔变更看后面怎么重算、核对提醒怎么变。数字全由引擎算出，页面不写死。
 *
 * 浏览器没有磁盘：日志文件与锁换成内存实现（只活在这一页）；摘要要求同步，用 FNV 代替哈希（只为演示，不做安全用途）。
 * 每个小组件各开一份，互不影响：一个里改了蛋糕价钱，另一个的人物卡不跟着变。
 * 世界服务取自 nb-canon 的 `./service` 出口：它不带磁盘实现，文件与锁都由这里注入。
 */
import { buildRegistry, buildTagRegistry, renderBlockForAgent, type RenderContext } from "@notnotype/nb-canon";
import type { TagDeclaration } from "@notnotype/nb-canon/grammar";
import { componentDeclarations, IdMap, loadXingxiaSample, toRequest, type PrototypeSample } from "@notnotype/nb-canon/sample";
import { WorldService } from "@notnotype/nb-canon/service";

type Service = Exclude<Awaited<ReturnType<typeof WorldService.open>>, { code: unknown }>;

function memoryFiles() {
  const store = new Map<string, Uint8Array>();
  const childNames = (dir: string) =>
    [...store.keys()]
      .filter((k) => k.startsWith(`${dir}/`) && !k.slice(dir.length + 1).includes("/"))
      .map((k) => k.slice(dir.length + 1));
  return {
    list: async (dir: string) => childNames(dir),
    read: async (path: string) => {
      const v = store.get(path);
      if (!v) throw new Error(`ENOENT ${path}`);
      return v;
    },
    size: async (path: string) => store.get(path)?.length ?? null,
    append: async (path: string, bytes: Uint8Array) => {
      const old = store.get(path) ?? new Uint8Array();
      const next = new Uint8Array(old.length + bytes.length);
      next.set(old);
      next.set(bytes, old.length);
      store.set(path, next);
    },
    truncate: async (path: string, length: number) => {
      store.set(path, (store.get(path) ?? new Uint8Array()).slice(0, length));
    },
    create: async (path: string, bytes: Uint8Array) => {
      if (store.has(path)) throw new Error("EEXIST");
      store.set(path, bytes);
    },
    mkdirp: async () => {},
  };
}

function fnvDigest(text: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0").repeat(8);
}

export interface XingxiaWorld {
  service: Service;
  ids: IdMap;
}

export async function openXingxiaWorld(): Promise<XingxiaWorld> {
  const sample = (await loadXingxiaSample()) as PrototypeSample;
  const texts = new Map(sample.chapters.map((c) => [c.id, c.text]));
  const table = new Map(sample.reductions.map((r) => [r.inputs.join("|"), r.text]));
  const opened = await WorldService.open(
    {
      files: memoryFiles(),
      lock: { acquire: async () => ({ release: async () => {} }) },
      logDir: "/w/log",
      sideDir: "/w",
      cachePath: "/w/cache/reductions.jsonl",
      chapterText: (c: string) => texts.get(c),
      digest: fnvDigest,
      clock: () => 0,
      now: () => "2026-11-02T00:00:00.000Z",
      // 样本自带的归并结果表：引擎要把“锚点加之后的事件”归并成一句描述时查表，查不到就原样拼起来
      reducer: {
        version: "prototype-table",
        reduce: async (input: { anchor?: string; events: string[] }) =>
          table.get([input.anchor ?? "未知", ...input.events].join("|")) ??
          `${input.anchor ?? "未知"}；之后：${input.events.join("；")}`,
      },
    } as never,
    { chapters: sample.chapters.map((c) => c.id), registry: buildRegistry(componentDeclarations(sample)) },
  );
  if ("code" in opened) throw new Error(`世界服务打不开：${String(opened.code)}`);
  const ids = new IdMap();
  for (const [index, item] of sample.items.entries()) {
    for (const [chapter, file] of Object.entries(item.files ?? {})) {
      if (file.text === undefined) continue;
      texts.set(chapter, file.text);
      opened.textChanged(chapter);
    }
    const draft = item.draft as Parameters<typeof toRequest>[0];
    const result =
      draft.reverts !== undefined
        ? await opened.revert(ids.revision(draft.reverts), false, { requestId: `x-${index + 1}`, by: draft.by, title: draft.title })
        : await opened.publish(toRequest(draft, index, ids, sample, opened.status().version));
    if (!result.ok) throw new Error(`样本第 ${index + 1} 次写入失败`);
    ids.learn(result.ids, result.revision.id);
  }
  await opened.idle();
  return { service: opened, ids };
}

export interface CharacterSnapshot {
  form: string;
  mana: number;
  deposit: number;
  sister: string;
}

/** 某次变更之后（读到那一句时）星瑕与妹妹星瑾的状态 */
export function characterAfter(world: XingxiaWorld, changeKey: string): CharacterSnapshot {
  const pos = { kind: "after", change: world.ids.get(changeKey) } as const;
  // view 的形状随条目类型而定，这里只读样本里固定存在的几个字段
  const xia = (world.service.entry(world.ids.get("xingxia"), pos as never, "actual") as any).view.namespaces;
  const jin = (world.service.entry(world.ids.get("xingjin"), pos as never, "actual") as any).view.namespaces;
  return {
    form: String(xia.character.fields["样子"].value),
    mana: Number(xia.panel.fields["魔力"].value),
    deposit: Number(xia.panel.fields["存款"].value),
    sister: String(jin.character.fields["态度"].value),
  };
}

export interface PendingCheck {
  computed: number;
  written: number;
}

/** 正文与账本对不上的核对提醒（只看存款） */
export function depositChecks(world: XingxiaWorld): PendingCheck[] {
  const page = world.service.pending();
  // 查询失败（光标过期、位置不对）时 pending 返回失败码而不是一页结果；样本里不会发生，按没有提醒处理
  if (typeof page !== "object" || !("items" in page)) return [];
  return (page.items as any[])
    .map((i) => i.item)
    .filter((item) => typeof item?.computed === "number" && typeof item?.written === "number")
    .map((item) => ({ computed: item.computed as number, written: item.written as number }));
}

/** 作者改一笔变更里的数额：把这次变更所有补丁的值换成 -amount，交给引擎重算 */
export async function editChangeAmount(world: XingxiaWorld, changeKey: string, amount: number) {
  const ref = { kind: "change", id: world.ids.get(changeKey) } as const;
  const before = (world.service.object(ref as never) as any).object;
  const after = { ...before, patches: before.patches.map((p: object) => ({ ...p, value: -amount })) };
  const result = await world.service.publish({
    requestId: `docs-${changeKey}-${amount}-${Date.now()}`,
    by: { kind: "author" },
    what: "edit",
    title: "改价钱",
    baseVersion: world.service.status().version,
    puts: [{ ref, after }],
  } as never);
  if (!result.ok) throw new Error("改价钱没有写进去");
  await world.service.idle();
}

/**
 * 应用里画进度条与次数点的两个内置标签（canon 插件清单的顶层声明，packages/neuro-book 的
 * src/plugins/canon/shared/tags.ts 的 BUILTIN_TAG_DECLARATIONS）。文档站不依赖应用包，这里照抄声明里决定渲染结果的
 * 部分（属性与描述）；应用改了描述的写法要同步这里，否则文档站的“AI 读到的带值写法”会和应用不一样。
 */
const BUILTIN_TAGS: readonly { id: string; declaration: TagDeclaration }[] = [
  {
    id: "nbook.canon.StatBar",
    declaration: {
      title: "进度条",
      attributes: {
        of: { label: "当前值", kind: "address", required: true },
        max: { label: "上限", kind: "address" },
        label: { label: "名字", kind: "text", maxLength: 40 },
      },
      describe: [{ text: '一条“<Label of="$of" />”进度条，<V of="$of" />' }, { when: "max", text: '/<V of="$max" />（<V expr="percent($of, $max)" />）' }],
      usage: "把一个数和它的上限画成一条进度条，适合血量、魔力、进度这类有上限的数。",
      looks: "一条横向的进度条，旁边写着当前值与上限。",
      example: '<StatBar of="panel.魔力" max="panel.魔力上限" />',
    },
  },
  {
    id: "nbook.canon.Pips",
    declaration: {
      title: "次数点",
      attributes: {
        of: { label: "亮着几个", kind: "address", required: true },
        count: { label: "一共几个", kind: "integer", min: 1, max: 12, default: 3 },
        label: { label: "名字", kind: "text", maxLength: 40 },
      },
      describe: [{ text: '“<Label of="$of" />”一排 <V expr="$count" /> 个圆点，亮着 <V expr="min(max(floor($of), 0), $count)" /> 个' }],
      usage: "把一个不超过十二的小整数画成一排圆点，适合剩余次数、行动点这类数。",
      looks: "一排圆点，亮着的个数是字段的值（取整，限在 0 到总数之间）。",
      example: '<Pips of="panel.行动点" count="3" />',
    },
  },
];

/** 把两个内置标签登记进这份世界（只活在这一页），之后 renderSource 才认得 StatBar 与 Pips */
export async function registerBuiltinTags(world: XingxiaWorld) {
  await world.service.setRegistries({ tags: registryOf() });
}

/** 一行带活标签的主文字在某个位置的三种样子：作者源码、作者看到的、AI 读到的带值写法 */
export interface AnatomyLine {
  source: string;
  tag: string;
  /** 作者视图的渲染材料：显示文字，进度条与次数点另给数 */
  author: { text: string; bar?: { value: number; max: number }; pips?: { on: number; count: number } };
  agent: string;
}

interface AuthorValue {
  tag: string;
  path?: string;
  label?: string;
  raw?: unknown;
  display?: string;
  values?: Record<string, { raw: unknown; display: string; label: string }>;
  attributes?: Record<string, string>;
  description?: string;
  result?: boolean | null;
  taken?: number | null;
  id?: string;
  name?: string;
}

/**
 * 用世界服务的 renderSource 在这个位置渲染一段源文字（作者视图，引擎给出每个标签的值），再把这些值交给 nb-canon 的
 * renderBlockForAgent 写出 AI 读到的带值写法。每行一个标签，逐行渲染，好按行对照。
 */
export function entryAnatomy(world: XingxiaWorld, entryKey: string, changeKey: string, lines: readonly string[]): AnatomyLine[] {
  const entry = world.ids.get(entryKey);
  const position = { kind: "after", change: world.ids.get(changeKey) } as const;
  return lines.map((source) => {
    const rendered = world.service.renderSource(entry, source, position as never, "actual") as { blocks?: { values?: AuthorValue[]; source?: string }[] };
    const values = rendered.blocks?.[0]?.values ?? [];
    const v = values[0];
    if (!v) throw new Error(`渲染不出：${source}`);
    const byPath = new Map<string, { value: unknown; label: string }>();
    const names = new Map<string, string>();
    for (const item of values) {
      if (item.path !== undefined) byPath.set(item.path, { value: item.raw, label: item.label ?? item.path });
      for (const [path, val] of Object.entries(item.values ?? {})) byPath.set(path, { value: val.raw, label: val.label });
      if (item.tag === "Ref" && item.id) names.set(item.id, item.name ?? "");
    }
    // 条件标签的作者值只有“走了哪一支”，不带它读的字段；这些字段另用 <V> 渲染一次取值
    for (const path of source.match(/\b[a-z]+\.[^\s<>"=/]+/g) ?? []) {
      if (byPath.has(path)) continue;
      const probe = world.service.renderSource(entry, `<V of="${path}" />`, position as never, "actual") as { blocks?: { values?: AuthorValue[] }[] };
      const value = probe.blocks?.[0]?.values?.[0];
      if (value?.path) byPath.set(value.path, { value: value.raw, label: value.label ?? path });
    }
    const context: RenderContext = {
      resolve: (reference) => byPath.get(reference.path) ?? { value: null, unavailable: "没有这个字段" },
      entryName: (id) => names.get(id) ?? null,
      isEntry: (id) => names.has(id),
      tags: registryOf(),
    };
    const agent = renderBlockForAgent("demo", source, context).text;
    return { source, tag: v.tag, author: authorView(source, v), agent };
  });
}

let tagRegistry: ReturnType<typeof buildTagRegistry> | null = null;
function registryOf() {
  tagRegistry ??= buildTagRegistry(BUILTIN_TAGS.map(({ id, declaration }) => ({ plugin: "nbook.canon", declaration: { ...declaration, id } })));
  return tagRegistry;
}

function authorView(source: string, v: AuthorValue): AnatomyLine["author"] {
  const prefix = source.slice(0, source.indexOf("<"));
  switch (v.tag) {
    case "V":
      return { text: `${prefix}${v.display ?? ""}` };
    case "StatBar": {
      const [cur, max] = Object.values(v.values ?? {});
      return { text: v.description ?? "", bar: { value: Number(cur?.raw), max: Number(max?.raw) } };
    }
    case "Pips": {
      const [cur] = Object.values(v.values ?? {});
      const count = Number(v.attributes?.count ?? 3);
      return { text: v.description ?? "", pips: { on: Math.min(Math.max(Math.floor(Number(cur?.raw)), 0), count), count } };
    }
    case "If": {
      const branches = /<If[^>]*>(.*?)<Else \/>(.*?)<\/If>/.exec(source);
      return { text: (v.taken === 0 ? branches?.[1] : branches?.[2]) ?? "" };
    }
    case "Ref":
      return { text: `${prefix}${v.name ?? ""}` };
    default:
      return { text: v.display ?? "" };
  }
}
