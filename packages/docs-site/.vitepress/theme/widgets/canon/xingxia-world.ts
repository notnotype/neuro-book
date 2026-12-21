/**
 * 在浏览器里用真实的 nb-canon 世界服务重放样书《星瑕》：样本的十一次写入逐条 publish，之后按“读到哪一处”
 * 查人物在那一刻的样子，或改一笔变更看后面怎么重算、核对提醒怎么变。数字全由引擎算出，页面不写死。
 *
 * 浏览器没有磁盘：日志文件与锁换成内存实现（只活在这一页）；摘要要求同步，用 FNV 代替哈希（只为演示，不做安全用途）。
 * 每个小组件各开一份，互不影响：一个里改了蛋糕价钱，另一个的人物卡不跟着变。
 * WorldService 不在 nb-canon 的浏览器入口里，经 config.ts 的别名 `#nb-canon-service` 引入；
 * 它依赖的 node:path 换成 path-browserify。
 */
import { buildRegistry } from "@notnotype/nb-canon";
import { componentDeclarations, IdMap, loadXingxiaSample, toRequest, type PrototypeSample } from "@notnotype/nb-canon/sample";
import { WorldService } from "#nb-canon-service";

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
