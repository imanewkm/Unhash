-- 0001_init.sql: the explorer's tables
--
-- Rules:
--   * hashes and addresses are lower-case TEXT, checked by regex;
--   * every wei amount is NUMERIC(78,0), an exact uint256;
--   * nothing derived is stored (fee = gas_used * effective_gas_price);
--   * only the current chain is kept: a reorganisation deletes the replaced
--     blocks.

CREATE TABLE chain_state (
  id                    SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  chain_id              NUMERIC(78,0) NOT NULL CHECK (chain_id >= 0),
  network_name          TEXT NOT NULL,
  genesis_hash          TEXT NOT NULL,
  coverage_from         BIGINT NOT NULL CHECK (coverage_from >= 0),
  anchor_hash           TEXT,                 -- block before coverage_from
  last_indexed_number   BIGINT,
  last_indexed_hash     TEXT,
  last_finalized_number BIGINT,
  observed_head         BIGINT,
  last_sync_at          TIMESTAMPTZ,
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chain_state_genesis_format CHECK (genesis_hash ~ '^0x[0-9a-f]{64}$'),
  CONSTRAINT chain_state_anchor_format
    CHECK (anchor_hash IS NULL OR anchor_hash ~ '^0x[0-9a-f]{64}$'),
  CONSTRAINT chain_state_tip_format
    CHECK (last_indexed_hash IS NULL OR last_indexed_hash ~ '^0x[0-9a-f]{64}$'),
  CONSTRAINT chain_state_tip_complete
    CHECK ((last_indexed_number IS NULL) = (last_indexed_hash IS NULL)),
  CONSTRAINT chain_state_tip_within_coverage
    CHECK (last_indexed_number IS NULL OR last_indexed_number >= coverage_from),
  CONSTRAINT chain_state_finalized_not_ahead
    CHECK (last_finalized_number IS NULL
           OR last_indexed_number IS NULL
           OR last_finalized_number <= last_indexed_number)
);

CREATE TABLE blocks (
  number            BIGINT PRIMARY KEY CHECK (number >= 0),
  hash              TEXT NOT NULL UNIQUE,
  parent_hash       TEXT NOT NULL,
  timestamp         TIMESTAMPTZ NOT NULL,
  miner             TEXT,
  gas_limit         NUMERIC(78,0) NOT NULL CHECK (gas_limit >= 0),
  gas_used          NUMERIC(78,0) NOT NULL CHECK (gas_used >= 0),
  base_fee_per_gas  NUMERIC(78,0) CHECK (base_fee_per_gas IS NULL OR base_fee_per_gas >= 0),
  transaction_count INT NOT NULL CHECK (transaction_count >= 0),
  indexed_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT blocks_hash_format CHECK (hash ~ '^0x[0-9a-f]{64}$'),
  CONSTRAINT blocks_parent_format CHECK (parent_hash ~ '^0x[0-9a-f]{64}$'),
  CONSTRAINT blocks_miner_format CHECK (miner IS NULL OR miner ~ '^0x[0-9a-f]{40}$'),
  CONSTRAINT blocks_gas_used_le_limit CHECK (gas_used <= gas_limit)
);

CREATE TABLE transactions (
  hash                    TEXT PRIMARY KEY,
  block_number            BIGINT NOT NULL REFERENCES blocks(number) ON DELETE CASCADE,
  block_hash              TEXT NOT NULL,
  tx_index                INT NOT NULL CHECK (tx_index >= 0),
  from_address            TEXT NOT NULL,
  to_address              TEXT,
  value_wei               NUMERIC(78,0) NOT NULL CHECK (value_wei >= 0),
  nonce                   NUMERIC(78,0) NOT NULL CHECK (nonce >= 0),
  type                    SMALLINT CHECK (type IS NULL OR type >= 0),
  gas_limit               NUMERIC(78,0) NOT NULL CHECK (gas_limit >= 0),
  max_fee_per_gas         NUMERIC(78,0),
  max_priority_fee_per_gas NUMERIC(78,0),
  gas_used                NUMERIC(78,0) NOT NULL CHECK (gas_used >= 0),
  effective_gas_price     NUMERIC(78,0) NOT NULL CHECK (effective_gas_price >= 0),
  blob_gas_used           NUMERIC(78,0),
  blob_gas_price          NUMERIC(78,0),
  status                  TEXT NOT NULL CHECK (status IN ('success', 'reverted')),
  contract_address        TEXT,
  input                   TEXT NOT NULL,
  UNIQUE (block_number, tx_index),
  CONSTRAINT tx_hash_format CHECK (hash ~ '^0x[0-9a-f]{64}$'),
  CONSTRAINT tx_block_hash_format CHECK (block_hash ~ '^0x[0-9a-f]{64}$'),
  CONSTRAINT tx_from_format CHECK (from_address ~ '^0x[0-9a-f]{40}$'),
  CONSTRAINT tx_to_format CHECK (to_address IS NULL OR to_address ~ '^0x[0-9a-f]{40}$'),
  CONSTRAINT tx_created_format
    CHECK (contract_address IS NULL OR contract_address ~ '^0x[0-9a-f]{40}$'),
  -- a contract creation has no recipient, and the other way round
  CONSTRAINT tx_created_exclusive
    CHECK ((to_address IS NULL) = (contract_address IS NOT NULL))
);

CREATE TABLE logs (
  block_number BIGINT NOT NULL,
  block_hash   TEXT NOT NULL,
  log_index    INT NOT NULL CHECK (log_index >= 0),
  tx_hash      TEXT NOT NULL,
  tx_index     INT NOT NULL CHECK (tx_index >= 0),
  address      TEXT NOT NULL,
  topics       TEXT[] NOT NULL,
  data         TEXT NOT NULL,
  PRIMARY KEY (block_hash, log_index),
  FOREIGN KEY (block_number) REFERENCES blocks(number) ON DELETE CASCADE,
  FOREIGN KEY (tx_hash) REFERENCES transactions(hash) ON DELETE CASCADE,
  CONSTRAINT logs_block_hash_format CHECK (block_hash ~ '^0x[0-9a-f]{64}$'),
  CONSTRAINT logs_tx_hash_format CHECK (tx_hash ~ '^0x[0-9a-f]{64}$'),
  CONSTRAINT logs_address_format CHECK (address ~ '^0x[0-9a-f]{40}$'),
  CONSTRAINT logs_data_format CHECK (data ~ '^0x([0-9a-f]{2})*$'),
  CONSTRAINT logs_topics_present CHECK (array_length(topics, 1) >= 1)
);

CREATE TABLE contract_abis (
  address    TEXT PRIMARY KEY,
  name       TEXT,
  abi        JSONB NOT NULL,
  from_block BIGINT,
  to_block   BIGINT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT abi_address_format CHECK (address ~ '^0x[0-9a-f]{40}$')
);

-- History of an address (sent and received), in page order.
CREATE INDEX tx_from_order ON transactions (from_address, block_number DESC, tx_index DESC);
CREATE INDEX tx_to_order   ON transactions (to_address, block_number DESC, tx_index DESC);
CREATE INDEX tx_block_order ON transactions (block_number DESC, tx_index);

-- Events by contract and block range.
CREATE INDEX logs_address_order ON logs (address, block_number DESC, log_index DESC);
CREATE INDEX logs_tx ON logs (tx_hash, log_index);
CREATE INDEX logs_block_order ON logs (block_number DESC, log_index DESC);

CREATE INDEX blocks_number_desc ON blocks (number DESC);
