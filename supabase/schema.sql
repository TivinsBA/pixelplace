-- Pixelization database setup. Run once in Supabase SQL Editor.
create table if not exists public.pixel_tiles (
  x integer not null check (x >= 0 and x < 720),
  y integer not null check (y >= 0 and y < 360),
  color text not null check (color ~ '^#[0-9A-Fa-f]{6}$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  username text not null default 'Player',
  updated_at timestamptz not null default now(),
  primary key (x,y)
);
create index if not exists pixel_tiles_user_id_idx on public.pixel_tiles(user_id);
alter table public.pixel_tiles enable row level security;
-- Table privileges are separate from RLS policies.
grant usage on schema public to authenticated;
grant select, insert, update, delete on table public.pixel_tiles to authenticated;
drop policy if exists "Anyone can read pixels" on public.pixel_tiles;
create policy "Anyone can read pixels" on public.pixel_tiles for select to authenticated using (true);
drop policy if exists "Users can place pixels" on public.pixel_tiles;
create policy "Users can place pixels" on public.pixel_tiles for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "Users can update own pixels" on public.pixel_tiles;
create policy "Users can update own pixels" on public.pixel_tiles for update to authenticated using (true) with check (auth.uid() = user_id);
drop policy if exists "Users can erase own pixels" on public.pixel_tiles;
create policy "Users can erase own pixels" on public.pixel_tiles for delete to authenticated using (auth.uid() = user_id);
do $$ begin alter publication supabase_realtime add table public.pixel_tiles; exception when duplicate_object then null; end $$;
