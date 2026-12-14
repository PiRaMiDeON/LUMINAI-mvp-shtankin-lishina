CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE order_status AS ENUM (
  'new', 'rejected', 'negotiating', 'waiting_client', 'awaiting_approval',
  'in_work', 'qa', 'delivered', 'cancelled'
);
CREATE TYPE agent_block AS ENUM ('B1', 'B2', 'B3', 'B4');
CREATE TYPE job_state AS ENUM ('queued', 'leased', 'done', 'failed', 'timed_out', 'cancelled');
CREATE TYPE message_role AS ENUM ('client', 'manager');

CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_secret_hash text NOT NULL,
  status order_status NOT NULL DEFAULT 'new',
  status_changed_at timestamptz NOT NULL DEFAULT now(),
  category text CHECK (category IS NULL OR category IN ('text', 'script', 'report', 'other')),
  title text,
  application_text text NOT NULL CHECK (length(application_text) BETWEEN 1 AND 8000),
  brief jsonb NOT NULL DEFAULT '{}'::jsonb,
  qa_rounds integer NOT NULL DEFAULT 0 CHECK (qa_rounds >= 0),
  escalation_id uuid,
  escalation_reason text,
  escalation_description text,
  escalation_stage agent_block,
  outbound_held boolean NOT NULL DEFAULT false,
  next_sequence bigint NOT NULL DEFAULT 1,
  last_operator_read_sequence bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX orders_status_created_idx ON orders (status, created_at DESC, id DESC);
CREATE INDEX orders_created_idx ON orders (created_at DESC, id DESC);

CREATE TABLE messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  sequence bigint NOT NULL,
  role message_role NOT NULL,
  text text NOT NULL CHECK (length(text) BETWEEN 1 AND 8000),
  published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, sequence)
);
CREATE INDEX messages_order_sequence_idx ON messages(order_id, sequence);

CREATE TABLE artifacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  version integer NOT NULL CHECK (version > 0),
  filename text NOT NULL,
  artifact_md text NOT NULL,
  notes text NOT NULL DEFAULT '',
  self_check jsonb NOT NULL DEFAULT '[]'::jsonb,
  published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, version)
);
CREATE INDEX artifacts_order_published_idx ON artifacts(order_id, published);

CREATE TABLE control_flags (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO control_flags(key, value) VALUES
  ('outbound_pause', 'true'::jsonb)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE daily_limits (
  day date PRIMARY KEY,
  created_count integer NOT NULL DEFAULT 0 CHECK (created_count >= 0),
  cap integer NOT NULL CHECK (cap >= 0)
);

CREATE TABLE order_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid REFERENCES orders(id) ON DELETE CASCADE,
  sequence bigint,
  kind text NOT NULL,
  actor text NOT NULL CHECK (actor IN ('client','operator','system','B1','B2','B3','B4')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  operation_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_events_order_sequence_idx ON order_events(order_id, sequence DESC, id DESC);
CREATE INDEX order_events_created_idx ON order_events(created_at DESC, id DESC);

CREATE TABLE agent_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  block agent_block NOT NULL,
  state job_state NOT NULL DEFAULT 'queued',
  payload jsonb NOT NULL,
  attempt_no integer NOT NULL DEFAULT 1 CHECK (attempt_no > 0),
  attempt_id uuid,
  lease_token_hash text,
  lease_expires_at timestamptz,
  artifact_version integer,
  result jsonb,
  result_payload_hash text,
  provider_request_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_jobs_claim_idx ON agent_jobs(state, created_at) WHERE state = 'queued';
CREATE UNIQUE INDEX agent_jobs_one_active_per_order_idx
  ON agent_jobs(order_id) WHERE state IN ('queued', 'leased');

CREATE TABLE idempotency_records (
  scope text NOT NULL,
  key uuid NOT NULL,
  request_hash text NOT NULL,
  response_status integer NOT NULL,
  response_body jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (scope, key)
);

CREATE TABLE read_cursors (
  order_id uuid PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  last_read_sequence bigint NOT NULL DEFAULT 0
);

CREATE VIEW operator_orders AS
SELECT o.*,
  EXISTS (
    SELECT 1 FROM messages m
    WHERE m.order_id = o.id AND m.role = 'client'
      AND m.sequence > o.last_operator_read_sequence
  ) AS has_unread
FROM orders o;
