import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { LogOut, Moon, MoreVertical, Search, Sun, UserRound, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { friendlyError } from '../lib/errors';
import { listTime } from '../lib/format';
import { PresenceProvider } from '../lib/presence';
import { PROFILE_COLUMNS, type ConversationItem, type Profile } from '../lib/types';
import PeerAvatar from './PeerAvatar';
import Room from './Room';
import ProfileDialog from './ProfileDialog';
import ProfileView from './ProfileView';
import { MyAvatar, StatusChoices } from './MyStatus';
import { useTheme } from '../lib/useTheme';

export default function ChatApp({ session }: { session: Session }) {
  const me = session.user.id;
  const [profile, setProfile] = useState<Profile | null>(null);
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [active, setActive] = useState<ConversationItem | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Profile[] | null>(null);
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  const [viewing, setViewing] = useState<{ profile: Profile; fromSearch: boolean } | null>(null);
  const [toast, setToast] = useState('');
  const { theme, toggle } = useTheme();
  const reloadTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const notify = useCallback((text: string) => {
    setToast(text);
    setTimeout(() => setToast(''), 3500);
  }, []);

  const loadProfile = useCallback(async () => {
    const { data } = await supabase!.from('profiles').select(PROFILE_COLUMNS).eq('id', me).single();
    if (data) setProfile(data as Profile);
  }, [me]);

  const loadConversations = useCallback(async () => {
    const { data, error } = await supabase!.rpc('list_conversations');
    if (error) return notify(friendlyError(error));
    setConversations((data ?? []) as ConversationItem[]);
  }, [notify]);

  useEffect(() => { loadProfile(); loadConversations(); }, [loadProfile, loadConversations]);

  // Cualquier cambio en mis conversaciones (mensaje nuevo, chat nuevo) refresca la lista.
  useEffect(() => {
    const channel = supabase!
      .channel(`inbox:${me}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, () => {
        clearTimeout(reloadTimer.current);
        reloadTimer.current = setTimeout(loadConversations, 250);
      })
      .subscribe();
    return () => { supabase!.removeChannel(channel); };
  }, [me, loadConversations]);

  // Búsqueda por @usuario exacto: solo aparece alguien si el @usuario coincide completo.
  useEffect(() => {
    const q = query.trim().replace(/^@/, '');
    if (q.length < 3) { setResults(null); return; }
    const t = setTimeout(async () => {
      const { data, error } = await supabase!.rpc('search_profiles', { p_query: q });
      if (error) notify(friendlyError(error));
      else setResults((data ?? []) as Profile[]);
    }, 400);
    return () => clearTimeout(t);
  }, [query, notify]);

  async function openWith(person: Profile) {
    const { data, error } = await supabase!.rpc('open_conversation', { p_peer: person.id });
    if (error) return notify(friendlyError(error));
    const existing = conversations.find((c) => c.id === data);
    setActive(existing ?? {
      id: data as string, peer_id: person.id, peer_username: person.username,
      peer_display_name: person.display_name, peer_avatar_path: person.avatar_path,
      peer_show_presence: person.show_presence, peer_last_seen_at: person.last_seen_at,
      last_message_at: null, last_message_preview: null, last_sender_id: null, unread: 0,
    });
    setQuery('');
    setResults(null);
    setViewing(null);
  }

  async function showPeer(peerId: string) {
    const { data, error } = await supabase!.from('profiles').select(PROFILE_COLUMNS).eq('id', peerId).single();
    if (error) return notify(friendlyError(error));
    setViewing({ profile: data as Profile, fromSearch: false });
  }

  function select(c: ConversationItem) {
    setActive(c);
    setConversations((list) => list.map((x) => (x.id === c.id ? { ...x, unread: 0 } : x)));
  }

  return (
    <PresenceProvider me={me} share={profile?.show_presence ?? false}>
      <div className={`app ${active ? 'in-room' : ''}`}>
        <aside className="sidebar" aria-label="Chats">
          <div className="sidebar-head">
            <img className="brand" src={theme === 'dark' ? '/brand/logo-horizontal-claro.svg' : '/brand/logo-horizontal-transparente.svg'} alt="Vaivén" />
            <div className="menu">
              <button className="icon-btn" aria-label="Menú" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
                {profile ? <MyAvatar profile={profile} /> : <MoreVertical />}
              </button>
              {menu && (
                <div className="menu-pop" role="menu" onMouseLeave={() => setMenu(false)}>
                  <StatusChoices disabled={!profile?.show_presence} onPicked={() => setMenu(false)} />
                  <hr />
                  <button role="menuitem" onClick={() => { setEditing(true); setMenu(false); }}><UserRound size={18} /> Mi perfil</button>
                  <button role="menuitem" onClick={() => { toggle(); setMenu(false); }}>
                    {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />} Tema {theme === 'dark' ? 'claro' : 'oscuro'}
                  </button>
                  <button role="menuitem" onClick={() => supabase!.auth.signOut()}><LogOut size={18} /> Cerrar sesión</button>
                </div>
              )}
            </div>
          </div>

          <label className="search">
            <span className="sr-only">Buscar por @usuario exacto</span>
            <Search size={18} />
            <input
              value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Busca un @usuario exacto"
              autoCapitalize="none" autoCorrect="off" spellCheck={false}
            />
            {query && (
              <button className="icon-btn" aria-label="Limpiar búsqueda" onClick={() => setQuery('')} style={{ position: 'absolute', right: 2, top: 2 }}>
                <X size={16} />
              </button>
            )}
          </label>

          <div className="list">
            {results ? (
              <>
                <div className="list-title">Resultado</div>
                {results.length === 0 && (
                  <p className="empty-list">No hay nadie con el @usuario <b>“{query.trim().replace(/^@?/, '@')}”</b>.<br />Escríbelo completo, tal como te lo pasaron.</p>
                )}
                {results.map((p) => (
                  <button key={p.id} className="row" onClick={() => setViewing({ profile: p, fromSearch: true })}>
                    <PeerAvatar id={p.id} name={p.display_name} path={p.avatar_path} showPresence={p.show_presence} lastSeenAt={p.last_seen_at} />
                    <span className="row-main">
                      <span className="row-name">{p.display_name}</span>
                      <span className="row-sub"><span>@{p.username}</span></span>
                    </span>
                  </button>
                ))}
              </>
            ) : conversations.length === 0 ? (
              <div className="empty-list">
                <img src="/brand/simbolo-transparente.svg" alt="" />
                <p><b>Aún no tienes chats.</b><br />Escribe el @usuario exacto de alguien para empezar.</p>
              </div>
            ) : (
              <>
                <div className="list-title">Chats</div>
                {conversations.map((c) => (
                  <button key={c.id} className="row" aria-current={active?.id === c.id} onClick={() => select(c)}>
                    <PeerAvatar id={c.peer_id} name={c.peer_display_name} path={c.peer_avatar_path} size={48} showPresence={c.peer_show_presence} lastSeenAt={c.peer_last_seen_at} />
                    <span className="row-main">
                      <span className="row-top">
                        <span className="row-name">{c.peer_display_name}</span>
                        <span className="row-time">{listTime(c.last_message_at)}</span>
                      </span>
                      <span className="row-sub">
                        <span>{c.last_message_preview ? `${c.last_sender_id === me ? 'Tú: ' : ''}${c.last_message_preview}` : 'Nueva conversación'}</span>
                        {c.unread > 0 && active?.id !== c.id && <span className="badge">{c.unread > 99 ? '99+' : c.unread}</span>}
                      </span>
                    </span>
                  </button>
                ))}
              </>
            )}
          </div>
        </aside>

        {active ? (
          <Room
            key={active.id} me={me} conversation={active} conversations={conversations}
            onBack={() => setActive(null)} onError={notify} onNotice={notify} onShowProfile={() => showPeer(active.peer_id)}
          />
        ) : (
          <section className="welcome">
            <div>
              <img src={theme === 'dark' ? '/brand/logo-vertical-claro.svg' : '/brand/logo-vertical-transparente.svg'} alt="" />
              <h2>Hola{profile ? `, ${profile.display_name.split(' ')[0]}` : ''} 👋</h2>
              <p>Elige un chat o busca a alguien por su @usuario exacto. Tus mensajes van y vienen al instante.</p>
            </div>
          </section>
        )}

        {editing && profile && (
          <ProfileDialog profile={profile} onClose={() => setEditing(false)} onSaved={(p) => { setProfile(p); notify('Perfil actualizado'); }} />
        )}
        {viewing && (
          <ProfileView
            profile={viewing.profile} onClose={() => setViewing(null)}
            action={viewing.fromSearch ? { label: 'Enviar mensaje', onClick: () => openWith(viewing.profile) } : undefined}
          />
        )}
        {toast && <div className="toast" role="status">{toast}</div>}
      </div>
    </PresenceProvider>
  );
}
