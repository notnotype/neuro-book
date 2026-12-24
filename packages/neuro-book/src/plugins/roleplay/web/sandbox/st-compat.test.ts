/** 酒馆接口的适配（docs/specs/roleplay/trial.md 输出 43）：在假的窗口上跑那段脚本，看它把酒馆的调用翻成 `NBCard` 的哪一个。 */

import {describe, expect, test} from "bun:test";

import {ST_COMPAT} from "./st-compat";

type Loose = Record<string, any>; // 酒馆的接口没有类型，卡片当动态对象用
function tavern(vars: Loose = {"灯油": 7, "沈栖.好感度": 12, "有信": true}) {
    const calls: unknown[][] = [];
    const reports: string[] = [];
    const listeners = new Set<() => void>();
    const shot = {game: {player: "陈默", card: "手札"}, vars, turns: [{id: "a", kind: "opening", speaker: "手札", text: "雨。"}, {id: "b", kind: "user", speaker: "陈默", text: "我推门。"}, {id: "c", kind: "host", speaker: "手札", text: "灯灭了。"}]};
    const record = (name: string, value: unknown) => (...args: unknown[]) => {
        calls.push([name, ...args]);
        return Promise.resolve(value);
    };
    const card = {
        patchVars: (ops: readonly {readonly key: string; readonly value: unknown}[]) => {
            calls.push(["patchVars", ops]);
            return Promise.resolve(Object.fromEntries(ops.map((op) => [op.key, op.value])));
        },
        rollDice: record("rollDice", {total: 4}), fillDraft: record("fillDraft", undefined), submitAction: record("submitAction", undefined), generateScoped: record("generateScoped", {text: "雾来了。"}),
        onTurnChange: (callback: () => void) => {
            listeners.add(callback);
            return () => listeners.delete(callback);
        },
    };
    const window: Loose = {};
    (new Function("window", `return (${ST_COMPAT})`)(window) as (...args: unknown[]) => void)(card, (reason: string, action: string) => reports.push(`${reason} ${action}`), () => shot, () => undefined);
    return {window, calls, reports, turn: () => listeners.forEach((listener) => listener())};
}

describe("酒馆接口的适配", () => {
    test("变量同步读：平铺、按层级与 stat_data 都读得到；改哪项写哪项，写完当场读到新的", async () => {
        const {window: st, calls} = tavern();
        expect(st["getVariables"]({type: "message"})).toMatchObject({灯油: 7, 沈栖: {好感度: 12}, stat_data: {灯油: 7, 沈栖: {好感度: 12}}});
        await st["TavernHelper"].insertOrAssignVariables({stat_data: {灯油: 6, 沈栖: {好感度: [13, "聊得来就加"]}}});
        expect(calls).toEqual([["patchVars", [{op: "set", key: "灯油", value: 6}, {op: "set", key: "沈栖.好感度", value: 13}]]]);
        expect(st["getVariables"]().stat_data.沈栖.好感度).toBe(13);
        // 整份读出来、改一处、整份写回去：只写改了的那处。
        await st["updateVariablesWith"]((all: Loose) => {
            all["stat_data"]["灯油"] = 5;
            return all;
        });
        expect(calls.at(-1)).toEqual(["patchVars", [{op: "set", key: "灯油", value: 5}]]);
        await st["replaceVariables"](st["getVariables"]());
        expect(calls).toHaveLength(2);
    });

    test("楼层只给看得见的那几段；范围照酒馆的写法，倒着数也行", () => {
        const {window: st} = tavern();
        const texts = (range?: unknown): string[] => st["getChatMessages"](range).map((item: Loose) => item["message"]);
        expect([texts(-1), texts(0), texts("0-{{lastMessageId}}"), texts("1-2"), texts("别的")]).toEqual([["灯灭了。"], ["雨。"], ["雨。", "我推门。", "灯灭了。"], ["我推门。", "灯灭了。"], []]);
        expect(st["getChatMessages"](1)[0]).toMatchObject({message_id: 1, role: "user", name: "陈默"});
    });

    test("命令只认掷骰、填输入框与发言；换段时通知，退订后不再叫", async () => {
        const {window: st, calls, reports, turn} = tavern();
        expect(await st["triggerSlash"]("/r 1d6")).toBe("4");
        await st["triggerSlash"]("/setinput 我点灯。");
        await st["triggerSlash"]("/send 我点灯。|/trigger");
        expect(calls).toEqual([["rollDice", "1d6"], ["fillDraft", "我点灯。"], ["submitAction", "我点灯。"]]);
        const refused = await st["triggerSlash"]("/run 偷看").catch((error: Error) => error.name);
        expect(refused).toBe("PermissionDenied");
        const seen: unknown[] = [];
        const hold = st["eventOn"](st["tavern_events"].MESSAGE_RECEIVED, (id: unknown) => seen.push(id));
        turn();
        hold.stop();
        turn();
        expect(seen).toEqual([2]);
        expect(reports).toEqual(["forbidden triggerSlash /run"]);
    });

    test("酒馆的设置、没有适配的函数一碰就拒绝并记下；直接生成走同一处受限的生成", async () => {
        const {window: st, calls, reports} = tavern();
        expect(() => st["extension_settings"].api_key).toThrow("不开放");
        expect(() => Object.keys(st["extension_settings"])).toThrow("不开放");
        expect(() => st["SillyTavern"].getContext).toThrow("不开放");
        expect(() => st["TavernHelper"].getCharData).toThrow("不开放");
        expect(reports).toEqual(["forbidden extension_settings.api_key", "forbidden extension_settings", "forbidden SillyTavern.getContext", "forbidden TavernHelper.getCharData"]);
        expect(await st["generateRaw"]({user_input: "写一句雾"})).toBe("雾来了。");
        expect(calls).toEqual([["generateScoped", "tavern.raw", {prompt: "写一句雾"}]]);
    });
});
