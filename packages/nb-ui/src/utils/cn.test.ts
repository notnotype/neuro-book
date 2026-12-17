import {describe, expect, it} from "vitest";
import {cn} from "./cn";

describe("cn", () => {
    it("merges conditional, array, and object class values while dropping falsy entries", () => {
        expect(cn("flex items-center", false && "hidden", null, undefined, ["gap-2", {"opacity-50": true, "opacity-100": false}])).toBe(
            "flex items-center gap-2 opacity-50",
        );
    });

    it("resolves conflicting Tailwind utilities so later caller classes win", () => {
        expect(cn("h-[var(--control-h-md)] px-3.5 rounded-[var(--radius-button-md)] bg-[var(--accent-main)]", "h-7 px-2 rounded-full bg-transparent")).toBe(
            "h-7 px-2 rounded-full bg-transparent",
        );
        expect(cn("w-full p-3 text-[var(--text-secondary)]", "w-[170px] p-0 text-[var(--text-main)]")).toBe(
            "w-[170px] p-0 text-[var(--text-main)]",
        );
    });
});
