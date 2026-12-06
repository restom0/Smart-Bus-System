-- Performance indexes, case-insensitive uniqueness, and multi-instance evaluation job leases.

create unique index if not exists route_code_lower_uidx on route (lower(code));
create unique index if not exists model_version_code_lower_uidx on model_version (lower(code));
create index if not exists evaluation_job_test_set_idx on evaluation_job (test_set_id);

alter table evaluation_job add column if not exists locked_until timestamptz;
alter table evaluation_job add column if not exists breakdown_json text;

do $$
begin
    create extension if not exists pg_trgm;
    execute 'create index if not exists station_search_trgm_idx on station using gin (search_key gin_trgm_ops)';
    execute 'create index if not exists route_search_trgm_idx on route using gin (search_key gin_trgm_ops)';
exception
    when others then
        -- Keep migrations runnable when the database user cannot install extensions.
        null;
end $$;
