-- =============================================================================
-- Vaivén · inicio de sesión con @usuario
-- La función Edge "login" recibe "@usuario + contraseña", llama a esta función con
-- la clave secreta para obtener el correo y entra en nombre de la persona.
-- El correo nunca llega al navegador, y los intentos tienen un límite.
-- =============================================================================

create table vaiven_private.login_attempts (
  identifier   text not null,
  attempted_at timestamptz not null default now()
);
create index login_attempts_idx on vaiven_private.login_attempts (identifier, attempted_at desc);
alter table vaiven_private.login_attempts enable row level security;

-- Devuelve el correo de una cuenta a partir de su @usuario (con o sin @).
-- NULL si no existe o si hubo demasiados intentos (10 cada 15 minutos por usuario).
create function public.prepare_identifier_login(p_identifier text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  uname text := vaiven_private.normal_username(ltrim(coalesce(p_identifier, ''), '@'));
  found_email text;
begin
  if uname !~ '^[a-z0-9_]{3,20}$' then return null; end if;

  delete from vaiven_private.login_attempts where attempted_at < now() - interval '1 day';
  if (select count(*) from vaiven_private.login_attempts
      where identifier = uname and attempted_at > now() - interval '15 minutes') >= 10 then
    return null;
  end if;
  insert into vaiven_private.login_attempts (identifier) values (uname);

  select u.email into found_email
  from public.profiles p join auth.users u on u.id = p.id
  where p.username = uname;
  return found_email;
end $$;

-- Solo el servidor (clave secreta) puede usarla; nunca el navegador.
revoke all on function public.prepare_identifier_login(text) from public, anon, authenticated;
grant execute on function public.prepare_identifier_login(text) to service_role;
