/**
 * 在产品服务启动之前，把“助手改过这份文件”写进作品的账本：用产品的账本代码记一条带会话来源的改动并写盘，不必跑一轮真实的 Agent。
 * 用法（Playwright 在 Node 里，账本要由 Bun 开）：`bun e2e/support/seed-agent-edit.ts <作品> <文件> <原来的字> <改成的字> <标题>`。
 */

import {createHash} from "node:crypto";
import {readFile, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {openLedger} from "nbook/plugins/history/backend/ledger";

const [book, path, from, to, title] = process.argv.slice(2);
if (book === undefined || path === undefined || from === undefined || to === undefined || title === undefined) throw new Error("参数不全");
const version = (bytes: Buffer) => ({hash: createHash("sha256").update(bytes).digest("hex"), bytes});

const opened = await openLedger(book);
if (!opened.ok) throw new Error(opened.detail);
const before = await readFile(join(book, path));
const after = Buffer.from(before.toString("utf8").replace(from, to), "utf8");
if (after.equals(before)) throw new Error(`${path} 里没有“${from}”`);
await writeFile(join(book, path), after);
await opened.history.record({actor: {kind: "agent", sessionId: "seed", entryId: "seed-1"}, path, before: version(before), after: version(after), group: {id: "seed-group", title}});
await opened.close();
