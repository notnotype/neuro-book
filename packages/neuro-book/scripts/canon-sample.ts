/**
 * 生成星瑕样本作品的命令行（e2e 与手工用）；生成逻辑与文件头的说明在 `src/server/dev/xingxia.ts`。
 *
 *   bun scripts/canon-sample.ts [--plot] [--tags] [--modules] <目标目录>
 *
 * 目标目录必须不存在或为空。标准输出是机器可读的结果（JSON）：作品 id、条目数、修订数。`--plot` 另带剧情数据，剧情侧的作者
 * 界面用它；不带时是设定侧用的那份（`canon-author.e2e.ts`）。`--tags` 另带登记标签的样例（星瑕主文字末尾的进度条与次数点）。`--modules`
 * 另带星瑕的技能、物品栏与关系。
 */

import {writeCanonSample} from "../src/server/dev/xingxia";

if (import.meta.main) {
    const args = process.argv.slice(2);
    const plot = args.includes("--plot");
    const tags = args.includes("--tags");
    const modules = args.includes("--modules");
    const rest = args.filter((arg) => arg !== "--plot" && arg !== "--tags" && arg !== "--modules");
    if (rest.length !== 1 || rest[0]!.startsWith("--")) {
        console.error("用法：bun scripts/canon-sample.ts [--plot] [--tags] [--modules] <目标目录>");
        process.exit(2);
    }
    console.log(JSON.stringify(await writeCanonSample(rest[0]!, {plot, tags, modules})));
}
