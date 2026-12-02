-- =============================================================================
-- Vaivén · Filtro de malas palabras en nombre, @usuario y "Sobre ti"
--   * Se quita "artista o canción favorita" (texto libre sin moderar).
--   * Lista de palabras bloqueadas en la base: nadie puede saltarse el filtro
--     desde el navegador. Detecta mayúsculas, tildes, números en lugar de letras
--     (p0t4), letras repetidas (puuuta), letras separadas (p u t a) y frases
--     pegadas (tuputamadre), sin bloquear palabras normales como "computadora".
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Fuera "música favorita"
-- -----------------------------------------------------------------------------
drop function public.search_profiles(text);
alter table public.profiles drop column favorite_music;

create function public.search_profiles(p_query text)
returns table (
  id uuid, username text, display_name text, bio text, avatar_path text, banner_path text,
  hobbies text[], music_genres text[], show_presence boolean,
  last_seen_at timestamptz, created_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := vaiven_private.require_user();
  q text := vaiven_private.normal_username(ltrim(btrim(coalesce(p_query, '')), '@'));
begin
  if q !~ '^[a-z0-9_]{3,20}$' then return; end if;
  return query
    select p.id, p.username, p.display_name, p.bio, p.avatar_path, p.banner_path,
           p.hobbies, p.music_genres, p.show_presence,
           case when p.show_presence then p.last_seen_at end, p.created_at
    from public.profiles p
    where p.username = q and p.id <> me;
end $$;
revoke execute on function public.search_profiles(text) from public, anon;
grant execute on function public.search_profiles(text) to authenticated;

-- -----------------------------------------------------------------------------
-- Palabras bloqueadas
--   word     = se bloquea como palabra completa (y su plural): "puta", pero no "computadora".
--   (Se evitan palabras que, sin letras repetidas, chocan con otras normales: perra → pera.)
--   fragment = se bloquea aunque esté pegada a otras letras: "tuputamadre", "pendejito".
-- Se guardan normalizadas (sin tildes y sin letras repetidas).
-- -----------------------------------------------------------------------------
create table vaiven_private.blocked_words (
  word text primary key,
  kind text not null check (kind in ('word', 'fragment'))
);
alter table vaiven_private.blocked_words enable row level security;

insert into vaiven_private.blocked_words (word, kind)
select distinct regexp_replace(w, '([a-z])\1+', '\1', 'g'), k
from (values
  -- Palabras completas
  ('puta','word'), ('puto','word'), ('putita','word'), ('putito','word'), ('puton','word'), ('putona','word'),
  ('culo','word'), ('culito','word'), ('culon','word'), ('culona','word'), ('pene','word'), ('teta','word'), ('tetona','word'),
  ('marica','word'), ('carajo','word'), ('mamada','word'), ('pajero','word'), ('pajera','word'),
  ('cojudo','word'), ('cojuda','word'), ('cojudez','word'), ('imbecil','word'), ('idiota','word'),
  ('estupido','word'), ('estupida','word'), ('retrasado','word'), ('retrasada','word'), ('zorra','word'),
  ('puneta','word'), ('ctm','word'), ('csm','word'), ('ptm','word'), ('hdp','word'), ('hpta','word'),
  ('mrd','word'), ('vrg','word'), ('ptmr','word'), ('cachero','word'), ('cachera','word'),
  ('shit','word'), ('dick','word'), ('cock','word'), ('asshole','word'), ('bastard','word'), ('whore','word'),
  ('slut','word'), ('nigga','word'), ('faggot','word'), ('porno','word'),
  -- Fragmentos (seguros aunque vayan pegados)
  ('mierda','fragment'), ('verga','fragment'), ('cabron','fragment'), ('pendej','fragment'), ('joder','fragment'),
  ('chingad','fragment'), ('chingar','fragment'), ('putamadre','fragment'), ('hijodeputa','fragment'),
  ('hijueputa','fragment'), ('hijodeperra','fragment'), ('conchatumadre','fragment'), ('conchasumadre','fragment'),
  ('conchesumadre','fragment'), ('chuchatumadre','fragment'), ('chuchasumadre','fragment'), ('malparid','fragment'),
  ('gonorrea','fragment'), ('maricon','fragment'), ('mamaguevo','fragment'), ('mamahuevo','fragment'),
  ('culero','fragment'), ('cojud','fragment'), ('pichul','fragment'), ('pinga','fragment'), ('huevon','fragment'),
  ('weon','fragment'), ('webon','fragment'), ('fuck','fragment'), ('bitch','fragment'), ('cunt','fragment'),
  ('pornogra','fragment'), ('chupamela','fragment'), ('chupala','fragment'), ('mamamela','fragment'),
  ('tetas','fragment'), ('hijaputa','fragment'), ('hijadeputa','fragment')
) as t(w, k)
on conflict do nothing;

-- Formas normalizadas de un texto: con números como letras, sin números,
-- y con letras sueltas unidas ("p u t a" → "puta"); siempre sin letras repetidas.
create function vaiven_private.filter_forms(p text) returns text[]
language plpgsql immutable set search_path = '' as $$
declare
  base text := translate(lower(coalesce(p, '')), 'áàäâãéèëêíìïîóòöôõúùüûñç', 'aaaaaeeeeiiiiooooouuuunc');
  leet text;
  plain text;
begin
  leet := regexp_replace(translate(base, '4@3105$7', 'aaeiosst'), '[^a-z]+', ' ', 'g');
  plain := regexp_replace(base, '[^a-z]+', ' ', 'g');
  return array(
    select btrim(regexp_replace(f, '([a-z])\1+', '\1', 'g'))
    from unnest(array[
      leet, plain,
      regexp_replace(leet, '(\m[a-z]) (?=[a-z]\M)', '\1', 'g'),
      regexp_replace(plain, '(\m[a-z]) (?=[a-z]\M)', '\1', 'g')
    ]) as f
  );
end $$;

create function vaiven_private.has_blocked_words(p text) returns boolean
language sql stable set search_path = '' as $$
  with forms as (select unnest(vaiven_private.filter_forms(p)) as f),
       tokens as (select t from forms, regexp_split_to_table(f, ' ') as t where t <> '')
  select exists (
           select 1 from vaiven_private.blocked_words w join tokens on w.kind = 'word'
            and tokens.t in (w.word, w.word || 's', w.word || 'es')
         )
      or exists (
           select 1 from vaiven_private.blocked_words w, forms
            where w.kind = 'fragment' and position(w.word in replace(forms.f, ' ', '')) > 0
         )
$$;

-- Para avisar mientras se escribe (registro y perfil). La regla real está en el trigger.
create function public.text_allowed(p_text text) returns boolean
language sql stable security definer set search_path = '' as $$
  select char_length(coalesce(p_text, '')) <= 400 and not vaiven_private.has_blocked_words(p_text)
$$;
revoke execute on function public.text_allowed(text) from public;
grant execute on function public.text_allowed(text) to anon, authenticated;

-- -----------------------------------------------------------------------------
-- El trigger del perfil ahora también rechaza malas palabras en lo que cambió
-- (al crear la cuenta: @usuario y nombre; al editar: nombre y "Sobre ti").
-- -----------------------------------------------------------------------------
create or replace function vaiven_private.tidy_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.hobbies := array(select h from unnest(new.hobbies) with ordinality as t(h, n) group by h order by min(n));
  new.music_genres := array(select g from unnest(new.music_genres) with ordinality as t(g, n) group by g order by min(n));
  new.bio := btrim(new.bio);
  if not new.show_presence then new.last_seen_at := null; end if;

  if tg_op = 'INSERT' and vaiven_private.has_blocked_words(new.username) then
    raise exception 'USERNAME_NOT_ALLOWED';
  end if;
  if (tg_op = 'INSERT' or new.display_name is distinct from old.display_name)
     and vaiven_private.has_blocked_words(new.display_name) then
    raise exception 'NAME_NOT_ALLOWED';
  end if;
  if (tg_op = 'INSERT' or new.bio is distinct from old.bio)
     and vaiven_private.has_blocked_words(new.bio) then
    raise exception 'BIO_NOT_ALLOWED';
  end if;
  return new;
end $$;
