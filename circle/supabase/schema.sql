-- =====================================================================
--  LE CERCLE SlowBoss : schéma Supabase
--  À coller dans Supabase > SQL Editor > New query > Run (une seule fois)
-- =====================================================================

-- ---------- PROFILS ----------
create table if not exists public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  prenom        text not null default 'Nouvelle',
  role          text not null default 'member' check (role in ('host','member')),
  bio           text default '',
  ville         text default '',
  couleur       text default '#C98A9A',
  cycle_start   date,                 -- date des dernières règles (optionnel)
  cycle_length  int default 28,
  period_length int default 5,
  share_season  boolean default true, -- afficher sa saison aux autres membres
  email_notifs  boolean default true, -- recevoir un mail quand on lui répond
  created_at    timestamptz default now()
);

-- Crée le profil automatiquement à l'inscription
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, prenom)
  values (new.id, coalesce(new.raw_user_meta_data->>'prenom', split_part(new.email,'@',1)));
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.is_host() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.profiles where id = auth.uid() and role = 'host');
$$;

-- ---------- COMMUNAUTÉ ----------
create table if not exists public.spaces (
  id uuid primary key default gen_random_uuid(),
  nom text not null, emoji text default '✦', description text default '',
  ordre int default 0, host_only_post boolean default false
);

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  space_id uuid references public.spaces(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null,
  titre text default '', contenu text not null,
  ask_double boolean default false,      -- la membre demande une réponse du double IA
  pinned boolean default false,
  created_at timestamptz default now()
);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid references public.posts(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null,
  is_bot boolean default false,
  contenu text not null,
  created_at timestamptz default now()
);

create table if not exists public.likes (
  post_id uuid references public.posts(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  primary key (post_id, user_id)
);

-- ---------- ACCOMPAGNEMENT ----------
create table if not exists public.modules (
  id uuid primary key default gen_random_uuid(),
  titre text not null, description text default '',
  saison text check (saison in ('hiver','printemps','ete','automne')),  -- saison idéale pour le suivre
  unlock_day int default 0,              -- débloqué X jours après l'inscription
  ordre int default 0
);

create table if not exists public.lessons (
  id uuid primary key default gen_random_uuid(),
  module_id uuid references public.modules(id) on delete cascade,
  titre text not null, contenu text default '', video_url text default '',
  ordre int default 0
);

create table if not exists public.progress (
  user_id uuid references public.profiles(id) on delete cascade,
  lesson_id uuid references public.lessons(id) on delete cascade,
  done_at timestamptz default now(),
  primary key (user_id, lesson_id)
);

-- ---------- LIVES / ÉVÉNEMENTS ----------
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  titre text not null, description text default '',
  starts_at timestamptz not null, duree_min int default 60, lien text default ''
);

-- ---------- LE DOUBLE (bot IA) ----------
create table if not exists public.bot_settings (
  id int primary key default 1 check (id = 1),
  enabled boolean default true,
  persona jsonb not null default '{}'::jsonb
);
insert into public.bot_settings (id) values (1) on conflict do nothing;

create table if not exists public.knowledge (
  id uuid primary key default gen_random_uuid(),
  question text not null, reponse text not null, tags text default ''
);

create table if not exists public.bot_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  role text check (role in ('user','assistant')),
  from_host boolean default false,   -- réponse écrite par la fondatrice en personne
  contenu text not null,
  created_at timestamptz default now()
);

create table if not exists public.escalations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  source text default 'dm',          -- 'dm' ou 'post'
  post_id uuid references public.posts(id) on delete cascade,
  question text not null,
  resolved boolean default false,
  created_at timestamptz default now()
);

-- =====================================================================
--  SÉCURITÉ (RLS)
-- =====================================================================
alter table public.profiles     enable row level security;
alter table public.spaces       enable row level security;
alter table public.posts        enable row level security;
alter table public.comments     enable row level security;
alter table public.likes        enable row level security;
alter table public.modules      enable row level security;
alter table public.lessons      enable row level security;
alter table public.progress     enable row level security;
alter table public.events       enable row level security;
alter table public.bot_settings enable row level security;
alter table public.knowledge    enable row level security;
alter table public.bot_messages enable row level security;
alter table public.escalations  enable row level security;

-- Profils : toutes les membres se voient, chacune modifie le sien (sans pouvoir se passer host)
create policy "profiles_read"   on public.profiles for select to authenticated using (true);
create policy "profiles_update" on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_host())
  with check (public.is_host() or (id = auth.uid() and role = 'member'));

-- Espaces : lecture membres, gestion host
create policy "spaces_read"  on public.spaces for select to authenticated using (true);
create policy "spaces_host"  on public.spaces for all    to authenticated using (public.is_host()) with check (public.is_host());

-- Posts
create policy "posts_read"   on public.posts for select to authenticated using (true);
create policy "posts_insert" on public.posts for insert to authenticated with check (
  author_id = auth.uid() and (
    public.is_host() or not exists (select 1 from public.spaces s where s.id = space_id and s.host_only_post)
  ));
create policy "posts_edit"   on public.posts for update to authenticated using (author_id = auth.uid() or public.is_host());
create policy "posts_delete" on public.posts for delete to authenticated using (author_id = auth.uid() or public.is_host());

-- Commentaires (les réponses du bot sont écrites par la fonction serveur, pas par le navigateur)
create policy "comments_read"   on public.comments for select to authenticated using (true);
create policy "comments_insert" on public.comments for insert to authenticated with check (author_id = auth.uid() and is_bot = false);
create policy "comments_delete" on public.comments for delete to authenticated using (author_id = auth.uid() or public.is_host());

-- Likes
create policy "likes_read" on public.likes for select to authenticated using (true);
create policy "likes_own"  on public.likes for all    to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Programme : lecture membres, édition host
create policy "modules_read" on public.modules for select to authenticated using (true);
create policy "modules_host" on public.modules for all    to authenticated using (public.is_host()) with check (public.is_host());
create policy "lessons_read" on public.lessons for select to authenticated using (true);
create policy "lessons_host" on public.lessons for all    to authenticated using (public.is_host()) with check (public.is_host());
create policy "progress_own" on public.progress for all   to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "progress_host_read" on public.progress for select to authenticated using (public.is_host());

-- Événements
create policy "events_read" on public.events for select to authenticated using (true);
create policy "events_host" on public.events for all    to authenticated using (public.is_host()) with check (public.is_host());

-- Réglages du double + base de connaissances : host uniquement (la fonction serveur lit avec la clé service)
create policy "bot_settings_host" on public.bot_settings for all to authenticated using (public.is_host()) with check (public.is_host());
create policy "knowledge_host"    on public.knowledge    for all to authenticated using (public.is_host()) with check (public.is_host());

-- Conversations privées avec le double : chacune voit les siennes (écriture faite côté serveur)
create policy "bot_messages_own" on public.bot_messages for select to authenticated using (user_id = auth.uid());
create policy "bot_messages_del" on public.bot_messages for delete to authenticated using (user_id = auth.uid());

-- Questions à reprendre : la host voit et traite tout
create policy "escalations_host" on public.escalations for all to authenticated using (public.is_host()) with check (public.is_host());

-- =====================================================================
--  CONTENU DE DÉPART (modifiable ensuite dans l'app)
-- =====================================================================
insert into public.spaces (nom, emoji, description, ordre, host_only_post) values
  ('Annonces', '📌', 'Les infos importantes du Cercle', 0, true),
  ('Bienvenue', '👋', 'Présente-toi : qui tu es, d''où tu bosses, ta saison du moment', 1, false),
  ('Cycle & business', '🌙', 'Organiser ton business avec ton cycle, pas contre lui', 2, false),
  ('Questions', '❓', 'Pose ta question, la communauté ou le double te répond', 3, false),
  ('Victoires', '🎉', 'Tes ventes, tes déclics, tes « non » posés', 4, false),
  ('Sur la route', '🚛', 'Nomades, digitales ou pas : bosser en bougeant', 5, false)
on conflict do nothing;

-- Pour te passer host après ta première inscription :
--   update public.profiles set role = 'host' where id = (select id from auth.users where email = 'TON_EMAIL');
