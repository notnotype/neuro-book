import {expect, it} from "bun:test";

it("./constants 不经运行时导入 typebox", async () => {
    const result = await Bun.build({entrypoints: [new URL("./constants.ts", import.meta.url).pathname], external: ["typebox"]});
    expect(result.success).toBe(true);
    expect(await result.outputs[0]!.text()).not.toContain("typebox");
});
