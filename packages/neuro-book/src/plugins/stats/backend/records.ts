/**
 * 统计落盘的两种记录（docs/specs/stats/local.md 的“副作用与数据”）与日记录的合并规则。都在 user 分区、`locality: "shared"`，
 * 只由服务端入口的写者队列写（`engine.ts`）。
 *
 * - `stats.day`：每天每个声明者一条，资源 id `YYYY-MM-DD.<声明者 id 的短哈希>`。按声明者分开，一个声明者一天的数超过上限
 *   （`too-large`）只影响它自己那一条。
 * - `stats.meta`：一条，记最早有数的日期、写过数的声明者、上次清除的时刻与还没删完的清除范围。读一个范围时日期由 `earliest` 与
 *   今天算出，逐日逐声明者读日记录；写入时先写它、再写日记录，所以中途失败时多出来的是读出来为空的日子，不会有读不到、清不掉的日记录。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {defineRecord} from "nbook/shared/storage";

import {DailyValueSchema, LOCAL_DAY_PATTERN, openLabel} from "../shared/contracts";
import type {LocalDay} from "../shared/contracts";

/** 指标 id → 标签 → 值。计数不为负；每日数值可以为负。 */
const CounterValuesSchema = Type.Record(Type.String(), Type.Record(Type.String(), Type.Integer({minimum: 0})));
const DailyValuesSchema = Type.Record(Type.String(), Type.Record(Type.String(), DailyValueSchema));

const DayValueSchema = Type.Object({
    v: Type.Literal(1),
    /** 声明者的插件 id：资源 id 里只有它的短哈希，合并时用它认出哈希撞上的另一个插件。 */
    plugin: Type.String(),
    counters: CounterValuesSchema,
    daily: DailyValuesSchema,
}, {additionalProperties: false});
export type DayValue = Static<typeof DayValueSchema>;

/** 一个声明者一天的上限：第一阶段的指标量远小于它（t06 计划 9 节）。 */
export const DAY_RECORD_MAX_BYTES = 256 * 1024;

export const DAY_RECORD = defineRecord({key: "stats.day", scope: "user", locality: "shared", version: 1, keyed: true, maxBytes: DAY_RECORD_MAX_BYTES, schema: DayValueSchema});

/**
 * 一次还没删完的清除要删的范围：`earliest` 到 `end`（含）、这些声明者的日记录。清除把 `stats.meta` 写空时一并写下它，逐日逐声明者
 * 删完再写回 null；它不为 null 时，激活与写一批之前都先把删除做完，所以中途失败（包括之后重启）不会让旧数随新数的合并复活。
 *
 * `end` 是开始清除那一刻的“今天后 1 天”（有数的日子最晚到这里），存下来而不是续删时按当时的时钟重算：清除失败后系统日期回拨，
 * 重算的结束日会早于还没删的日子，`clearing` 却照样写回 null，那几天的旧数在时钟走回去之后又读得到。
 */
const ClearingSchema = Type.Object({
    earliest: Type.String({pattern: LOCAL_DAY_PATTERN}),
    end: Type.String({pattern: LOCAL_DAY_PATTERN}),
    plugins: Type.Array(Type.String()),
}, {additionalProperties: false});
export type Clearing = Static<typeof ClearingSchema>;

const MetaValueSchema = Type.Object({
    v: Type.Literal(1),
    earliest: Type.Union([Type.String(), Type.Null()]),
    plugins: Type.Array(Type.String()),
    clearedAt: Type.Union([Type.Integer({minimum: 0}), Type.Null()]),
    clearing: Type.Union([ClearingSchema, Type.Null()]),
}, {additionalProperties: false});
export type MetaValue = Static<typeof MetaValueSchema>;

export const META_RECORD = defineRecord({key: "stats.meta", scope: "user", locality: "shared", version: 1, schema: MetaValueSchema});

export const EMPTY_META: MetaValue = {v: 1, earliest: null, plugins: [], clearedAt: null, clearing: null};

/**
 * 写空 `stats.meta` 时要删的范围：上一次没删完的与现在记着的并在一起，结束日取上一次的与这一次的 `end` 中较晚的；都没有为 null。
 */
export function clearingOf(meta: MetaValue, end: LocalDay): Clearing | null {
    const days = [meta.clearing?.earliest, meta.earliest ?? undefined].filter((value): value is string => value !== undefined).sort();
    if (days.length === 0) return null;
    const previousEnd = meta.clearing?.end;
    return {
        earliest: days[0]!,
        end: previousEnd !== undefined && previousEnd > end ? previousEnd : end,
        plugins: [...new Set([...(meta.clearing?.plugins ?? []), ...meta.plugins])].sort(),
    };
}

/**
 * 声明者 id 的短哈希（64 位 FNV-1a，16 个十六进制字符）：资源 id 只许小写字母、数字与 `._-`，插件 id 不一定合。本插件的源码不引
 * Node 模块（不联网的导入白名单，t06 计划 3.6），所以不用 `node:crypto`。哈希撞上时由日记录里的 `plugin` 认出来。
 */
export function pluginHash(plugin: string): string {
    let hash = 0xcbf29ce484222325n;
    for (const byte of new TextEncoder().encode(plugin)) {
        hash ^= BigInt(byte);
        hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
    }
    return hash.toString(16).padStart(16, "0");
}

export const dayResource = (day: LocalDay, plugin: string): string => `${day}.${pluginHash(plugin)}`;

/** 写一个声明者一天的数时，日记录里已经是另一个插件的数（短哈希撞上了）。 */
export class PluginHashCollision extends Error {
    constructor(readonly plugin: string, readonly holder: string) {
        super(`stats day record of ${holder} has the same resource id as ${plugin}`);
        this.name = "PluginHashCollision";
    }
}

/** 攒着的一个声明者一天的数：指标 → 标签 → 值；`open` 是开放标签的指标。 */
export interface PluginDayBatch {
    readonly counters: Map<string, Map<string, number>>;
    readonly daily: Map<string, Map<string, number>>;
    readonly open: Set<string>;
    /** 折进这一份的记数调用次数：这一份丢掉时按它计少计或丢弃。 */
    calls: number;
}

const capped = (value: number): number => Math.min(value, Number.MAX_SAFE_INTEGER);

/**
 * 按自有属性读写一个以标签（或指标 id）为键的对象。标签是调用方给的任意字符串，`constructor`、`toString` 这样的名字用 `obj[key]`
 * 会读到原型上的函数（相加得到字符串，记录随之不合 schema、整批降级），`__proto__` 用赋值会改原型而不是写下字段。展开（`{...x}`）
 * 本身按自有属性复制，不受影响。
 */
function ownValue<T>(object: Readonly<Record<string, T>>, key: string): T | undefined {
    return Object.hasOwn(object, key) ? object[key] : undefined;
}

function setOwn<T>(object: Record<string, T>, key: string, value: T): void {
    Object.defineProperty(object, key, {value, writable: true, enumerable: true, configurable: true});
}

/**
 * 把攒着的一份合并进日记录的当前值（`update` 的 `change`）：计数相加并封顶，每日数值覆盖；开放标签的上限对照记录里已有的取值。
 * 当前值属于另一个插件时抛 `PluginHashCollision`，`update` 不写入。
 */
export function mergeDay(current: DayValue | null, plugin: string, batch: PluginDayBatch): DayValue {
    if (current !== null && current.plugin !== plugin) throw new PluginHashCollision(plugin, current.plugin);
    const counters: Record<string, Record<string, number>> = {...current?.counters};
    const daily: Record<string, Record<string, number>> = {...current?.daily};
    for (const [metric, labels] of batch.counters) {
        const target: Record<string, number> = {...ownValue(counters, metric)};
        for (const [label, by] of labels) {
            const at = batch.open.has(metric) ? openLabel(target, label) : label;
            setOwn(target, at, capped((ownValue(target, at) ?? 0) + by));
        }
        setOwn(counters, metric, target);
    }
    for (const [metric, labels] of batch.daily) {
        const target: Record<string, number> = {...ownValue(daily, metric)};
        for (const [label, value] of labels) setOwn(target, batch.open.has(metric) ? openLabel(target, label) : label, value);
        setOwn(daily, metric, target);
    }
    return {v: 1, plugin, counters, daily};
}
