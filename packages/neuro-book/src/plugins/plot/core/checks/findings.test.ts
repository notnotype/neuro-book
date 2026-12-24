import {describe, expect, test} from "bun:test";

import {CHECK_DIAGNOSTIC_IDS as CHECK, PLOT_DIAGNOSTICS} from "../../shared/declarations";
import {cleanAnswer, digest, runOk, scripted} from "../../testing/checks";
import {chapter, PlotWorld, present} from "../../testing/world";
import {recordFindings} from "./findings";

const SLIP = "卫兵盯着旅人的左手，说：你是勇者吧";
const INVENTED = "他腰间挂着祖父留下的铜哨";

/** 卫兵在场、不知道勇者的疤；模型答在场层“有”，另报两件正文里新冒出来的事（引文相同的合成一条）。 */
async function checked() {
    const w = new PlotWorld(["ch1", "ch2", "ch3"]);
    const hero = w.person("勇者");
    const guard = w.person("卫兵");
    const point = w.point("勇者左手有星形的疤", hero, {保密: "secret"});
    w.texts.set("ch2", `${SLIP}。${INVENTED}。\n`);
    w.change(chapter("ch2"), {cast: [present(guard)], told: [{source: "chapter", chapter: "ch2", quote: SLIP}]});
    const record = await runOk(w, "ch2", scripted((_, request) => {
        if (request.answer === "yesNo" && request.user.includes("把这件事当真")) return {answer: "yes", quotes: [SLIP, INVENTED]};
        if (request.answer !== "fixed") return undefined;
        return {...(cleanAnswer(request) as object), newFacts: [{kind: "knowing", text: "铜哨是祖父留下的", quotes: [INVENTED]}, {kind: "knowing", text: "他腰间有铜哨", quotes: [INVENTED]}]};
    }).models);
    return {w, record, point, guard};
}

describe("checks 输出 7：一条有效记录报出的发现", () => {
    test("引文逐条给、对象带名字、要处理的在提示前面；同一处的几件新事合成一条", async () => {
        const {w, record, point, guard} = await checked();
        const findings = recordFindings(w.view(), record, digest);
        const slip = findings.find((item) => item.diagnostic === CHECK.possibleSlip)!;
        expect(slip).toMatchObject({label: "可能穿帮", level: "pending", line: "main", quotes: [SLIP, INVENTED], objects: [{kind: "entry", id: point, name: "勇者左手有星形的疤"}, {kind: "entry", id: guard, name: "卫兵"}]});
        const facts = findings.filter((item) => item.diagnostic === CHECK.unrecordedKnowing);
        expect(facts).toHaveLength(1);
        expect(facts[0]!.quotes).toEqual([INVENTED]);
        expect(facts[0]!.params.text).toBe("铜哨是祖父留下的、他腰间有铜哨");
        const levels = findings.map((item) => item.level);
        expect(levels.lastIndexOf("pending")).toBeLessThan(levels.includes("hint") ? levels.indexOf("hint") : levels.length);
    });

    test("作者用已定决策处理过的带那条决策；只是待定的、处理的是旧版本诊断的不算", async () => {
        const {w, record, point} = await checked();
        const {version} = PLOT_DIAGNOSTICS.find((item) => item.id === CHECK.possibleSlip)!;
        const key = {objects: [{kind: "entry", id: point}], line: "main", range: {from: "ch2", to: "ch2"}, detail: "main#1"};
        const about = (of: number) => [{kind: "diagnostic" as const, id: CHECK.possibleSlip, key, version: of}];
        const handled = () => recordFindings(w.view(), record, digest).find((item) => item.diagnostic === CHECK.possibleSlip)!.handledBy;
        w.decision("待定", {about: about(version)});
        w.decision("旧版本", {about: about(version + 1), conclusion: "就这样写"});
        expect(handled()).toBeUndefined();
        const decided = w.decision("卫兵是猜的", {about: about(version), conclusion: "就这样写"});
        expect(handled()).toBe(decided);
    });
});
