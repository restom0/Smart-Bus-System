-- Admin can stop using one direction's stop list ("lộ trình") or timetable ("lịch chạy") without touching the route
-- (Figma "Ngừng sử dụng lộ trình", "Ngừng sử dụng lịch chạy"). No row means both are in use.

create table route_direction_state (
    route_id        bigint      not null references route (id) on delete cascade,
    direction       smallint    not null check (direction in (0, 1)),
    stops_active    boolean     not null default true,
    schedule_active boolean     not null default true,
    updated_at      timestamptz not null default now(),
    primary key (route_id, direction)
);
