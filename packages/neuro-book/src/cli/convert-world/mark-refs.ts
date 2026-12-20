/**
 * 标注的载荷里指着剧情变更的位置（docs/specs/canon/conversion.md 输出 6 的“改指”）。标注的种类由插件登记，这个命令不加载自装插件，但旧版
 * 发布时把每条引用的路径存进了修订的 `refs`：照它学出一种标注的哪个字段是剧情变更的 id，以后这种标注都按它改指。
 */

import type {Mark} from "@notnotype/nb-canon";

import type {OldKind, OldRevision} from "./format2";

/** 载荷里的一步：对象的键，或列表的每一项（null）。 */
type Step = string | null;
interface MarkHost {
    readonly marks?: readonly Mark[];
    readonly told?: unknown;
    readonly retold?: Readonly<Record<string, readonly MarkHost[]>>;
    readonly id?: string;
}

/** 对象上挂标注的各处，路径与旧修订 `refs` 里的写法相同。 */
function hosts(kind: OldKind, value: unknown): {readonly path: string; readonly marks: readonly Mark[]}[] {
    if (value === null || typeof value !== "object") return [];
    const object = value as MarkHost;
    const tellings = (base: string, list: readonly MarkHost[]) => list.map((telling) => ({path: `${base}[${telling.id ?? ""}].marks`, marks: telling.marks ?? []}));
    return [
        ...(kind === "change" || kind === "decision" ? [{path: "marks", marks: object.marks ?? []}] : []),
        ...(kind === "change" ? tellings("told", object.told as readonly MarkHost[]) : []),
        ...(kind === "check" ? [{path: "told.marks", marks: (object.told as MarkHost).marks ?? []}] : []),
        ...(kind === "entry" ? Object.entries(object.retold ?? {}).flatMap(([address, list]) => tellings(`retold[${JSON.stringify(address)}]`, list)) : []),
    ];
}

const stepsOf = (path: string): Step[] => [...path.matchAll(/\.([^.[\]]+)|\[(\d+)\]/gu)].map(([, key]) => key ?? null);

function replace(value: unknown, steps: readonly Step[], to: (id: string) => string): unknown {
    const [step, ...rest] = steps;
    if (step === undefined) return typeof value === "string" ? to(value) : value;
    if (step === null) return Array.isArray(value) ? value.map((item) => replace(item, rest, to)) : value;
    if (value === null || typeof value !== "object" || !Object.hasOwn(value, step)) return value;
    return {...value, [step]: replace((value as Record<string, unknown>)[step], rest, to)};
}

export class MarkRefs {
    readonly #fields = new Map<string, Map<string, readonly Step[]>>();

    /** 从一条修订存下的引用里学：`touched` 是它改到的对象改完以后的样子。 */
    learn(revision: OldRevision, touched: readonly {readonly kind: OldKind; readonly value: unknown}[]): void {
        const paths = (revision.refs ?? []).filter((ref) => ref.target.kind === "change" && ref.path.includes("marks["));
        if (paths.length === 0) return;
        for (const {kind, value} of touched) for (const host of hosts(kind, value)) for (const [index, mark] of host.marks.entries()) {
            const base = `${host.path}[${String(index)}]`;
            for (const {path, target} of paths) {
                if (!path.startsWith(`${base}.`)) continue;
                const steps = stepsOf(path.slice(base.length));
                // 一次修订改到几个对象时，路径分不出是谁的：值对得上的才是。
                let found = false;
                replace(mark, steps, (id) => {
                    found ||= id === target.id;
                    return id;
                });
                if (found) this.#fields.set(mark.kind, (this.#fields.get(mark.kind) ?? new Map<string, readonly Step[]>()).set(JSON.stringify(steps), steps));
            }
        }
    }

    /** 一条标注改指以后的样子；没有要改的时原样返回。 */
    redirect(mark: Mark, target: ReadonlyMap<string, string>): Mark {
        let changed = false;
        let result: unknown = mark;
        for (const steps of this.#fields.get(mark.kind)?.values() ?? []) result = replace(result, steps, (id) => {
            changed ||= target.has(id);
            return target.get(id) ?? id;
        });
        return changed ? (result as Mark) : mark;
    }

    /** 一个对象的标注里指着哪些剧情变更。 */
    targets(kind: OldKind, value: unknown): string[] {
        const found: string[] = [];
        if (this.#fields.size === 0) return found;
        for (const host of hosts(kind, value)) for (const mark of host.marks) for (const steps of this.#fields.get(mark.kind)?.values() ?? []) replace(mark, steps, (id) => {
            found.push(id);
            return id;
        });
        return found;
    }
}
