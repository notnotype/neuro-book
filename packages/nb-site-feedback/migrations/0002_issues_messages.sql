-- Agent 报告的问题与用户的反馈（docs/specs/site/feedback.md 输出 19 到 22；w00053 t11 plan/site.md S2）。
-- 同答卷：只记服务端日，不记到达的时刻与来源地址；表是 WITHOUT ROWID，没有按插入递增的隐含行号。

-- 报告。`app_version` 记入时从环境里取出，管理接口按它精确筛；`bytes` 是估算的占用，进 `feedback_usage`。
CREATE TABLE feedback_issue (
    report_id TEXT PRIMARY KEY,
    day INTEGER NOT NULL,
    tool TEXT NOT NULL,
    issue TEXT NOT NULL,
    profile TEXT NOT NULL,
    app_version TEXT NOT NULL,
    environment_json TEXT NOT NULL,
    bytes INTEGER NOT NULL CHECK (bytes >= 0)
) WITHOUT ROWID;

-- 管理列表的翻页（服务端日倒序、同一天按编号）与两个精确筛选。
CREATE INDEX feedback_issue_page ON feedback_issue (day DESC, report_id);
CREATE INDEX feedback_issue_tool ON feedback_issue (tool);
CREATE INDEX feedback_issue_version ON feedback_issue (app_version);

-- 反馈。`contact`、`environment_json` 没有时为 NULL；`read` 是 0 或 1，所有管理员看到同一个。
CREATE TABLE feedback_message (
    message_id TEXT PRIMARY KEY,
    day INTEGER NOT NULL,
    category TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    contact TEXT,
    environment_json TEXT,
    read INTEGER NOT NULL DEFAULT 0 CHECK (read IN (0, 1)),
    bytes INTEGER NOT NULL CHECK (bytes >= 0)
) WITHOUT ROWID;

CREATE INDEX feedback_message_page ON feedback_message (day DESC, message_id);
CREATE INDEX feedback_message_category ON feedback_message (category);
CREATE INDEX feedback_message_read ON feedback_message (read);

-- 两张表的份数与字节数。随记入与删除在同一个事务里加减，收件时不用 `COUNT(*)`。
-- 必须播种：没有初值，加减用的 UPDATE 命中不了行，计数就永远是 0。
CREATE TABLE feedback_usage (
    kind TEXT PRIMARY KEY CHECK (kind IN ('issue', 'message')),
    rows INTEGER NOT NULL CHECK (rows >= 0),
    bytes INTEGER NOT NULL CHECK (bytes >= 0)
) WITHOUT ROWID;

INSERT INTO feedback_usage (kind, rows, bytes) VALUES ('issue', 0, 0), ('message', 0, 0);
