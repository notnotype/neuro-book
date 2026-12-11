import {describe, expect, it} from "bun:test";

import {claimPublisher, listNameAlerts} from "./publishers";
import {openMarketDb} from "./testing/db";

const code = (run: () => unknown): unknown => {
    try {
        run();
        return "ok";
    } catch (error) {
        return (error as {code?: unknown}).code;
    }
};

describe("占发布者名（site.market 输出 1）", () => {
    it("写法不对、保留名、已占、超过 3 个各自拒绝", () => {
        const db = openMarketDb();
        expect(code(() => claimPublisher(db, 1, "Not Valid", 0))).toBe("bad_request");
        expect(code(() => claimPublisher(db, 1, "a.b", 0))).toBe("bad_request");
        expect(code(() => claimPublisher(db, 1, "nbook", 0))).toBe("publisher_taken");
        expect(code(() => claimPublisher(db, 1, "official", 0))).toBe("publisher_taken");
        expect(code(() => claimPublisher(db, 1, "alpha-one", 0))).toBe("ok");
        expect(code(() => claimPublisher(db, 2, "alpha-one", 0))).toBe("publisher_taken");
        expect(code(() => claimPublisher(db, 1, "second", 0))).toBe("ok");
        expect(code(() => claimPublisher(db, 1, "third", 0))).toBe("ok");
        expect(code(() => claimPublisher(db, 1, "fourth", 0))).toBe("publisher_limit");
        db.close();
    });

    it("相近的名字照样占成，各记一条提醒：差一个字符，或只差连字符", () => {
        const db = openMarketDb();
        claimPublisher(db, 1, "star-light", 0);
        claimPublisher(db, 2, "starlight", 1);
        claimPublisher(db, 3, "starlights", 2);
        claimPublisher(db, 4, "unrelated", 3);
        expect(listNameAlerts(db).items.map((alert) => [alert.publisher, alert.similarTo, alert.rule])).toEqual([
            ["starlights", "starlight", "edit"],
            ["starlight", "star-light", "edit"],
        ]);
        claimPublisher(db, 5, "s-tar-ligh-t", 4);
        expect(listNameAlerts(db).items.filter((alert) => alert.publisher === "s-tar-ligh-t").map((alert) => [alert.similarTo, alert.rule]).sort()).toEqual([
            ["star-light", "hyphen"],
            ["starlight", "hyphen"],
        ]);
        db.close();
    });
});
