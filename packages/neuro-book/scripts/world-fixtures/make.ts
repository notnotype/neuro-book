/**
 * 生成旧格式世界的转换样本（docs/specs/canon/conversion.md 验收 1 到 4）：在旧代码里真的跑旧的世界宿主写出日志，连同旧引擎读出的
 * 各章末尾的值，放进 `src/server/project-migrations/convert-world/testing/fixtures/<名字>/`。日志不手写：手写的只会是我们以为旧版会写的样子。
 * 怎么跑见同目录的 README.md。
 *
 * 每次生成的时间戳与随机 id 不同，重新生成后样本整份替换。
 */

import {cp, mkdir, readdir, rename, rm, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {parseArgs} from "node:util";

import {packageRoot, REF, withOldCode} from "./old-code";

const fixtures = join(packageRoot, "src", "server", "project-migrations", "convert-world", "testing", "fixtures");
const DRIVER = `driver.${REF}.txt`;

const {values} = parseArgs({options: {scale: {type: "string"}, only: {type: "string"}}});
await withOldCode("world-fixtures", async ({temporary, drive}) => {
    if (values.scale !== undefined) {
        await drive(DRIVER, [resolve(values.scale), "scale"]);
        return;
    }
    const out = join(temporary, "out");
    await mkdir(out);
    await drive(DRIVER, [out, ...(values.only === undefined ? [] : [values.only])]);
    for (const name of await readdir(out)) {
        const target = join(fixtures, name);
        await rm(target, {recursive: true, force: true});
        await mkdir(target, {recursive: true});
        // 目录名不用 `.nbook`：它在仓库里是被忽略的运行时目录。
        await cp(join(out, name, "project", "manuscripts.binder"), join(target, "manuscripts.binder"), {recursive: true});
        await cp(join(out, name, "project", ".nbook", "world", "log"), join(target, "log"), {recursive: true});
        await cp(join(out, name, "project", ".nbook", "project.json"), join(target, "project.json"));
        await rename(join(out, name, "readings.json"), join(target, "readings.json"));
    }
    await writeFile(join(fixtures, "README.md"), `# 旧格式世界的样本\n\n由 \`scripts/world-fixtures/make.ts\` 用 ${REF} 的代码真实生成，不要手改；怎么生成、各部作品写了什么见那个目录里的 \`${DRIVER}\`。\`readings.json\` 是旧引擎读出的各章末尾的值。\n`);
});
