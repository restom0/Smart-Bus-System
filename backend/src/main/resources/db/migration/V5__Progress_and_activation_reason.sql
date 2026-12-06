-- Evaluation job live progress counters and optional reason on model activation/rollback.

alter table evaluation_job add column if not exists processed_count integer;
alter table evaluation_job add column if not exists total_count integer;
alter table model_activation add column if not exists reason varchar(500);
