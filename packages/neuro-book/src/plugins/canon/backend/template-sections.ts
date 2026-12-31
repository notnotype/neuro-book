/**
 * canon 提供的作品模板初始化段（docs/specs/runtime/projects.md 输出 31、33；贡献点 `projects.template-sections`）：
 * - `nbook.canon.world`：写一份题材底稿的世界：历法写进作品的项目层设置文件，示例条目经世界宿主一次编辑写入；
 *   题材由模板固定的选项 `preset` 决定；
 * - `nbook.canon.sample-xingxia`：把官方示例书《星瑕》生成进这个作品目录。
 * - `nbook.canon.entries`：把调用方给的一组条目写进去（`./entries-section`），“一起开书”用它落下作者留下的内容。
 * 三段都跑在服务端进程里，用的是项目实例里打开世界的同一段代码（`createWorldHost`）：新建期间作品还没登记、没有项目实例，
 * 世界日志的锁没有竞争；用完必须 `stop()`（持锁、开监视）。失败抛错，整个作品目录由新建流程删掉。
 */

import {mkdir, writeFile} from "node:fs/promises";
import {join} from "node:path";

import type {EntryEdits} from "@notnotype/nb-canon";
import type {Calendar} from "@notnotype/nb-time";

import {PROJECT_TEMPLATE_SECTIONS_POINT} from "nbook/plugins/projects/shared/contracts";
import type {SectionContext, SectionImplementation} from "nbook/plugins/projects/shared/contracts";

import {BUILTIN_COMPONENTS} from "../shared/components";
import {ENTRY_KINDS} from "../shared/entry-kinds";
import {canonSettings} from "../shared/settings";
import {ENTRIES_SECTION_ID, writeEntries} from "./entries-section";
import {createWorldHost} from "./world-host";

export const WORLD_SECTION_ID = "nbook.canon.world";
export const SAMPLE_XINGXIA_SECTION_ID = "nbook.canon.sample-xingxia";

/** 声明（顶层贡献，进服务端入口的 `contributions`）。 */
export const CANON_TEMPLATE_SECTION_CONTRIBUTIONS = [
    {capability: PROJECT_TEMPLATE_SECTIONS_POINT, id: WORLD_SECTION_ID, declaration: {description: "按题材写一份世界底稿：历法与示例条目（选项 preset：xianxia、fantasy、urban）"}},
    {capability: PROJECT_TEMPLATE_SECTIONS_POINT, id: SAMPLE_XINGXIA_SECTION_ID, declaration: {description: "把官方示例书《星瑕》生成进作品目录"}},
    {capability: PROJECT_TEMPLATE_SECTIONS_POINT, id: ENTRIES_SECTION_ID, declaration: {description: "把选项 entries（JSON）里的一组条目写进世界"}},
] as const;

const month = (id: string, name: string, days = 30) => ({id, name, days});

/** 仙侠：十二个月、三十日一月，纪年“道历”。 */
const XIANXIA_CALENDAR: Calendar = {
    version: 1,
    unit: "minute",
    hoursPerDay: 24,
    minutesPerHour: 60,
    months: ["正月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "冬月", "腊月"].map((name, index) => month(`m${String(index + 1)}`, name)),
    eras: [{id: "dao", name: "道历", start: 1}],
};

/** 奇幻：十二个月、每三年最后一个月多一天，纪年“王历”。 */
const FANTASY_CALENDAR: Calendar = {
    version: 1,
    unit: "minute",
    hoursPerDay: 24,
    minutesPerHour: 60,
    months: ["初月", "冰月", "雪月", "风月", "花月", "雨月", "夏月", "火月", "谷月", "叶月", "雾月", "霜月"].map((name, index) => month(`r${String(index + 1)}`, name)),
    leap: [{every: 3, months: {r12: 31}}],
    eras: [{id: "royal", name: "王历", start: 1}],
};

interface Preset {
    /** 写进 `nbook.canon/calendar` 的历法；`null` 不写，用内置公历。 */
    readonly calendar: Calendar | null;
    /** 示例条目：名字、种类与一句简介。 */
    readonly entries: ReadonlyArray<{readonly name: string; readonly kind: string; readonly summary: string}>;
}

const PRESETS: Readonly<Record<string, Preset>> = {
    xianxia: {
        calendar: XIANXIA_CALENDAR,
        entries: [
            {name: "主角", kind: ENTRY_KINDS.person, summary: "刚入山门的修行者。"},
            {name: "青云宗", kind: ENTRY_KINDS.organization, summary: "主角所在的宗门。"},
            {name: "引气诀", kind: ENTRY_KINDS.item, summary: "入门功法。"},
        ],
    },
    fantasy: {
        calendar: FANTASY_CALENDAR,
        entries: [
            {name: "主角", kind: ENTRY_KINDS.person, summary: "冒险团的新成员。"},
            {name: "白塔王国", kind: ENTRY_KINDS.organization, summary: "故事开始时的王国。"},
            {name: "山地精灵", kind: ENTRY_KINDS.species, summary: "居住在北方山地的种族。"},
        ],
    },
    urban: {
        calendar: null,
        entries: [
            {name: "主角", kind: ENTRY_KINDS.person, summary: "在这座城市里生活的人。"},
            {name: "常去的咖啡馆", kind: ENTRY_KINDS.place, summary: "主角常去的地方。"},
        ],
    },
};

const settingKey = canonSettings.settings.calendar.key;

async function writeWorld(context: SectionContext): Promise<void> {
    const preset = typeof context.options.preset === "string" ? PRESETS[context.options.preset] : undefined;
    if (preset === undefined) throw new Error(`世界段不认识题材 ${String(context.options.preset)}`);
    context.signal?.throwIfAborted();
    // 项目层设置文件（docs/specs/settings/configuration.md 的“文件”）：新作品里它还不存在，整份写；键平铺。
    if (preset.calendar !== null) {
        await mkdir(join(context.root, ".nbook"), {recursive: true});
        await writeFile(join(context.root, ".nbook", "settings.json"), `${JSON.stringify({[settingKey]: preset.calendar}, null, 4)}\n`, {flag: "wx"});
    }
    const problems: string[] = [];
    const host = createWorldHost(context.root, (input) => {
        if (input.level === "error") problems.push(`${input.event}: ${input.message}`);
    });
    try {
        host.setComponents(BUILTIN_COMPONENTS);
        const service = await host.ready();
        if ("code" in service) throw new Error(`世界没有打开：${service.code}`);
        const edits: EntryEdits = {
            requestId: "template-world",
            by: {kind: "system"},
            what: "creative",
            title: "模板：初始世界",
            ops: preset.entries.map((entry, index) => ({op: "create" as const, id: `tmp:${String(index + 1)}`, entry: {name: entry.name, kind: entry.kind, summary: entry.summary}})),
        };
        const result = await service.editEntries(edits);
        if (!result.ok) throw new Error(`示例条目写入失败：${JSON.stringify(result.failure)}`);
        await service.idle();
        if (problems.length > 0) throw new Error(`世界报了错：${problems.join("；")}`);
    } finally {
        await host.stop();
    }
}

async function writeSample(context: SectionContext): Promise<void> {
    // 动态导入：示例生成器（`server/dev/xingxia.ts`）连同示例数据只在建示例书时才加载。
    const {writeCanonSample} = await import("../../../server/dev/xingxia");
    context.signal?.throwIfAborted();
    await writeCanonSample(context.root, {adopt: true, book: true});
}

/** 各段的实现，键是段 id（交给 `contributions` 的实现表）。 */
export const canonTemplateSections: Readonly<Record<string, SectionImplementation>> = {
    [WORLD_SECTION_ID]: {run: writeWorld},
    [SAMPLE_XINGXIA_SECTION_ID]: {run: writeSample},
    [ENTRIES_SECTION_ID]: {run: writeEntries},
};
