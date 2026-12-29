/// <reference path="../types/sql.d.ts" />
// 上面的引用让导入本包源码的包（nb-site-server 的类型检查）也认得 `*.sql`：它们的 tsconfig 不含本包的 types/。

/**
 * 反馈模块的迁移清单。每条是 `migrations/NNNN_<名字>.sql`，按编号从小到大逐个以文字导入；写法与执行规则见
 * `nb-site-server/AGENTS.md` 的“迁移”。漏列的文件由 `migrations.test.ts` 抓到。
 */

import init from "../migrations/0001_init.sql" with {type: "text"};
import issuesMessages from "../migrations/0002_issues_messages.sql" with {type: "text"};
import issueFormatV2 from "../migrations/0003_issue_format_v2.sql" with {type: "text"};

export interface FeedbackMigration {
    /** 去掉 `.sql` 的文件名；写进库里的迁移账本，发布后不能改。 */
    readonly id: string;
    readonly sql: string;
}

export const feedbackMigrations: readonly FeedbackMigration[] = [
    {id: "0001_init", sql: init},
    {id: "0002_issues_messages", sql: issuesMessages},
    {id: "0003_issue_format_v2", sql: issueFormatV2},
];
