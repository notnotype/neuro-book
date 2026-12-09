/**
 * 一个第三方插件：服务端入口向宿主的在跑的工作登记一项，让真实进程里的 `GET /api/runtime/work` 与 `nbook restart` 看到一项真实
 * 登记的工作。宿主能力按服务键的 id 认，清单里 `requires` 声明它，插件代码不必引宿主的模块。入口在后台激活，所以服务端
 * 就绪后要等它登记（测试等 `/api/runtime/work` 出现这一项）。只由测试使用。
 */

import {mkdir, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {PRODUCT_VERSION} from "../../shared/product";

/** 在 `directory` 写出插件 `example.<name>`（可直接 `nbook plugin install`）；登记的工作文字是 `text`。 */
export async function writeWorkPlugin(directory: string, name: string, text: string): Promise<string> {
    await mkdir(directory, {recursive: true});
    const manifest = {publisher: "example", name, version: PRODUCT_VERSION, engines: {neurobook: `^${PRODUCT_VERSION}`}, entries: {server: {location: "server", main: "server.js", activationEvents: ["onStartup"], requires: ["nbook/running-work"]}}};
    await writeFile(join(directory, "package.json"), JSON.stringify(manifest));
    await writeFile(join(directory, "server.js"), `export function activate(context) {
    const work = context.services.require({name: "nbook/running-work"});
    work.register(() => [{text: ${JSON.stringify(text)}}]);
    return {};
}
`);
    return directory;
}
