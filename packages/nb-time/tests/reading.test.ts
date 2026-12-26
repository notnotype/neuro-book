import {describe, expect, test} from "bun:test";

import {compileCalendar, dateRange, GREGORIAN, lowerStatement, readChineseTime, readNumber, validateStatements, type Calendar, type DayOne, type Statement} from "../src/index";

/** 王历（time.md 验收 1）：一天 48 小时、12 个月有名字、每 3 年第 12 月多 1 天；时段“清晨”“深夜”。 */
const ROYAL: Calendar = {
    version: 1,
    unit: "minute",
    hoursPerDay: 48,
    minutesPerHour: 60,
    months: ["初月", "冰月", "雪月", "风月", "花月", "雨月", "夏月", "火月", "谷月", "叶月", "雾月", "霜月"].map((name, index) => ({id: `r${String(index + 1)}`, name, days: 30})),
    leap: [{every: 3, months: {r12: 31}}],
    eras: [{id: "royal", name: "王历", start: 1}],
    periods: [{id: "dawn", name: "清晨", from: 4, to: 10}, {id: "night", name: "深夜", from: 44, to: 4}],
};
const ROYAL_DAY_ONE: DayOne = {era: "royal", year: 612, month: "r12", day: 1};

/** 公历加星瑕里写到的几个时段；第 1 天是 2025 年 3 月 1 日（原型样本的约定）。 */
const SAMPLE: Calendar = {
    ...GREGORIAN,
    periods: [
        {id: "dawn", name: "清晨", from: 5, to: 8},
        {id: "noon", name: "中午", from: 11, to: 14},
        {id: "night", name: "夜里", from: 20, to: 2},
        {id: "late", name: "深夜", from: 23, to: 4},
        {id: "midnight", name: "午夜", from: 23, to: 1},
        {id: "zi", name: "子时", from: 23, to: 1},
    ],
};
const SAMPLE_DAY_ONE: DayOne = {year: 2025, month: "m3", day: 1};

const basis = {kind: "author"} as const;
const REF = "e1";

/** 读出的说法（去掉原话与来源，比内容）；`rules` 另给每个候选属于哪一类。 */
function read(text: string, options: {calendar?: Calendar; dayOne?: DayOne | null; ref?: string | null} = {}) {
    const calendar = options.calendar ?? ROYAL;
    const dayOne = options.dayOne === undefined ? (calendar === ROYAL ? ROYAL_DAY_ONE : SAMPLE_DAY_ONE) : (options.dayOne ?? undefined);
    const ref = options.ref === undefined ? REF : (options.ref ?? undefined);
    const readings = readChineseTime(text, {calendar, basis, ...(dayOne === undefined ? {} : {dayOne}), ...(ref === undefined ? {} : {ref})});
    return readings.map((reading) => {
        const {quote: _quote, basis: _basis, ...rest} = reading.statement as Statement & {quote?: string};
        return {rule: reading.rule, assumed: reading.assumed, statement: rest};
    });
}
const statements = (text: string, options?: Parameters<typeof read>[1]) => read(text, options).map((reading) => reading.statement);

describe("canon.time 输出 19：数", () => {
    const table: [string, number | null][] = [
        ["15", 15], ["１５", 15], ["十五", 15], ["二十三", 23], ["一百零五", 105], ["两", 2], ["十", 10], ["三十", 30], ["〇", 0],
        ["二〇二五", 2025], ["一千二百三十四", 1234], ["一万二千", 12000], ["一万零五", 10005], ["一百五", 150], ["六百一十二", 612],
        ["两百", 200], ["两千", 2000], ["一万两千", 12000], ["一千二", 1200], ["一百二十三", 123],
        // 没有数的“万”、“两”放在个位或十位后、两位连写的数字不是数
        ["万", null], ["二两", null], ["二十两", null], ["一百两", null], ["两十五", null], ["五五", null], ["九八", null], ["〇五", null], ["〇〇一", null],
        ["", null], ["一百二百", null], ["十百", null], ["二十十", null], ["一百零", null], ["一万二", null], ["五五十", null], ["三天", null], ["99999999999999999999", null],
    ];
    test.each(table)("“%s” 读成 %p", (text, expected) => {
        expect(readNumber(text)).toBe(expected);
    });
});

describe("canon.time 输出 19：日期", () => {
    const table: [string, object][] = [
        ["王历612年霜月3日", {kind: "date", era: "royal", year: 612, month: "r12", day: 3}],
        ["王历 612 年霜月", {kind: "date", era: "royal", year: 612, month: "r12"}],
        ["王历六百一十二年", {kind: "date", era: "royal", year: 612}],
        ["王历３年", {kind: "date", era: "royal", year: 3}],
        ["王历612年霜月3日深夜", {kind: "date", era: "royal", year: 612, month: "r12", day: 3, period: "night"}],
        ["王历612年十二月三号", {kind: "date", era: "royal", year: 612, month: "r12", day: 3}],
        ["612年霜月", {kind: "date", year: 612, month: "r12"}],
        ["三年霜月", {kind: "date", year: 3, month: "r12"}],
        ["约王历612年", {kind: "date", era: "royal", year: 612, approx: true}],
        ["大约王历612年霜月", {kind: "date", era: "royal", year: 612, month: "r12", approx: true}],
        ["王历612年霜月左右", {kind: "date", era: "royal", year: 612, month: "r12", approx: true}],
    ];
    test.each(table)("“%s”", (text, expected) => {
        expect(statements(text)).toEqual([expected] as Statement[]);
        expect(read(text)[0]!.rule).toBe("date");
        expect(read(text)[0]!.assumed).toEqual([]);
    });

    test("按公历写的年月日（含 ISO 写法）读成不带纪的绝对年份", () => {
        const gregorian = {calendar: SAMPLE};
        expect(statements("2025年9月3日夜里", gregorian)).toEqual([{kind: "date", year: 2025, month: "m9", day: 3, period: "night"}] as Statement[]);
        expect(statements("２０２５年９月", gregorian)).toEqual([{kind: "date", year: 2025, month: "m9"}] as Statement[]);
        expect(statements("二〇二五年九月", gregorian)).toEqual([{kind: "date", year: 2025, month: "m9"}] as Statement[]);
        expect(statements("2025-09-03", gregorian)).toEqual([{kind: "date", year: 2025, month: "m9", day: 3}] as Statement[]);
        expect(statements("2025.9", gregorian)).toEqual([{kind: "date", year: 2025, month: "m9"}] as Statement[]);
        // 不写纪的年份单独写时要是四位数
        expect(statements("2025年", gregorian)).toEqual([{kind: "date", year: 2025}] as Statement[]);
        expect(statements("二〇二五年", gregorian)).toEqual([{kind: "date", year: 2025}] as Statement[]);
        expect(statements("公元2025年", gregorian)).toEqual([{kind: "date", era: "ad", year: 2025}] as Statement[]);
    });

    test("ISO 写法要四位年份和同一种分隔；月份越界读不出（不抛错）", () => {
        const gregorian = {calendar: SAMPLE};
        for (const text of ["300.5", "612.5", "2025-13-01", "2025-0-1", "2025.13", "2025-9/3", "2025-09-03-1", "12025-09"]) expect(statements(text, gregorian)).toEqual([]);
        expect(statements("2025/9/3", gregorian)).toEqual([{kind: "date", year: 2025, month: "m9", day: 3}] as Statement[]);
        // 王历只有十二个月
        expect(statements("2025-13-01")).toEqual([]);
    });

    test("只写月、没写年：年取第 1 天的，并标出补了年；只写日、没写月读不出", () => {
        expect(read("霜月三日清晨")).toEqual([{rule: "date", assumed: ["year"], statement: {kind: "date", era: "royal", year: 612, month: "r12", day: 3, period: "dawn"}}] as never);
        expect(read("十二月3号")[0]!.assumed).toEqual(["year"]);
        expect(read("霜月5号")[0]!.assumed).toEqual(["year"]);
        for (const text of ["5号", "三日", "三十日", "3号清晨"]) expect(statements(text)).toEqual([]);
        expect(statements("三月", {dayOne: null})).toEqual([]);
        expect(statements("3月", {calendar: SAMPLE})).toEqual([{kind: "date", year: 2025, month: "m3"}] as Statement[]);
    });

    test("日期在历法里不成立、级别不连续、认不出的时段都读不出", () => {
        // 612 年（每 3 年一闰）霜月有 31 天，613 年只有 30 天
        expect(statements("王历612年霜月31日")).toHaveLength(1);
        expect(statements("王历613年霜月31日")).toEqual([]);
        expect(statements("王历612年31日")).toEqual([]);
        expect(statements("王历612年霜月3日雨夜")).toEqual([]);
        expect(statements("王历612年霜月夜里")).toEqual([]);
        expect(statements("王历612年十三月")).toEqual([]);
        expect(statements("王历前3年")).toEqual([]);
    });

    test("不写纪的“N 年”是一段时间，不读成第 N 年（后面没有月、日、又不是四位数时）", () => {
        for (const text of ["两年", "十年", "612年", "一百年", "两百年左右", "约三百年", "三百年", "一千年", "一千万年", "100年"]) expect(statements(text)).toEqual([]);
        expect(statements("三十年前", {ref: null})).toEqual([]);
    });

    test("纪名、月名互为前缀时认长的；时段名只整个匹配", () => {
        const nested: Calendar = {
            ...ROYAL,
            months: [{id: "a", name: "雪", days: 30}, {id: "b", name: "雪月", days: 30}],
            leap: [],
            eras: [{id: "short", name: "王", start: 1}, {id: "royal", name: "王历", start: 1}],
            periods: [{id: "night", name: "夜", from: 20, to: 4}, {id: "late", name: "深夜", from: 44, to: 4}],
        };
        const dayOne: DayOne = {era: "royal", year: 5, month: "b", day: 1};
        expect(statements("王历5年雪月3日深夜", {calendar: nested, dayOne})).toEqual([{kind: "date", era: "royal", year: 5, month: "b", day: 3, period: "late"}] as Statement[]);
        expect(statements("王5年雪3日夜", {calendar: nested, dayOne})).toEqual([{kind: "date", era: "short", year: 5, month: "a", day: 3, period: "night"}] as Statement[]);
        expect(statements("第3天深夜", {calendar: nested, dayOne})).toEqual([{kind: "date", era: "royal", year: 5, month: "b", day: 3, period: "late"}] as Statement[]);
        // 时段名只认整个相等，不认“包含”
        expect(statements("第3天深夜里", {calendar: nested, dayOne})).toEqual([]);
        expect(statements("第 3 天夜里", {calendar: SAMPLE}).length).toBe(1);
        expect(statements("第 3 天深夜里", {calendar: SAMPLE})).toEqual([]);
    });
});

describe("canon.time 输出 20：第 N 天", () => {
    test("第 N 天读成第 1 天之后 N−1 天的日期，带时段名时加时段", () => {
        expect(statements("第三天清晨")).toEqual([{kind: "date", era: "royal", year: 612, month: "r12", day: 3, period: "dawn"}] as Statement[]);
        expect(read("第三天")[0]!.rule).toBe("day-number");
        expect(statements("第 1 天")).toEqual([{kind: "date", era: "royal", year: 612, month: "r12", day: 1}] as Statement[]);
        // 612 年霜月 31 天：第 32 天是下一年初月 1 日，第 40 天是 613 年初月 9 日
        expect(statements("第三十一天")).toEqual([{kind: "date", era: "royal", year: 612, month: "r12", day: 31}] as Statement[]);
        expect(statements("第 40 天")).toEqual([{kind: "date", era: "royal", year: 613, month: "r1", day: 9}] as Statement[]);
        expect(statements("第３天")).toEqual(statements("第三天"));
        expect(statements("第三天左右")).toEqual([{kind: "date", era: "royal", year: 612, month: "r12", day: 3, approx: true}] as Statement[]);
    });

    test("按公历的第 1 天推过月、年", () => {
        const sample = {calendar: SAMPLE};
        expect(statements("第 66 天中午", sample)).toEqual([{kind: "date", year: 2025, month: "m5", day: 5, period: "noon"}] as Statement[]);
        expect(statements("第 42 天", sample)).toEqual([{kind: "date", year: 2025, month: "m4", day: 11}] as Statement[]);
        expect(statements("第 366 天", sample)).toEqual([{kind: "date", year: 2026, month: "m3", day: 1}] as Statement[]);
    });

    test("没给第 1 天、第 1 天不合历法、N 不是正整数、时段不认识时读不出", () => {
        expect(statements("第三天清晨", {dayOne: null})).toEqual([]);
        expect(statements("第三天清晨", {dayOne: {era: "royal", year: 612, month: "nope", day: 1}})).toEqual([]);
        expect(statements("第三天清晨", {dayOne: {era: "royal", year: 613, month: "r12", day: 31}})).toEqual([]);
        expect(statements("第 0 天")).toEqual([]);
        expect(statements("第三天雨夜")).toEqual([]);
    });
});

describe("canon.time 输出 19：相对、模糊词与同时", () => {
    const after = (min: number, max: number, unit: string) => ({kind: "after", of: REF, gap: {min, max, unit}});
    const before = (min: number, max: number, unit: string) => ({kind: "before", of: REF, gap: {min, max, unit}});
    const table: [string, object][] = [
        ["三天后", after(3, 3, "day")],
        ["3天之后", after(3, 3, "day")],
        ["三十天以后", after(30, 30, "day")],
        ["三天过后", after(3, 3, "day")],
        ["两个月前", before(2, 2, "month")],
        ["三个月后", after(3, 3, "month")],
        ["十八个月之后", after(18, 18, "month")],
        ["一年之前", before(1, 1, "year")],
        ["两个小时后", after(2, 2, "hour")],
        ["十分钟以前", before(10, 10, "minute")],
        ["过了三天", after(3, 3, "day")],
        ["又过了两年", after(2, 2, "year")],
        ["隔了三天之后", after(3, 3, "day")],
        ["两三天后", after(2, 3, "day")],
        ["三到五天后", after(3, 5, "day")],
        ["三年多以后", after(3, 4, "year")],
        ["一年半后", after(18, 18, "month")],
        ["半年前", before(6, 6, "month")],
        ["半天后", after(24, 24, "hour")],
        ["半小时后", after(30, 30, "minute")],
    ];
    test.each(table)("“%s”", (text, expected) => {
        expect(statements(text)).toEqual([expected] as Statement[]);
        expect(read(text)[0]!.rule).toBe("relative");
    });

    test("半年、N 年半按历法一年的月数算，奇数个月的历法没有半年", () => {
        const ten: Calendar = {...ROYAL, months: ROYAL.months.slice(0, 10), leap: []};
        const nine: Calendar = {...ROYAL, months: ROYAL.months.slice(0, 9), leap: []};
        const tenDayOne: DayOne = {era: "royal", year: 612, month: "r10", day: 1};
        expect(statements("半年前", {calendar: ten, dayOne: tenDayOne})).toEqual([before(5, 5, "month")] as Statement[]);
        expect(statements("一年半后", {calendar: ten, dayOne: tenDayOne})).toEqual([after(15, 15, "month")] as Statement[]);
        expect(statements("两年半后", {calendar: ten, dayOne: tenDayOne})).toEqual([after(25, 25, "month")] as Statement[]);
        for (const text of ["半年前", "一年半后"]) expect(statements(text, {calendar: nine, dayOne: {era: "royal", year: 612, month: "r9", day: 1}})).toEqual([]);
        // 王历十二个月：同一句话照旧
        expect(statements("半年前")).toEqual([before(6, 6, "month")] as Statement[]);
    });

    test("模糊词按词表换成 {word}", () => {
        expect(statements("几天后")).toEqual([{kind: "after", of: REF, gap: {word: "几天"}}] as Statement[]);
        expect(statements("不久之后")).toEqual([{kind: "after", of: REF, gap: {word: "不久"}}] as Statement[]);
        expect(statements("多年以后")).toEqual([{kind: "after", of: REF, gap: {word: "多年"}}] as Statement[]);
        expect(statements("几年前")).toEqual([{kind: "before", of: REF, gap: {word: "几年"}}] as Statement[]);
        expect(read("几天后")[0]!.rule).toBe("fuzzy");
        // 词表里没有的词读不出；传进来的词表里有就读得出
        expect(statements("好些天后")).toEqual([]);
        const custom = readChineseTime("一阵子之后", {calendar: ROYAL, basis, ref: REF, fuzzy: {words: {一阵子: {min: 1, max: 3, unit: "month"}}, approx: {year: 1, month: 1, day: 1, hour: 1}}});
        expect(custom.map((reading) => reading.statement)).toMatchObject([{kind: "after", gap: {word: "一阵子"}}]);
    });

    test("同时、与此同时读成间隔为零的 after（单位取历法自己的）", () => {
        expect(statements("同时")).toEqual([{kind: "after", of: REF, gap: {min: 0, max: 0, unit: "minute"}}] as Statement[]);
        expect(statements("与此同时。")).toEqual(statements("同时"));
        expect(read("同时")[0]!.rule).toBe("simultaneous");
        expect(statements("同时", {calendar: {...ROYAL, unit: "day", periods: []}, dayOne: null})).toEqual([{kind: "after", of: REF, gap: {min: 0, max: 0, unit: "day"}}] as Statement[]);
    });

    test("没给参照事件时相对的写法读不出；单位比历法细、写矛盾、数不对的读不出", () => {
        for (const text of ["三天后", "几天后", "同时", "过了三天"]) expect(statements(text, {ref: null})).toEqual([]);
        expect(statements("两小时后", {calendar: {...ROYAL, unit: "day", periods: []}})).toEqual([]);
        expect(statements("过了三天前")).toEqual([]);
        // 不带“个”的“N 月后”多半指月份，不读成“N 个月后”
        for (const text of ["三月后", "三月以后", "二月之前", "一月前", "十三月后", "过了三月", "三月多以后"]) expect(statements(text)).toEqual([]);
        // “个”只跟月、小时
        for (const text of ["三个年后", "三个天后", "三个分钟后", "三个日后"]) expect(statements(text)).toEqual([]);
        // 连写的数、逐位的数不拼成一个数
        for (const text of ["五五天后", "三三年后", "九八年前", "3 5天后", "三 五天后", "二〇二五天后", "三三到五天后"]) expect(statements(text)).toEqual([]);
        expect(statements("35天后")).toEqual([{kind: "after", of: REF, gap: {min: 35, max: 35, unit: "day"}}] as Statement[]);
        expect(statements("0天后")).toEqual([]);
        expect(statements("五到三天后")).toEqual([]);
        expect(statements("三到五年多后")).toEqual([]);
        // 相对的写法不收“约”：不当作精确的说法存
        expect(statements("约三天后")).toEqual([]);
    });
});

describe("canon.time 输出 18、19：读不出的交给调用方存原话", () => {
    // 原型样本（星瑕）时间栏里出现过的、规则读不出的说法，加 Spec 验收 7 的“中秋那天”
    const unread = ["三天\n后", "三天后\n同时", "中秋那天", "三年前的秋天", "三年前冬至夜", "半年前的雨夜", "冬至前两天", "冬至前十天", "冬至子时", "冬至夜", "文化祭那天下午", "文化祭之后", "开学前一周", "第 25 天雨夜", "", "   ", "。"];
    test.each(unread)("“%s” 读不出", (text) => {
        expect(read(text, {calendar: SAMPLE})).toEqual([]);
    });

    test("星瑕样本里能读的说法：第 N 天加时段，与单写“三年前”“一年前”“半年前”", () => {
        const sample = {calendar: SAMPLE};
        expect(statements("第 3 天夜里", sample)).toEqual([{kind: "date", year: 2025, month: "m3", day: 3, period: "night"}] as Statement[]);
        expect(statements("第 3 天午夜", sample)).toEqual([{kind: "date", year: 2025, month: "m3", day: 3, period: "midnight"}] as Statement[]);
        expect(statements("第 80 天夜里", sample)).toEqual([{kind: "date", year: 2025, month: "m5", day: 19, period: "night"}] as Statement[]);
        expect(statements("第 51 天深夜", sample)).toEqual([{kind: "date", year: 2025, month: "m4", day: 20, period: "late"}] as Statement[]);
        expect(statements("三年前", sample)).toEqual([{kind: "before", of: REF, gap: {min: 3, max: 3, unit: "year"}}] as Statement[]);
        expect(statements("一年前", sample)).toEqual([{kind: "before", of: REF, gap: {min: 1, max: 1, unit: "year"}}] as Statement[]);
        expect(statements("半年前", sample)).toEqual([{kind: "before", of: REF, gap: {min: 6, max: 6, unit: "month"}}] as Statement[]);
    });

    test("原话超过 200 个 UTF-16 码元读不出", () => {
        expect(statements("三天后" + "。".repeat(300))).toEqual([]);
        // 长度按去掉首尾空白后的原话算
        expect(readChineseTime("三天后".padEnd(201, " "), {calendar: ROYAL, basis, ref: REF})).toHaveLength(1);
        expect(readChineseTime(`三天后${"。".repeat(197)}`, {calendar: ROYAL, basis, ref: REF})).toHaveLength(1);
        expect(readChineseTime(`三天后${"。".repeat(198)}`, {calendar: ROYAL, basis, ref: REF})).toEqual([]);
        // 首尾的换行属于空白，被去掉；夹在中间的换行读不出
        expect(readChineseTime("\n三天后\n", {calendar: ROYAL, basis, ref: REF}).map((reading) => reading.statement)).toMatchObject([{quote: "三天后"}]);
    });
});

describe("canon.time 输出 19：读出的说法", () => {
    const texts = ["王历612年霜月3日清晨", "第三天清晨", "三天后", "几天前", "同时", "约王历612年", "两三天后", "霜月5号"];

    test("带原话与调用方给的来源；同一份输入总给同一份结果", () => {
        const options = {calendar: ROYAL, basis: {kind: "inferred", note: "规则读法"} as const, dayOne: ROYAL_DAY_ONE, ref: REF};
        for (const text of texts) {
            const first = readChineseTime(`  ${text} `, options);
            expect(first).toHaveLength(1);
            expect(first[0]!.statement).toMatchObject({quote: text, basis: {kind: "inferred", note: "规则读法"}});
            expect(readChineseTime(`  ${text} `, options)).toEqual(first);
        }
    });

    test("读出的每条说法都合规则，也能降成约束（不会写进去才发现不成立）", () => {
        const compiled = compileCalendar(ROYAL);
        for (const text of texts) {
            const [reading] = readChineseTime(text, {calendar: ROYAL, basis, dayOne: ROYAL_DAY_ONE, ref: REF});
            expect(validateStatements([reading!.statement], ROYAL)).toEqual([]);
            expect(lowerStatement(reading!.statement, compiled, {words: {几天: {min: 2, max: 9, unit: "day"}}, approx: {year: 1, month: 1, day: 1, hour: 1}}).kind).toBe("constraints");
        }
    });

    test("第 N 天读出的日期就是第 1 天之后 N−1 天那一天（按日序号对拍）", () => {
        const compiled = compileCalendar(ROYAL);
        const start = dateRange(compiled, ROYAL_DAY_ONE);
        if ("invalid" in start) throw new Error("fixture");
        for (const n of [1, 2, 30, 31, 32, 61, 100, 365, 1000]) {
            const [reading] = readChineseTime(`第${String(n)}天`, {calendar: ROYAL, basis, dayOne: ROYAL_DAY_ONE});
            const range = dateRange(compiled, reading!.statement as never);
            if ("invalid" in range) throw new Error("range");
            expect(range.lo).toBe(start.lo + (n - 1) * compiled.ticksPerDay);
        }
    });
});

describe("canon.time 输出 19：持续、年龄与写明是哪件事的（作者打字时的读法）", () => {
    const options = {calendar: ROYAL, basis, ref: REF} as const;
    const events: Readonly<Record<string, readonly string[]>> = {最后的晚餐: ["c1"], 深夜敲门: ["c2", "c3"], 文化祭: ["c4"]};
    const people: Readonly<Record<string, readonly string[]>> = {星瑕: ["e1"]};
    const author = (text: string, bareGap = true) => readChineseTime(text, {...options, bareGap, findEvents: (name) => events[name] ?? [], findPeople: (name) => (name === null ? ["e1", "e2"] : (people[name] ?? []))}).map(({statement}) => {
        const {quote, basis: _basis, ...rest} = statement;
        expect(quote).toBe(text.trim());
        return rest;
    });
    const lasts = (min: number, max: number, unit: string) => ({kind: "lasts", lasts: {min, max, unit}});

    test("持续：写了“持续、整整、历时”的直接读成持续；光写一段间隔时先给持续、再给参照之后，不让挑的场合不读", () => {
        expect(author("持续两年")).toEqual([lasts(2, 2, "year")] as never);
        expect(author("整整三天")).toEqual([lasts(3, 3, "day")] as never);
        expect(author("历时半年之久")).toEqual([lasts(6, 6, "month")] as never);
        expect(author("两周后")).toEqual([{kind: "after", of: REF, gap: {min: 14, max: 14, unit: "day"}}] as never);
        expect(author("两年")).toEqual([lasts(2, 2, "year"), {kind: "after", of: REF, gap: {min: 2, max: 2, unit: "year"}}] as never);
        expect(author("两年", false)).toEqual([]);
    });

    test("年龄：没写名字给这件事里的每个人一种，写了名字只给他；连写的两个岁数读成范围；不认识的名字读不出", () => {
        expect(author("十五岁那年")).toEqual([{kind: "age", who: "e1", years: {min: 15, max: 15}}, {kind: "age", who: "e2", years: {min: 15, max: 15}}] as never);
        expect(author("星瑕十五六岁时")).toEqual([{kind: "age", who: "e1", years: {min: 15, max: 16}}] as never);
        expect(author("路人十五岁")).toEqual([]);
        expect(readChineseTime("十五岁那年", options)).toEqual([]);
    });

    test("写明是哪件事：间隔在前在后都认，名字里本来有“后”也认；对着结束的带 edge；找到两件给两种；找不到读不出", () => {
        const day = (n: number) => ({min: n, max: n, unit: "day"});
        expect(author("最后的晚餐之后三天")).toEqual([{kind: "after", of: "c1", gap: day(3)}] as never);
        expect(author("在「文化祭」结束以后两天")).toEqual([{kind: "after", of: "c4", edge: "end", gap: day(2)}] as never);
        expect(author("文化祭前一周")).toEqual([{kind: "before", of: "c4", gap: day(7)}] as never);
        expect(author("文化祭三天后")).toEqual([{kind: "after", of: "c4", gap: day(3)}] as never);
        expect(author("深夜敲门之后")).toEqual([{kind: "after", of: "c2"}, {kind: "after", of: "c3"}] as never);
        expect(author("期末考之后三天")).toEqual([]);
        // 间隔与“前”写在那件事前面：是它在三天前，还是它的三天前，读法正好相反
        expect(author("三天前文化祭")).toEqual([]);
        expect(author("三天前，文化祭")).toEqual([]);
        expect(author("文化祭三天前")).toEqual([{kind: "before", of: "c4", gap: day(3)}] as never);
    });
});
