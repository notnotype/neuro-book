-- “应用开着”的心跳（匿名档清单版本 2 的 `activity` 为 `open`）。形状与 `telemetry_heartbeat` 相同，只累加、不留单条。
-- `telemetry_heartbeat` 从此只记“有用户操作”的心跳（`activity` 为 `active`，清单版本 1 的心跳也记在那里）：
-- 不改它的主键，上一个版本的程序换回来时照常写入（nb-site-server/AGENTS.md 的“迁移”：每个版本的迁移要让上一个版本照常运行）。
CREATE TABLE telemetry_heartbeat_open (
    segment INTEGER NOT NULL,
    manifest_anonymous INTEGER NOT NULL,
    app_version TEXT NOT NULL,
    form TEXT NOT NULL,
    beats INTEGER NOT NULL,
    PRIMARY KEY (segment, manifest_anonymous, app_version, form)
) STRICT, WITHOUT ROWID;
