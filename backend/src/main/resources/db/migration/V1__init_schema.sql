-- Smart Bus App schema. Requirements: FR-01..FR-14 in the project report.

create table app_user (
    id            bigserial primary key,
    username      varchar(64)  not null unique,
    password_hash varchar(100) not null,
    display_name  varchar(120) not null,
    role          varchar(32)  not null check (role in ('ADMIN', 'DATA_SCIENTIST')),
    enabled       boolean      not null default true,
    created_at    timestamptz  not null default now()
);

-- Transit network (FR-01..FR-05, FR-07) ------------------------------------

create table station (
    id          bigserial primary key,
    external_id bigint unique,
    name        varchar(255)     not null,
    address     varchar(512),
    lat         double precision not null check (lat between -90 and 90),
    lng         double precision not null check (lng between -180 and 180),
    search_key  varchar(800)     not null,
    status      varchar(16)      not null default 'ACTIVE' check (status in ('ACTIVE', 'INACTIVE')),
    created_at  timestamptz      not null default now(),
    updated_at  timestamptz      not null default now()
);
create index station_status_idx on station (status);

create table route (
    id              bigserial primary key,
    external_id     bigint unique,
    code            varchar(32)  not null unique,
    name            varchar(255) not null,
    search_key      varchar(600) not null,
    route_type      varchar(64),
    operator_name   varchar(255),
    ticket_price    integer check (ticket_price >= 0),
    distance_m      integer check (distance_m >= 0),
    trip_minutes    varchar(32),
    headway         varchar(32),
    operating_start time,
    operating_end   time,
    color           varchar(9),
    status          varchar(16)  not null default 'ACTIVE' check (status in ('ACTIVE', 'INACTIVE')),
    created_at      timestamptz  not null default now(),
    updated_at      timestamptz  not null default now()
);
create index route_status_idx on route (status);

-- direction 0 = lượt đi (outbound), 1 = lượt về (inbound); seq starts at 1 and is contiguous.
create table route_stop (
    id             bigserial primary key,
    route_id       bigint           not null references route (id) on delete cascade,
    direction      smallint         not null check (direction in (0, 1)),
    seq            integer          not null check (seq >= 1),
    station_id     bigint           not null references station (id),
    distance_m     double precision not null default 0 check (distance_m >= 0),
    path_from_prev text             not null default '',
    unique (route_id, direction, seq)
);
create index route_stop_station_idx on route_stop (station_id);

create table route_schedule (
    id             bigserial primary key,
    route_id       bigint   not null references route (id) on delete cascade,
    direction      smallint not null check (direction in (0, 1)),
    departure_time time     not null,
    unique (route_id, direction, departure_time)
);

create table vehicle (
    id       bigserial primary key,
    plate    varchar(32) not null unique,
    route_id bigint references route (id),
    status   varchar(16) not null default 'ACTIVE' check (status in ('ACTIVE', 'INACTIVE'))
);
create index vehicle_route_idx on vehicle (route_id);

-- Import history (FR-08) ----------------------------------------------------

create table import_job (
    id             bigserial primary key,
    kind           varchar(32)  not null check (kind in ('LEGACY_SEED', 'STATIONS_CSV', 'EVALUATION_DATA')),
    source         varchar(255) not null,
    started_at     timestamptz  not null,
    finished_at    timestamptz,
    received_count integer      not null default 0,
    error_count    integer      not null default 0,
    status         varchar(16)  not null check (status in ('RUNNING', 'SUCCEEDED', 'FAILED')),
    test_set_code  varchar(64),
    test_set_version integer,
    created_by     varchar(64)  not null
);
create index import_job_started_idx on import_job (started_at desc);

create table import_error (
    id            bigserial primary key,
    import_job_id bigint       not null references import_job (id) on delete cascade,
    line_no       integer,
    field         varchar(64),
    message       varchar(500) not null
);
create index import_error_job_idx on import_error (import_job_id);

-- Evaluation data managed by the Admin (FR-14, UC-11) -------------------------

create table test_set (
    id           bigserial primary key,
    code         varchar(64)  not null,
    version      integer      not null check (version >= 1),
    source       varchar(255) not null,
    file_name    varchar(255) not null,
    row_count    integer      not null,
    trip_count   integer      not null,
    route_count  integer      not null,
    time_from    timestamptz,
    time_to      timestamptz,
    columns_csv  text         not null,
    is_current   boolean      not null default false,
    created_by   varchar(64)  not null,
    created_at   timestamptz  not null default now(),
    content      bytea        not null,
    unique (code, version)
);
create unique index test_set_single_current on test_set (is_current) where is_current;

create table test_set_trip (
    test_set_id bigint       not null references test_set (id) on delete cascade,
    trip_id     varchar(128) not null,
    primary key (test_set_id, trip_id)
);
create index test_set_trip_trip_idx on test_set_trip (trip_id);

-- Model versions (FR-09, FR-11) ------------------------------------------------

create table model_version (
    id                bigserial primary key,
    code              varchar(64)  not null unique,
    algorithm         varchar(128) not null,
    family            varchar(16)  not null check (family in ('RANDOM_FOREST', 'BASELINE')),
    task              varchar(32)  not null,
    features_csv      text         not null,
    output_unit       varchar(16)  not null,
    data_version      varchar(128) not null,
    pipeline_version  varchar(64)  not null,
    status            varchar(24)  not null check (status in ('PENDING_EVALUATION', 'EVALUATED', 'EVALUATION_FAILED')),
    status_reason     varchar(500),
    package_file_name varchar(255) not null,
    package_size      bigint       not null,
    metadata_json     text         not null,
    uploaded_by       varchar(64)  not null,
    uploaded_at       timestamptz  not null default now()
);

create table model_artifact (
    model_version_id bigint primary key references model_version (id) on delete cascade,
    onnx             bytea not null
);

create table model_training_trip (
    model_version_id bigint       not null references model_version (id) on delete cascade,
    trip_id          varchar(128) not null,
    primary key (model_version_id, trip_id)
);
create index model_training_trip_trip_idx on model_training_trip (trip_id);

-- The active model is new_model_id of the latest row (FR-09: exactly one after the first activation).
create table model_activation (
    id                bigserial primary key,
    previous_model_id bigint references model_version (id),
    new_model_id      bigint      not null references model_version (id),
    action            varchar(16) not null check (action in ('ACTIVATE', 'ROLLBACK')),
    performed_by      varchar(64) not null,
    performed_at      timestamptz not null default now()
);

-- Automatic evaluation (FR-12, UC-08) -------------------------------------------

create table evaluation_job (
    id                  bigserial primary key,
    model_version_id    bigint      not null references model_version (id) on delete cascade,
    test_set_id         bigint      not null references test_set (id),
    status              varchar(16) not null check (status in ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED')),
    trigger_reason      varchar(32) not null check (trigger_reason in ('MODEL_UPLOADED', 'TEST_SET_CURRENT')),
    sample_count        integer,
    failed_sample_count integer,
    mae                 double precision,
    rmse                double precision,
    r2                  double precision,
    message             varchar(1000),
    created_at          timestamptz not null default now(),
    started_at          timestamptz,
    finished_at         timestamptz,
    unique (model_version_id, test_set_id)
);
create index evaluation_job_status_idx on evaluation_job (status, created_at);
