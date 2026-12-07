CREATE TABLE author_profiles (
    user_id INTEGER PRIMARY KEY,
    username TEXT NOT NULL,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE oidc_states (
    state_hash TEXT PRIMARY KEY,
    browser_bind_hash TEXT NOT NULL,
    nonce TEXT NOT NULL,
    code_verifier TEXT NOT NULL,
    next_path TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
);
CREATE INDEX idx_oidc_states_browser ON oidc_states (browser_bind_hash, created_at);
CREATE INDEX idx_oidc_states_expires ON oidc_states (expires_at);

CREATE TABLE bff_sessions (
    session_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    grant_id TEXT NOT NULL,
    last_checked_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
);
CREATE INDEX idx_bff_sessions_user ON bff_sessions (user_id);
CREATE INDEX idx_bff_sessions_expires ON bff_sessions (expires_at);

CREATE TABLE works (
    id TEXT PRIMARY KEY,
    author_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    subtitle TEXT NOT NULL DEFAULT '',
    synopsis TEXT NOT NULL DEFAULT '',
    theme_color TEXT,
    ai_disclosure TEXT NOT NULL,
    serial_status TEXT NOT NULL,
    visibility TEXT NOT NULL,
    pre_remove_visibility TEXT,
    remove_reason TEXT,
    removed_at INTEGER,
    removed_by INTEGER,
    comments_enabled INTEGER NOT NULL DEFAULT 1,
    tags_json TEXT NOT NULL DEFAULT '[]',
    cover_blob_rel TEXT,
    cover_mime TEXT,
    cover_width INTEGER,
    cover_height INTEGER,
    unlisted_token_version INTEGER NOT NULL DEFAULT 1,
    toc_version INTEGER NOT NULL DEFAULT 1,
    word_count INTEGER NOT NULL DEFAULT 0,
    published_chapter_count INTEGER NOT NULL DEFAULT 0,
    last_chapter_published_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
);
CREATE INDEX idx_works_public ON works (visibility, deleted_at, last_chapter_published_at DESC, created_at DESC);
CREATE INDEX idx_works_author ON works (author_id, deleted_at, updated_at DESC);
CREATE INDEX idx_works_cover ON works (cover_blob_rel) WHERE cover_blob_rel IS NOT NULL;

CREATE TABLE volumes (
    id TEXT PRIMARY KEY,
    work_id TEXT NOT NULL REFERENCES works(id),
    title TEXT NOT NULL,
    sort_order INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
);
CREATE INDEX idx_volumes_work ON volumes (work_id, deleted_at, sort_order);

CREATE TABLE chapters (
    id TEXT PRIMARY KEY,
    work_id TEXT NOT NULL REFERENCES works(id),
    volume_id TEXT REFERENCES volumes(id),
    title TEXT NOT NULL,
    kind TEXT NOT NULL,
    sort_order INTEGER NOT NULL,
    status TEXT NOT NULL,
    published_revision_id TEXT,
    latest_revision_id TEXT,
    first_published_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
);
CREATE INDEX idx_chapters_work ON chapters (work_id, deleted_at, volume_id, sort_order);

CREATE TABLE chapter_drafts (
    chapter_id TEXT PRIMARY KEY REFERENCES chapters(id),
    title TEXT NOT NULL,
    kind TEXT NOT NULL,
    content_md TEXT NOT NULL,
    author_note TEXT NOT NULL DEFAULT '',
    draft_version INTEGER NOT NULL DEFAULT 1,
    updated_at INTEGER NOT NULL
);

CREATE TABLE chapter_revisions (
    id TEXT PRIMARY KEY,
    chapter_id TEXT NOT NULL REFERENCES chapters(id),
    version_no INTEGER NOT NULL,
    source_kind TEXT NOT NULL,
    rollback_from_revision_id TEXT,
    title TEXT NOT NULL,
    kind TEXT NOT NULL,
    content_md TEXT NOT NULL,
    author_note TEXT NOT NULL DEFAULT '',
    change_note TEXT NOT NULL DEFAULT '',
    sanitizer_version INTEGER NOT NULL,
    word_count INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE(chapter_id, version_no)
);
CREATE INDEX idx_revisions_chapter ON chapter_revisions (chapter_id, version_no DESC);

CREATE TABLE chapter_revision_blocks (
    revision_id TEXT NOT NULL REFERENCES chapter_revisions(id),
    block_index INTEGER NOT NULL,
    paragraph_key TEXT,
    commentable INTEGER NOT NULL,
    block_type TEXT NOT NULL,
    rendered_html TEXT NOT NULL,
    plain_text TEXT NOT NULL,
    text_hash TEXT NOT NULL,
    PRIMARY KEY(revision_id, block_index)
);
CREATE UNIQUE INDEX idx_rev_blocks_para_key
    ON chapter_revision_blocks (revision_id, paragraph_key)
    WHERE paragraph_key IS NOT NULL;

CREATE TABLE publish_idempotency (
    chapter_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    revision_id TEXT NOT NULL,
    response_json TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    PRIMARY KEY(chapter_id, idempotency_key)
);
CREATE INDEX idx_publish_idem_expires ON publish_idempotency (expires_at);

CREATE TABLE import_sessions (
    id TEXT PRIMARY KEY,
    work_id TEXT NOT NULL REFERENCES works(id),
    author_id INTEGER NOT NULL,
    status TEXT NOT NULL,
    mode TEXT NOT NULL,
    total_bytes INTEGER NOT NULL DEFAULT 0,
    encoding_detected TEXT NOT NULL DEFAULT 'utf-8',
    encoding_warning INTEGER NOT NULL DEFAULT 0,
    idempotency_key TEXT,
    result_json TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
);
CREATE INDEX idx_import_sessions_author ON import_sessions (author_id, status);
CREATE INDEX idx_import_sessions_expires ON import_sessions (expires_at);

CREATE TABLE import_items (
    id TEXT PRIMARY KEY,
    import_id TEXT NOT NULL REFERENCES import_sessions(id),
    seq INTEGER NOT NULL,
    title TEXT NOT NULL,
    source_name TEXT NOT NULL,
    source_range TEXT NOT NULL,
    is_preface INTEGER NOT NULL DEFAULT 0,
    word_count INTEGER NOT NULL,
    excerpt TEXT NOT NULL,
    warnings_json TEXT NOT NULL DEFAULT '[]',
    content_file TEXT NOT NULL,
    UNIQUE(import_id, seq)
);

CREATE TABLE comments (
    id TEXT PRIMARY KEY,
    work_id TEXT NOT NULL REFERENCES works(id),
    chapter_id TEXT REFERENCES chapters(id),
    target_type TEXT NOT NULL,
    parent_id TEXT REFERENCES comments(id),
    reply_to_comment_id TEXT REFERENCES comments(id),
    author_id INTEGER NOT NULL,
    body TEXT NOT NULL,
    origin_revision_id TEXT REFERENCES chapter_revisions(id),
    origin_paragraph_key TEXT,
    origin_text_hash TEXT,
    anchor_quote TEXT,
    anchor_state TEXT,
    current_paragraph_key TEXT,
    pinned_at INTEGER,
    author_deleted_at INTEGER,
    work_author_hidden_at INTEGER,
    admin_removed_at INTEGER,
    admin_removed_by INTEGER,
    admin_remove_reason TEXT,
    created_at INTEGER NOT NULL
);
CREATE INDEX idx_comments_work_threads ON comments (work_id, target_type, parent_id, created_at);
CREATE INDEX idx_comments_chapter_threads ON comments (chapter_id, target_type, parent_id, anchor_state, current_paragraph_key, created_at);
CREATE INDEX idx_comments_parent ON comments (parent_id, created_at);

CREATE TABLE admin_audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_user_id INTEGER NOT NULL,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    params_json TEXT NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE INDEX idx_admin_audit_created ON admin_audit_logs (created_at DESC, id DESC);

CREATE TRIGGER trg_admin_audit_logs_no_update
BEFORE UPDATE ON admin_audit_logs
BEGIN
    SELECT RAISE(ABORT, 'admin_audit_logs is immutable');
END;

CREATE TRIGGER trg_admin_audit_logs_no_delete
BEFORE DELETE ON admin_audit_logs
BEGIN
    SELECT RAISE(ABORT, 'admin_audit_logs is immutable');
END;

CREATE TABLE deleted_blobs (
    rel_path TEXT PRIMARY KEY,
    deleted_at INTEGER NOT NULL
);
