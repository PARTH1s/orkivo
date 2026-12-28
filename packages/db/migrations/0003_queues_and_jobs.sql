CREATE TABLE queues (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name              text NOT NULL UNIQUE CHECK (name ~ '^[a-z0-9][a-z0-9_-]{0,62}$'),
  -- Used from phase 9: max running jobs across all workers (NULL = no limit).
  concurrency_limit integer CHECK (concurrency_limit > 0),
  is_paused         boolean NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER set_updated_at BEFORE UPDATE ON queues
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

INSERT INTO queues (name) VALUES ('default');

CREATE TABLE jobs (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_id            uuid NOT NULL REFERENCES queues (id),
  type                text NOT NULL,
  payload             jsonb NOT NULL DEFAULT '{}',
  status              text NOT NULL DEFAULT 'queued'
                        CHECK (status IN ('queued', 'running', 'succeeded', 'dead', 'cancelled')),
  priority            integer NOT NULL DEFAULT 0 CHECK (priority BETWEEN -100 AND 100),
  -- A delayed job is just a queued job whose run_at is in the future.
  run_at              timestamptz NOT NULL DEFAULT now(),
  attempt             integer NOT NULL DEFAULT 0 CHECK (attempt >= 0),
  max_attempts        integer NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 25),
  timeout_ms          integer NOT NULL DEFAULT 60000 CHECK (timeout_ms BETWEEN 1000 AND 3600000),
  -- Set on every claim; a worker may only finish the job while it holds this token.
  lease_token         uuid,
  lease_expires_at    timestamptz,
  worker_id           text,
  cancel_requested_at timestamptz,
  result              jsonb,
  last_error          text,
  created_by          uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  finished_at         timestamptz,
  -- A running job always has a lease; any other job never does.
  CONSTRAINT jobs_lease_matches_status CHECK (
    (status = 'running') = (lease_token IS NOT NULL AND lease_expires_at IS NOT NULL)
  ),
  CONSTRAINT jobs_finished_at_matches_status CHECK (
    (status IN ('succeeded', 'dead', 'cancelled')) = (finished_at IS NOT NULL)
  )
);

CREATE TRIGGER set_updated_at BEFORE UPDATE ON jobs
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Workers claim with: WHERE status = 'queued' AND run_at <= now() AND queue_id = ANY(...)
-- ORDER BY priority DESC, run_at, id. Only queued rows are in this index, so it stays small.
CREATE INDEX jobs_claim_idx ON jobs (queue_id, priority DESC, run_at, id)
  WHERE status = 'queued';

-- Job list: newest first, optionally by status.
CREATE INDEX jobs_list_idx ON jobs (created_at DESC, id DESC);
CREATE INDEX jobs_status_list_idx ON jobs (status, created_at DESC, id DESC);

-- One row per (user, Idempotency-Key). The primary key is what makes parallel
-- requests with the same key create a single job.
CREATE TABLE idempotency_keys (
  user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  key          text NOT NULL CHECK (length(key) BETWEEN 1 AND 255),
  request_hash text NOT NULL,
  -- Filled in the same transaction that inserts the row, so others never see NULL.
  job_id       uuid REFERENCES jobs (id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  PRIMARY KEY (user_id, key)
);

CREATE INDEX idempotency_keys_expires_at_idx ON idempotency_keys (expires_at);
