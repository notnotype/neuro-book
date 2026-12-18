/**
 * 差分测试（canon.model 输出 3、5、7–9、11–14、16、22；t29 计划“最重要的测试是差分”）：随机生成一串修改，
 * 每一步都比较“从上一版增量更新得到的引擎”与“从头建的参照实现”对全部问题的回答。
 *
 * 变更的先后是全书一个键空间里的键 `at`（章只属于讲述）：生成器按“第几章、章内序号”算键并给变更一条这一章的细纲讲述，
 * 读取位置“某章开头、末尾”才换算得出；同一个位置的两条变更键相同，按 id 排（model.md 输出 41）。
 *
 * 生成器刻意让变更常常套不上（数取小范围、存款有下限 0、会删条目、会挪章），否则大部分序列一路都能套上，
 * 走不到结果翻转与传染的路径；结尾断言整组里套不上的变更至少占 10%。种子固定，失败时打印种子、步数与操作。
 */

import {describe, expect, test} from "bun:test";

import {allPositions, buildRegistry, ChapterOrder, type Check, type ComponentDeclaration, type Entry, type Patch, type Point, type ReadPosition, type StoryChange} from "../src/index";
import {createIncrementalEngine, type ChangedRefs, type IncrementalEngine} from "../src/engine/incremental";
import {createReferenceEngine, originsPageOf} from "../src/engine/reference";
import {carryPatch} from "../src/model/apply";
import type {Engine, EngineInputs, WorldData} from "../src/engine/types";
import {chapter, PANEL, PERSON, placedFields, WorldBuilder, type Placed} from "./fixtures/world";

const KNOWING: ComponentDeclaration = {id: "test.knowing", label: "认得", namespace: "know", version: 1, fields: [{id: "认得", label: "认得", kind: "list", keyedBy: "ref", item: [{id: "看法", label: "看法", kind: "text", precision: "semantic"}]}]};

function random(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

class Sim {
    readonly entries = new Map<string, Entry>();
    readonly changes = new Map<string, StoryChange>();
    readonly checks = new Map<string, Check>();
    readonly createdAt = new Map<string, number>();
    chapters = ["ch1", "ch2", "ch3", "ch4", "ch5"];
    personVersion = 1;
    version = 0;
    #next = 0;
    readonly log: string[] = [];

    constructor(readonly rnd: () => number) {
        for (const id of ["e1", "e2", "e3", "e4"]) {
            this.entries.set(id, {
                id,
                type: "人物",
                parent: null,
                folder: "",
                order: 0,
                init: {
                    name: id,
                    aliases: [],
                    summary: "",
                    text: [],
                    data: {
                        panel: {type: PANEL.id, version: 1, enabled: true, fields: {存款: this.int(0, 4), 魔力上限: 5, 魔力: 2, 物品: []}},
                        character: {type: PERSON.id, version: 1, enabled: true, fields: {外观: "银白", 状态: "在家", 态度: "冷淡"}},
                        know: {type: KNOWING.id, version: 1, enabled: true, fields: {认得: []}},
                    },
                },
            });
            this.createdAt.set(id, ++this.version);
        }
    }

    int(low: number, high: number): number {
        return low + Math.floor(this.rnd() * (high - low + 1));
    }

    pick<T>(items: readonly T[]): T {
        return items[Math.floor(this.rnd() * items.length)]!;
    }

    id(prefix: string): string {
        return `${prefix}${String(++this.#next)}`;
    }

    entryIds(): string[] {
        return [...this.entries.keys()];
    }

    /** 一条变更的位置：一成是前史段的键（不挂章），其余是某一章里的第几；章取现有章序里的章（章序里没有章时用 ch1）。 */
    placement(): Placed {
        const roll = this.rnd();
        if (roll < 0.1) return {kind: "prehistory", order: this.int(0, 3)};
        return chapter(this.pick(this.chapters.length > 0 ? this.chapters : ["ch1"]), this.int(0, 4) * 10);
    }

    /** 先后上的点：初值，或某一拍之前、之后（所指的拍可能没有先后：点会落空，两个引擎都要报同样的待处理）。 */
    point(): Point {
        const ids = [...this.changes.keys()];
        if (ids.length === 0 || this.rnd() < 0.1) return {kind: "initial"};
        return {kind: this.pick(["before", "after"] as const), change: this.pick(ids)};
    }

    patch(): Patch {
        const entry = this.pick(this.entryIds());
        // 以引用为键的列表与改名：元素名读取时取被引用条目在同一位置的名字，两个引擎各自取（canon.components 输出 19）。
        const keyed = this.rnd();
        if (keyed < 0.12) {
            const other = this.pick(this.entryIds());
            if (keyed < 0.04) return {op: "listAdd", at: {entry, path: "know.认得"}, value: {id: other, 看法: "陌生"}};
            if (keyed < 0.06) return {op: "listRemove", at: {entry, path: "know.认得"}, value: other};
            if (keyed < 0.09) return {op: "note", at: {entry, path: `know.认得[${other}].看法`}, value: this.pick(["熟了点", "起疑", "信任"])};
            if (keyed < 0.1) return {op: "set", at: {entry, path: `know.认得[${other}].看法`}, value: "重新认识"};
            return {op: "set", at: {entry: other, path: "entry.name"}, value: this.pick(["甲", "乙", "丙"])};
        }
        const roll = this.rnd();
        if (roll < 0.45) return {op: "add", at: {entry, path: "panel.存款"}, value: this.int(-3, 3) || 1, ...(this.rnd() < 0.2 ? {basis: {kind: "estimate", note: "估"}} : {})};
        if (roll < 0.55) return {op: "set", at: {entry, path: "panel.存款"}, value: this.int(0, 4)};
        if (roll < 0.62) return {op: "add", at: {entry, path: "panel.魔力"}, value: this.int(-2, 3) || 1};
        if (roll < 0.7) return {op: "set", at: {entry, path: "character.状态"}, value: this.pick(["出门", "在家", "受伤"])};
        if (roll < 0.8) return {op: "note", at: {entry, path: "character.态度"}, value: this.pick(["软了一点", "又冷了", "叫了哥"])};
        if (roll < 0.86) return {op: "set", at: {entry, path: "panel.启用"}, value: this.rnd() < 0.6};
        if (roll < 0.93) return {op: "listAdd", at: {entry, path: "panel.物品"}, value: {id: this.pick(["i1", "i2"]), label: "药", 数量: 1}};
        return {op: "listRemove", at: {entry, path: "panel.物品"}, value: this.pick(["i1", "i2"])};
    }

    /**
     * 线层合成的“带过去的值”的补丁（worldlines 输出 6）：数、语义档（起点加事件）、带语义档子字段的列表；有的父线上就不完整，有的
     * 套不上（类型不对、超出魔力上限、命名空间没启用）。
     */
    carry(): Patch {
        const entry = this.pick(this.entryIds());
        const incomplete = this.rnd() < 0.15;
        const roll = this.rnd();
        if (roll < 0.3) return carryPatch({entry, path: "panel.存款"}, {value: this.rnd() < 0.1 ? "不是数" : this.int(0, 4), events: {}, incomplete});
        if (roll < 0.45) return carryPatch({entry, path: "panel.魔力"}, {value: this.pick([1, 4, 99]), events: {}, incomplete});
        if (roll < 0.7) return carryPatch({entry, path: "character.态度"}, {value: this.pick(["冷淡", "亲近"]), events: {"character.态度": this.rnd() < 0.5 ? [] : ["软了一点"]}, incomplete});
        const other = this.pick(this.entryIds());
        return carryPatch({entry, path: "know.认得"}, {value: [{id: other, 看法: "陌生"}], events: this.rnd() < 0.5 ? {} : {[`know.认得[${other}].看法`]: ["起疑"]}, incomplete});
    }

    /** 已记账的变更：核对点的挂靠只挂在它们上面。 */
    booked(): StoryChange[] {
        return [...this.changes.values()].filter((change) => change.booked === true);
    }

    /** 做一步随机修改，返回改到了什么。 */
    step(): ChangedRefs {
        const roll = this.rnd();
        if (roll < 0.08) {
            const entry = this.entries.get(this.pick(this.entryIds()))!;
            const next = structuredClone(entry);
            next.init.data.panel!.fields.存款 = this.rnd() < 0.15 ? null : this.int(0, 4);
            this.entries.set(entry.id, next);
            this.log.push(`改初值 ${entry.id}`);
            return {entries: [entry.id]};
        }
        if (roll < 0.38) {
            const id = this.id("c");
            // 一成的已记账变更没有补丁（只讲到、只记参与者）：它们总是套上。另一成是线层合成的带过去的值，只有 carry 补丁。
            const kind = this.rnd();
            const patches = kind < 0.1 ? [] : kind < 0.2 ? Array.from({length: this.int(1, 3)}, () => this.carry()) : Array.from({length: this.int(1, 2)}, () => this.patch());
            // 一半的变更记了参与者：本章涉及的条目要把他们算进去。
            const cast = this.rnd() < 0.5 ? {cast: [{who: this.pick(this.entryIds()), role: "present" as const}]} : {};
            const fields = placedFields(id, this.placement());
            // 两成另带一条读取位置的讲述（在某章开头或末尾写下的）：它不进讲述主序，只让这一章的开头、末尾换算跟着变；
            // 变更没有先后或章不在章序里时它记为没并入，两个引擎都要这样分类。
            const reading = this.rnd() < 0.2 ? [{id: `r-${id}`, source: "ui" as const, chapter: this.pick(this.chapters.length > 0 ? this.chapters : ["ch1"]), edge: this.pick(["start", "end"] as const), order: this.int(1, 6), anchor: "读取位置"}] : [];
            this.changes.set(id, {id, text: id, booked: true, ...fields, told: [...fields.told, ...reading], involves: [], patches, status: "active", by: {kind: "author"}, ...cast});
            this.createdAt.set(id, ++this.version);
            this.log.push(`记变更 ${id}`);
            return {changes: [id]};
        }
        if (roll < 0.5) {
            const id = this.id("c");
            // 四分之一的没记账变更不带补丁：按计划模式时覆盖层里只有不碰条目的变更，套用结果只能靠 touchesNothing 记。
            const patches = this.rnd() < 0.25 ? [] : Array.from({length: this.int(1, 2)}, () => this.patch());
            // 一成还没排先后（没有键）：不进折叠，不进讲述主序。
            const placed: Placed = this.rnd() < 0.1 ? {kind: "unscheduled"} : this.placement();
            this.changes.set(id, {id, text: id, ...placedFields(id, placed), involves: [], patches, status: "active", by: {kind: "author"}});
            this.createdAt.set(id, ++this.version);
            this.log.push(`记没记账的变更 ${id}`);
            return {changes: [id]};
        }
        if (roll < 0.62 && this.changes.size > 0) {
            const change = this.changes.get(this.pick([...this.changes.keys()]))!;
            const status = this.pick(["active", "held", "undone"] as const);
            this.changes.set(change.id, {...change, status, ...(status === "held" ? {held: {reason: "unsure" as const, note: "?"}} : {})});
            this.log.push(`改状态 ${change.id} → ${status}`);
            return {changes: [change.id]};
        }
        if (roll < 0.7 && this.changes.size > 0) {
            const change = this.changes.get(this.pick([...this.changes.keys()]))!;
            // 三成改的是先后与成员资格而不是补丁（项目 s1 的新维度）：挪键、去掉键、设想与定了互换、记账与没记账互换。
            // 挪键与去键让变更进出主序与折叠；设想不进任何模式；记账与否决定它进不进实际模式。
            const aspect = this.rnd();
            if (aspect < 0.3) {
                const roll2 = this.rnd();
                const next: StoryChange = {...change};
                if (roll2 < 0.4) {
                    Object.assign(next, placedFields(change.id, this.placement()));
                    this.log.push(`挪键 ${change.id}`);
                } else if (roll2 < 0.55) {
                    delete (next as {at?: string}).at;
                    this.log.push(`去键 ${change.id}`);
                } else if (roll2 < 0.8) {
                    if (next.certainty === "idea") delete (next as {certainty?: "idea"}).certainty;
                    else next.certainty = "idea";
                    this.log.push(`设想互换 ${change.id}`);
                } else {
                    if (next.booked === true) delete (next as {booked?: true}).booked;
                    else next.booked = true;
                    this.log.push(`记账互换 ${change.id}`);
                }
                this.changes.set(change.id, next);
                return {changes: [change.id]};
            }
            // 换补丁（四成换成空）：有补丁改成没补丁只能靠旧版本弄脏条目，没补丁改成有补丁反过来。
            const patches = this.rnd() < 0.4 ? [] : Array.from({length: this.int(1, 2)}, () => this.patch());
            this.changes.set(change.id, {...change, patches});
            this.log.push(`改补丁 ${change.id} → ${String(patches.length)}`);
            return {changes: [change.id]};
        }
        if (roll < 0.75) {
            const entry = this.entries.get(this.pick(this.entryIds()))!;
            const next = {...entry, ...(entry.deleted === true ? {deleted: false} : {deleted: true})};
            this.entries.set(entry.id, next);
            this.log.push(`${next.deleted ? "删" : "恢复"} ${entry.id}`);
            return {entries: [entry.id]};
        }
        if (roll < 0.79) {
            const entry = this.entries.get(this.pick(this.entryIds()))!;
            const next: Entry = {...entry};
            if (this.rnd() < 0.5) delete (next as {appears?: Point}).appears;
            else next.appears = this.point();
            this.entries.set(entry.id, next);
            this.log.push(`出场 ${entry.id}`);
            return {entries: [entry.id]};
        }
        if (roll < 0.9) {
            const id = this.id("k");
            const entry = this.pick(this.entryIds());
            const semantic = this.rnd() < 0.25;
            const anchorable = this.booked();
            const anchor = !semantic && anchorable.length > 0 && this.rnd() < 0.4 ? {change: this.pick(anchorable).id, side: this.pick(["before", "after"] as const)} : undefined;
            // 语义档的核对点有一半落在列表元素的子字段上（元素不在时不生效，两个引擎都要这样）。
            const semanticPath = this.rnd() < 0.5 ? "character.态度" : `know.认得[${this.pick(this.entryIds())}].看法`;
            this.checks.set(id, {id, at: {entry, path: semantic ? semanticPath : "panel.存款"}, value: this.int(0, 5), told: {id: `t${id}`, source: "chapter", quote: "x"}, place: this.point(), ...(anchor === undefined ? {} : {anchor})});
            this.createdAt.set(id, ++this.version);
            this.log.push(`核对点 ${id}`);
            return {checks: [id]};
        }
        if (roll < 0.95) {
            const all = ["ch1", "ch2", "ch3", "ch4", "ch5", "ch6"];
            const kept = all.filter(() => this.rnd() < 0.85);
            this.chapters = kept.sort(() => this.rnd() - 0.5);
            this.log.push(`章序 ${this.chapters.join(",")}`);
            return {structural: true};
        }
        this.personVersion = this.personVersion === 1 ? 2 : 1;
        this.log.push(`人物类型版本 ${String(this.personVersion)}`);
        return {structural: true};
    }

    inputs(): EngineInputs {
        const world: WorldData = {
            version: this.version,
            entries: new Map(this.entries),
            changes: new Map(this.changes),
            checks: new Map(this.checks),
            decisions: new Map(),
            suggestions: new Map(),
            records: new Map(),
            createdAt: new Map(this.createdAt),
        };
        const declarations: ComponentDeclaration[] = [PANEL, {...PERSON, version: this.personVersion}, KNOWING];
        return {world, order: new ChapterOrder(this.chapters), registry: buildRegistry(declarations), reductions: (input) => (input.events.length === 2 ? `归纳：${input.anchor ?? "未知"}` : undefined)};
    }
}

function compareAll(inc: Engine, ref: Engine, inputs: EngineInputs, where: () => string): void {
    const positions: ReadPosition[] = [...allPositions(inputs.order), {kind: "chapter", chapter: "missing", edge: "start"}];
    for (const id of inputs.world.entries.keys()) {
        for (const position of positions) {
            for (const mode of ["actual", "planned"] as const) {
                expect(inc.entry(id, position, mode), `${where()} entry ${id} ${JSON.stringify(position)} ${mode}`).toEqual(ref.entry(id, position, mode));
                expect(inc.lastTouched(id, position, mode), `${where()} lastTouched ${id} ${JSON.stringify(position)} ${mode}`).toEqual(ref.lastTouched(id, position, mode));
            }
        }
        // canon.project 输出 32：最近一次定下字段的那一步，就是来历里最后一步剧情变更或给起点的核对点。
        for (const path of ["panel.存款", "character.态度"]) {
            for (const position of positions.filter((_, index) => index % 3 === 0)) {
                const steps = ref.origins({entry: id, path}, position, "actual");
                const touched = inc.lastTouched(id, position, "actual");
                if (typeof steps === "string" || typeof touched === "string") {
                    expect(typeof touched === "string" ? touched : "ok").toBe(typeof steps === "string" ? steps : "ok");
                    continue;
                }
                const last = steps.filter((step) => step.kind === "patch" || (step.kind === "check" && step.result === "anchor")).at(-1);
                expect(touched[path], `${where()} lastTouched 对来历 ${id} ${path} ${JSON.stringify(position)}`).toEqual(last === undefined ? undefined : last.kind === "patch" ? {kind: "patch", change: last.change} : {kind: "check", check: (last as {check: string}).check});
            }
        }
        // 列表元素子字段的来历（事件与归纳键）也比，两种模式都比；只取前三个条目的那一行，全比会让每个种子慢几倍。
        for (const path of ["panel.存款", "character.态度", ...[...inputs.world.entries.keys()].slice(0, 3).map((other) => `know.认得[${other}].看法`)]) {
            for (const position of positions.filter((_, index) => index % 3 === 0)) {
                for (const mode of ["actual", "planned"] as const) expect(inc.origins({entry: id, path}, position, mode), `${where()} origins ${id} ${path} ${mode}`).toEqual(ref.origins({entry: id, path}, position, mode));
            }
        }
        // 来历的一页（增量引擎只数步、只为这一页取值）：第一页、中间的窄窗口、超出总数的偏移。位置取得稀一些：这一组每个种子要
        // 多算不少来历，深处的窗口与跳快照由下面长时间线的用例覆盖。
        for (const path of ["panel.存款", "character.态度", `know.认得[${[...inputs.world.entries.keys()][0]!}].看法`]) {
            for (const position of positions.filter((_, index) => index % 6 === 0)) {
                for (const mode of ["actual", "planned"] as const) {
                    // 参照引擎的一页就是整条来历切出来的（`originsPageOf`）：整条只算一次，几个窗口都从它切。
                    const whole = ref.origins({entry: id, path}, position, mode);
                    for (const [offset, limit] of [[0, 20], [1, 2], [50, 5]] as const) expect(inc.originsPage({entry: id, path}, position, mode, offset, limit), `${where()} originsPage ${id} ${path} ${mode} ${String(offset)}+${String(limit)}`).toEqual(typeof whole === "string" ? whole : originsPageOf(whole, offset, limit));
                }
            }
        }
    }
    for (const position of positions) for (const mode of ["actual", "planned"] as const) expect(inc.pending(position, mode), `${where()} pending ${JSON.stringify(position)} ${mode}`).toEqual(ref.pending(position, mode));
    for (const change of inputs.world.changes.values()) {
        expect(inc.outcome(change.id), `${where()} outcome ${change.id}`).toEqual(ref.outcome(change.id));
        for (const mode of ["actual", "planned"] as const) expect(inc.eventKey(change.id, mode), `${where()} eventKey ${change.id} ${mode}`).toEqual(ref.eventKey(change.id, mode));
    }
    // 带过去的值要的原始状态（worldlines 输出 6）：每条变更之后，前三个条目的数、语义档与带语义档子字段的列表。
    const entries = [...inputs.world.entries.keys()].slice(0, 3);
    for (const change of inputs.world.changes.values()) {
        for (const entry of entries) for (const path of ["panel.存款", "character.态度", "know.认得"]) expect(inc.slotAfter(change.id, {entry, path}), `${where()} slotAfter ${change.id} ${entry} ${path}`).toEqual(ref.slotAfter(change.id, {entry, path}));
        // 同一个点上的来历（含那一刻的归纳步）：只比第一个条目的数与语义档，全比太慢。
        for (const path of ["panel.存款", "character.态度"]) expect(inc.originsAfter(change.id, {entry: entries[0]!, path}), `${where()} originsAfter ${change.id} ${path}`).toEqual(ref.originsAfter(change.id, {entry: entries[0]!, path}));
    }
    for (const position of positions) expect(inc.resolve(position), `${where()} resolve ${JSON.stringify(position)}`).toEqual(ref.resolve(position));
    for (const chapter of inputs.order.ids) for (const mode of ["actual", "planned"] as const) expect(inc.chapterEntries(chapter, mode)).toEqual(ref.chapterEntries(chapter, mode));
}

describe("差分：增量更新与整本重算逐字相同", () => {
    const failures = {applied: 0, failed: 0};
    // 平时跑 6 个种子、每个 60 步；改引擎后可以用环境变量跑得更多（例如 CANON_DIFF_SEEDS=20 CANON_DIFF_STEPS=100），步数多时
    // 单个种子会超过每条 30 秒的上限，要给 `bun test --timeout`。
    const seeds = Array.from({length: Number(process.env.CANON_DIFF_SEEDS ?? 6)}, (_, index) => index + 1);
    const steps = Number(process.env.CANON_DIFF_STEPS ?? 60);
    test.each(seeds)(`种子 %d，${String(steps)} 步`, (seed) => {
        const sim = new Sim(random(seed));
        let incremental: IncrementalEngine = createIncrementalEngine(sim.inputs());
        for (let step = 1; step <= steps; step += 1) {
            const changed = sim.step();
            const inputs = sim.inputs();
            incremental = incremental.update(inputs, changed);
            const reference = createReferenceEngine(inputs);
            compareAll(incremental, reference, inputs, () => `种子 ${String(seed)} 第 ${String(step)} 步（${sim.log.join("；")}）`);
            for (const change of inputs.world.changes.values()) {
                const outcome = reference.outcome(change.id);
                if (outcome === undefined) continue;
                if (outcome.applied) failures.applied += 1;
                else failures.failed += 1;
            }
        }
    }, 30_000);

    test("来历的一页在几百个事件的长时间线上：稠密与稀疏的地址各翻几页，隔得远时跳到快照取值，结果与参照引擎相同", () => {
        const sim = new Sim(random(7));
        for (let n = 0; n < 300; n += 1) {
            const id = `long${String(n)}`;
            // 存款每条都改（稠密）；态度每 37 条记一笔、外观每 41 条换一次（稀疏：相邻两步之间隔着几十个事件；外观每次的值不同，
            // 跳到快照时取错了位置，那一步的结果就会错）；每 50 条里有一条加得太多、套不上。
            const patches: Patch[] = [{op: "add", at: {entry: "e1", path: "panel.存款"}, value: n % 50 === 49 ? -1_000_000 : 1}];
            if (n % 37 === 0) patches.push({op: "note", at: {entry: "e1", path: "character.态度"}, value: `第 ${String(n)} 次`});
            if (n % 41 === 0) patches.push({op: "set", at: {entry: "e1", path: "character.外观"}, value: `第 ${String(n)} 种样子`});
            sim.changes.set(id, {id, text: "长", booked: true, ...placedFields(id, chapter(sim.chapters[n % sim.chapters.length]!, n)), involves: ["e1"], patches, status: "active", by: {kind: "author"}});
            sim.createdAt.set(id, ++sim.version);
        }
        const inputs = sim.inputs();
        const inc = createIncrementalEngine(inputs);
        const ref = createReferenceEngine(inputs);
        const end: ReadPosition = {kind: "chapter", chapter: sim.chapters.at(-1)!, edge: "end"};
        const middle: ReadPosition = {kind: "chapter", chapter: sim.chapters[2]!, edge: "start"};
        for (const path of ["panel.存款", "character.态度", "character.外观"]) {
            for (const position of [end, middle]) {
                for (const [offset, limit] of [[0, 20], [20, 20], [3, 7], [0, 1], [1, 3], [280, 20], [400, 5]] as const) {
                    const page = inc.originsPage({entry: "e1", path}, position, "actual", offset, limit);
                    expect(page, `${path} ${JSON.stringify(position)} ${String(offset)}+${String(limit)}`).toEqual(ref.originsPage({entry: "e1", path}, position, "actual", offset, limit));
                }
            }
        }
        const dense = inc.originsPage({entry: "e1", path: "panel.存款"}, end, "actual", 0, 20);
        const sparse = inc.originsPage({entry: "e1", path: "character.态度"}, end, "actual", 0, 3);
        if (typeof dense === "string" || typeof sparse === "string") throw new Error("position-failed");
        expect([dense.total, sparse.total, sparse.steps.length, sparse.reduced?.kind]).toEqual([294, 9, 3, "reduce"]);
    });

    // 最小复现：计划把存款改成 1，第 2 章的核对点写 1。读条目与来历时核对点总按实际模式比（记录算出的是 0，对不上），按计划模式读也给出
    // textSays: 1；只有待处理才按所读的模式比（model.md 输出 16）。两个引擎要在这一点上一致。
    test("按计划模式读条目的 textSays：核对点按实际模式比，增量引擎与参照实现相同", () => {
        const world = new WorldBuilder()
            .entry("xia", "星瑕", {panel: {存款: 0}})
            .plan("p1", chapter("ch1"), [{op: "set", at: {entry: "xia", path: "panel.存款"}, value: 1}])
            .change("c2", chapter("ch2"), [])
            .check("k1", "xia", "panel.存款", 1, chapter("ch2", 90));
        const inputs = world.inputs();
        const position: ReadPosition = {kind: "chapter", chapter: "ch2", edge: "end"};
        expect(createIncrementalEngine(inputs).entry("xia", position, "planned")).toEqual(createReferenceEngine(inputs).entry("xia", position, "planned"));
    });

    test("序列里套不上的变更足够多（至少 10%），翻转与传染的路径走到了", () => {
        expect(failures.failed / (failures.applied + failures.failed)).toBeGreaterThanOrEqual(0.1);
    });
});
