/** 正文标记的配色（docs/specs/workbench/prose-marks.md 的“画法与配色”）：预设、改色、存成一套，与合成出来的样式变量。 */

import {describe, expect, it} from "bun:test";

import {luminance, parseColor, toOklch} from "nbook/ui/theme/color";

import {activeScheme, BUILTIN_SCHEMES, colorsOf, DEFAULT_LOOK, deleteScheme, isReadable, isTweaked, MARK_KINDS, MARK_METHODS, MARK_SIDES, MARK_SLOTS, markStyleText, markVars, saveScheme, schemeNameProblem, switchScheme, withColor, withoutTweaks} from "./mark-look";
import type {MarkLook} from "./mark-look";

const look = (change: Partial<MarkLook> = {}): MarkLook => ({...DEFAULT_LOOK, ...change});

describe("合成", () => {
    it("缺省：朱批，对话铺底、名词换字色，名词只有一种颜色；对话的字不换色、名词不铺底", () => {
        const vars = markVars(look(), "light");
        expect(vars).toMatchObject({"--nb-mark-speech-fill": "#bd9276", "--nb-mark-speech-amount": "19%", "--nb-mark-name-text": "#a63829"});
        expect(MARK_KINDS.every((kind) => vars[`--nb-mark-${kind}-text`] === "#a63829")).toBe(true);
        expect(vars["--nb-mark-name-amount"]).toBe("0%");
        expect(vars["--nb-mark-speech-text"]).toBeUndefined();
    });

    it("另一种画法反过来：名词铺底、对话换字色", () => {
        const vars = markVars(look({method: "nameWash"}), "dark");
        expect(vars["--nb-mark-speech-amount"]).toBe("0%");
        expect(vars["--nb-mark-name-amount"]).not.toBe("0%");
        expect(vars["--nb-mark-speech-text"]).toBeDefined();
        expect(vars["--nb-mark-name-text"] ?? vars["--nb-mark-quote-text"]).toBeUndefined();
    });

    it("按类分色：四类各一种颜色，说不清是哪一类的还是共用的那种", () => {
        const vars = markVars(look({byKind: true}), "light");
        expect(MARK_KINDS.map((kind) => vars[`--nb-mark-${kind}-text`]).join()).toBe("#a63829,#8c5a12,#7a468c,#406b4c");
        expect(vars["--nb-mark-name-text"]).toBe("#a63829");
    });

    it("浓淡只动自己那一样，底色再浓也有上限", () => {
        const [normal, strong] = [markVars(look(), "light"), markVars(look({speech: 140}), "light")];
        expect(strong["--nb-mark-speech-amount"]).toBe("26.6%");
        expect(strong["--nb-mark-name-text"]).toBe(normal["--nb-mark-name-text"]);
        expect(markVars(look({name: 60}), "light")["--nb-mark-name-text"]).toContain("var(--text-main)");
        expect(markVars(look({method: "nameWash", name: 140}), "light")["--nb-mark-name-amount"]).toBe("37.8%");
    });

    it("亮暗各写一段，暗色那段后写", () => {
        const css = markStyleText(look());
        expect(css.indexOf("#bd9276")).toBeLessThan(css.indexOf("[data-nb-appearance=\"dark\"]"));
        expect(css.indexOf("#d4a38c")).toBeGreaterThan(css.indexOf("[data-nb-appearance=\"dark\"]"));
    });

    it("内置的两套在两种画法、亮暗与全部浓淡里都读得清，也没有蓝和青蓝", () => {
        for (const {id: scheme} of BUILTIN_SCHEMES) for (const method of MARK_METHODS) for (const side of MARK_SIDES) for (const slot of MARK_SLOTS) for (const strength of [60, 100, 140]) {
            const at = look({scheme, method, speech: strength, name: strength, byKind: true});
            expect([scheme, method, side, slot, strength, isReadable(at, side, slot)]).toEqual([scheme, method, side, slot, strength, true]);
            const {c, h} = toOklch(parseColor(colorsOf(at, side)[slot])!);
            expect(c > 0.02 && h > 180 && h < 285).toBe(false);
        }
    });
});

describe("改颜色", () => {
    it("改过的只记那一种、只记那一种明暗；换走再换回来还在；改回原色就不算改过", () => {
        const changed = look(withColor(look(), "light", "nameInk", "#335511"));
        expect(changed.tweaks).toEqual({cinnabar: {light: {nameInk: "#335511"}}});
        expect(colorsOf(changed, "dark")).toEqual(colorsOf(look(), "dark"));
        expect(isTweaked({...changed, scheme: "amber"})).toBe(false);
        expect(colorsOf({...changed, scheme: "cinnabar"}, "light").nameInk).toBe("#335511");
        expect(withColor(changed, "light", "nameInk", "#A63829").tweaks).toEqual({});
        expect(withColor(changed, "light", "nameInk", null).tweaks).toEqual({});
        expect(withoutTweaks(changed).tweaks).toEqual({});
    });

    it("颜色改得太浅、底改得太深，认得出读不清", () => {
        expect(isReadable(look(withColor(look(), "light", "nameInk", "#e9b7ae")), "light", "nameInk")).toBe(false);
        expect(luminance(parseColor("#e9b7ae")!)).toBeGreaterThan(0.5);
        expect(isReadable(look({...withColor(look(), "dark", "speechWash", "#ffffff"), speech: 140}), "dark", "speechWash")).toBe(true);
    });
});

describe("自己存的配色", () => {
    it("把看到的颜色存成一套并换用它，原来那套复原；换画法、换明暗都带着", () => {
        const changed = look(withColor(look(), "dark", "speechWash", "#445566"));
        const saved = look({...changed, ...saveScheme(changed, " 旧信纸 ")});
        expect([activeScheme(saved).name, saved.tweaks]).toEqual(["旧信纸", {}]);
        expect(colorsOf(saved, "dark").speechWash).toBe("#445566");
        expect(colorsOf(saved, "light")).toEqual(colorsOf(look(), "light"));
    });

    it("浓淡跟着配色走：存下时记住，换走再换回来还是那么浓；在哪一套上调过也各记各的", () => {
        const plain = look({speech: 120, name: 80});
        const saved = look({...plain, ...saveScheme(plain, "旧信纸")});
        const strength = ({speech, name}: MarkLook): number[] => [speech, name];
        expect([strength(saved), isTweaked(saved)]).toEqual([[120, 80], false]);
        // 原来那套上的改动连浓淡一起撤掉。
        const cinnabar = look({...saved, ...switchScheme(saved, "cinnabar")});
        expect([cinnabar.scheme, strength(cinnabar), cinnabar.tweaks]).toEqual(["cinnabar", [100, 100], {}]);
        const back = look({...cinnabar, ...switchScheme({...cinnabar, speech: 65}, saved.scheme)});
        expect([strength(back), isTweaked(back), isTweaked(back, BUILTIN_SCHEMES[0]!)]).toEqual([[120, 80], false, true]);
        expect(strength(look({...back, ...switchScheme(back, "cinnabar")}))).toEqual([65, 100]);
        // 别的配色的小样按它自己的浓淡画；没换用以前就看得出。
        expect(markVars(cinnabar, "light", saved.own[0])["--nb-mark-speech-amount"]).toBe("22.8%");

        const dragged = look({...back, speech: 90});
        expect(isTweaked(dragged)).toBe(true);
        expect(strength(look({...dragged, ...withoutTweaks(dragged)}))).toEqual([120, 80]);
        expect(strength(look({...dragged, ...deleteScheme(dragged, dragged.scheme)}))).toEqual([65, 100]);
        // 以前存下的没有浓淡：按 100 算。
        expect(strength(look(switchScheme(look({own: [{...saved.own[0]!, strength: undefined}], speech: 130}), saved.scheme)))).toEqual([100, 100]);
    });

    it("删掉正在用的换回缺省；删掉以后编号不和留着的撞", () => {
        const one = look({...look(), ...saveScheme(look(), "一")});
        const two = look({...one, ...saveScheme(one, "二")});
        const left = look({...two, ...deleteScheme(two, two.own[0]!.id)});
        expect([left.scheme, left.own.map(({name}) => name)]).toEqual([two.scheme, ["二"]]);
        const three = look({...left, ...saveScheme(left, "三")});
        expect(new Set(three.own.map(({id}) => id)).size).toBe(2);
        expect(deleteScheme(three, three.scheme).scheme).toBe(DEFAULT_LOOK.scheme);
    });

    it("指着的那套不在了：按缺省的画", () => {
        expect(activeScheme(look({scheme: "没有这套"})).id).toBe("cinnabar");
    });

    it("名字：空的、太长、重名都说得出来", () => {
        expect([schemeNameProblem("  ", []), schemeNameProblem("一二三四五六七八九十一二三", []), schemeNameProblem("朱批 ", ["朱批"]), schemeNameProblem("旧信纸", ["朱批"])]).toEqual(["empty", "long", "taken", null]);
    });
});
