/**
 * 服务入口的 Bun 版本门禁：紧跟 startup-env.ts 之后导入，确保运行时满足最低版本要求。
 */

import {BUN_ENGINE} from "cosmos/shared/product";

if (!Bun.semver.satisfies(Bun.version, BUN_ENGINE)) {
    process.stderr.write(`Cosmos needs Bun ${BUN_ENGINE}, but this is ${Bun.version}; run \`bun upgrade\` and start again.\n`);
    process.exit(2);
}
