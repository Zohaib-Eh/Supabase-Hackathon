create table rooms (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  status text not null default 'lobby', -- lobby | playing | over
  question text,
  holder uuid,
  winner uuid,
  stage int not null default 0,
  created_at timestamptz default now()
);

create table players (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms on delete cascade,
  user_id uuid not null,
  name text not null,
  color text not null,
  seat int not null,
  alive boolean not null default true,
  unique (room_id, user_id)
);

create table words (
  id bigserial primary key,
  room_id uuid not null references rooms on delete cascade,
  player_id uuid not null references players on delete cascade,
  word text not null,
  kind text not null default 'ok', -- ok | last
  created_at timestamptz default now()
);

create table judgements (
  id bigserial primary key,
  room_id uuid not null references rooms on delete cascade,
  player_id uuid not null references players on delete cascade,
  word text not null,
  prob real,
  accepted boolean not null,
  created_at timestamptz default now()
);

-- hidden fuse: RLS on, no policies => clients can never read it
create table fuses (
  room_id uuid primary key references rooms on delete cascade,
  deadline timestamptz not null
);

alter table rooms enable row level security;
alter table players enable row level security;
alter table words enable row level security;
alter table judgements enable row level security;
alter table fuses enable row level security;

create policy "read" on rooms for select to authenticated using (true);
create policy "read" on players for select to authenticated using (true);
create policy "read" on words for select to authenticated using (true);
create policy "read" on judgements for select to authenticated using (true);

alter publication supabase_realtime add table rooms, players, words;
