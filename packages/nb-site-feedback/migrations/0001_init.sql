-- 反馈模块的库（docs/specs/site/feedback.md 的副作用与数据；w00053 t04 计划 3.3）。
-- 库里不存来源地址、请求头与答卷到达的时刻与先后：逐份答卷只记服务端日，表是 WITHOUT ROWID，没有按插入递增的隐含行号。

-- 问卷。`seq` 只给管理列表当翻页基准（创建的先后），对外不出现；对外的标识是随机的 `id`。
-- `content` 是问卷格式里除 `id` 之外的字段（草稿时可以还不合完整格式），JSON。时刻都是毫秒。
CREATE TABLE feedback_survey (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    state TEXT NOT NULL CHECK (state IN ('draft', 'published', 'closed')),
    content TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision >= 1),
    max_responses INTEGER NOT NULL CHECK (max_responses >= 1),
    response_count INTEGER NOT NULL DEFAULT 0 CHECK (response_count >= 0),
    created_at INTEGER NOT NULL,
    published_at INTEGER,
    closed_at INTEGER,
    closes_at INTEGER,
    responses_deleted_at INTEGER
);

-- 发出过的问卷 id，删除问卷之后也留着：id 永不再分配给别的问卷（site.feedback 输入一节）。
CREATE TABLE feedback_survey_id_used (
    id TEXT PRIMARY KEY
) WITHOUT ROWID;

-- 逐份答卷。`day` 是服务端日（UTC 1970-01-01 起的天数）。
CREATE TABLE feedback_response (
    survey_id TEXT NOT NULL REFERENCES feedback_survey (id) ON DELETE CASCADE,
    response_id TEXT NOT NULL,
    day INTEGER NOT NULL,
    answers TEXT NOT NULL,
    environment TEXT,
    PRIMARY KEY (survey_id, response_id)
) WITHOUT ROWID;

-- 逐份答卷的翻页：服务端日倒序、同一天按编号（site.feedback 输出 8）。
CREATE INDEX feedback_response_page ON feedback_response (survey_id, day DESC, response_id);

-- 汇总。`choice` 是选项 id，或评分的 '1' 到 '5'；另有 '*' 一行记这道题作答的份数。
CREATE TABLE feedback_tally (
    survey_id TEXT NOT NULL REFERENCES feedback_survey (id) ON DELETE CASCADE,
    question_id TEXT NOT NULL,
    choice TEXT NOT NULL,
    count INTEGER NOT NULL CHECK (count >= 0),
    PRIMARY KEY (survey_id, question_id, choice)
) WITHOUT ROWID;
