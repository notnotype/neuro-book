/** 文件失败码的文字：两份目录恰好是这些码，路由码归宿主，不认识的码给中性文案。 */

import {describe, expect, it} from "bun:test";

import {filesCatalogs} from "nbook/plugins/files/web/text";
import {FILES_FAILURES} from "nbook/plugins/files/shared/failures";
import {testTextPort} from "nbook/shared/testing/text-port";

import {remoteFailureText, unknownResultText} from "./failure-text";
import {filesFailureText} from "./files-failure-text";

describe("文件失败码的文字", () => {
    it("每个业务码两种语言都有，目录里没有多余的键", () => {
        for (const locale of ["zh-CN", "en-US"] as const) {
            const port = testTextPort(locale, {"nbook.files": filesCatalogs});
            for (const code of FILES_FAILURES) expect(port.t(filesFailureText(code))).not.toContain(code);
            expect(Object.keys((filesCatalogs.catalogs[locale] as {failures: object}).failures).sort()).toEqual([...FILES_FAILURES].sort());
        }
    });

    it("路由码取宿主的文字；不认识的码、对象原型上的名字是中性文案", () => {
        expect(filesFailureText("unknown-outcome")).toEqual(remoteFailureText("unknown-outcome"));
        expect(filesFailureText("something-new")).toEqual(unknownResultText("something-new"));
        expect(filesFailureText("toString")).toEqual(unknownResultText("toString"));
    });
});
