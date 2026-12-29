-- Agent 报告 format: 2 结构化字段（docs/specs/feedback/protocol.md、docs/specs/site/feedback.md）。
-- 严格遵守相邻版本可互换（site.operations 输出 7）：仅追加带默认值/可空的新列与新索引，不删改任何旧列或约束，
-- 上一版本程序在迁移后的库上仍能正常启动、通过就绪检查并读写旧字段。

ALTER TABLE feedback_issue ADD COLUMN format INTEGER NOT NULL DEFAULT 1 CHECK (format >= 1);
ALTER TABLE feedback_issue ADD COLUMN category TEXT;
ALTER TABLE feedback_issue ADD COLUMN error_code TEXT;
ALTER TABLE feedback_issue ADD COLUMN details_json TEXT;

CREATE INDEX feedback_issue_category ON feedback_issue (category);
