import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Bell, BellOff, Inbox, LogOut, MessageCircle, Moon, MoreVertical, Pencil, Search, ShieldOff, Sun, UserRound, Users, X } from 'lucide-react';
import { avatarUrl, supabase } from '../lib/supabase';
import { friendlyError } from '../lib/errors';
import { listTime } from '../lib/format';
import { PresenceProvider } from '../lib/presence';
import { playSound, showAlert, useNotifySettings } from '../lib/notify';
import { PROFILE_COLUMNS, peerName, type ContactItem, type ConversationItem, type Profile } from '../lib/types';
import PeerAvatar from './PeerAvatar';
import Room from './Room';
import ProfileDialog from './ProfileDialog';
import ProfileView from './ProfileView';
import { MyAvatar, StatusChoices } from './MyStatus';
import { BlockedDialog, ContactDialog, SettingsDialog } from './Dialogs';
import { useTheme } from '../lib/useTheme';
import { useTyping } from '../lib/typing';
import TypingLabel from './TypingLabel';

type Tab = 'chats' | 'solicitudes' | 'contactos';
interface Viewing { profile: Profile; fromSearch: boolean }
interface EditingContact { person: { id: string; display_name: string; username: string }; nickname: string; isContact: boolean }

const TITLE = 'Vaivén · Mensajes que van y vienen';

/** Minúsculas y sin tildes, para buscar "jose" y encontrar "José". */
function fold(v: string): string {
  return v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export default function ChatApp({ session }: { session: Session }) {
  const me = session.user.id;
  const [profile, setProfile] = useState<Profile | null>(null);
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [contacts, setContacts] = useState<ContactItem[] | null>(null);
  const [active, setActive] = useState<ConversationItem | null>(null);
  const [tab, setTab] = useState<Tab>('chats');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Profile[] | null>(null);
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  const [viewing, setViewing] = useState<Viewing | null>(null);
  const [contactEdit, setContactEdit] = useState<EditingContact | null>(null);
  const [showBlocked, setShowBlocked] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [toast, setToast] = useState('');
  const [settings] = useNotifySettings();
  const { theme, toggle } = useTheme();
  const reloadTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const lastSeenAt = useRef<Map<string, string | null> | null>(null);
  const activeRef = useRef<ConversationItem | null>(null);
  activeRef.current = active;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // "Escribiendo…" de los chats recientes (sin bloqueos).
  const typingRooms = conversations.filter((c) => !c.blocked_by_me && !c.blocked_me).map((c) => c.id);
  const { typing, send: sendTyping, clear: clearTyping } = useTyping(me, typingRooms);
  const clearTypingRef = useRef(clearTyping);
  clearTypingRef.current = clearTyping;

  const notify = useCallback((text: string) => {
    setToast(text);
    setTimeout(() => setToast(''), 3500);
  }, []);

  const loadProfile = useCallback(async () => {
    const { data } = await supabase!.from('profiles').select(PROFILE_COLUMNS).eq('id', me).single();
    if (data) setProfile(data as Profile);
  }, [me]);

  const select = useCallback((c: ConversationItem) => {
    setActive(c);
    setTab(c.accepted ? 'chats' : 'solicitudes');
    setConversations((list) => list.map((x) => (x.id === c.id ? { ...x, unread: 0 } : x)));
  }, []);

  // Avisa (sonido y notificación) de mensajes nuevos que no estás mirando.
  const announce = useCallback((list: ConversationItem[]) => {
    const prev = lastSeenAt.current;
    lastSeenAt.current = new Map(list.map((c) => [c.id, c.last_message_at]));
    if (!prev) return; // primera carga: no avisar de lo antiguo
    // Si ya llegó su mensaje, deja de mostrarse "escribiendo…".
    for (const c of list) {
      if (c.last_message_at !== prev.get(c.id) && c.last_sender_id && c.last_sender_id !== me) clearTypingRef.current(c.id);
    }
    const watching = (c: ConversationItem) => document.visibilityState === 'visible' && activeRef.current?.id === c.id;
    const fresh = list.filter((c) =>
      c.last_message_at && c.last_message_at !== prev.get(c.id) && c.last_sender_id && c.last_sender_id !== me && !c.blocked_by_me && !c.muted && !watching(c));
    if (!fresh.length) return;
    const s = settingsRef.current;
    playSound(s.sound, s.volume);
    if (s.alerts && document.visibilityState !== 'visible') {
      for (const c of fresh.slice(0, 3)) {
        showAlert(c.accepted ? peerName(c) : `Solicitud de ${c.peer_display_name}`, c.last_message_preview ?? 'Nuevo mensaje',
          avatarUrl(c.peer_avatar_path), () => select(c));
      }
    }
  }, [me, select]);

  const loadConversations = useCallback(async (): Promise<ConversationItem[]> => {
    const { data, error } = await supabase!.rpc('list_conversations');
    if (error) { notify(friendlyError(error)); return []; }
    const list = (data ?? []) as ConversationItem[];
    setConversations(list);
    // El chat abierto recibe los datos al día (aceptado, bloqueos, apodo…).
    setActive((cur) => (cur ? list.find((x) => x.id === cur.id) ?? cur : cur));
    announce(list);
    return list;
  }, [notify, announce]);

  const loadContacts = useCallback(async () => {
    const { data } = await supabase!.rpc('list_contacts');
    setContacts((data ?? []) as ContactItem[]);
  }, []);

  const refreshAll = useCallback(() => { loadConversations(); loadContacts(); }, [loadConversations, loadContacts]);

  useEffect(() => { loadProfile(); loadConversations(); loadContacts(); }, [loadProfile, loadConversations, loadContacts]);

  // Mensajes nuevos, chats nuevos y cambios de mi estado (aceptar, eliminar) refrescan la lista.
  useEffect(() => {
    const reload = () => {
      clearTimeout(reloadTimer.current);
      reloadTimer.current = setTimeout(loadConversations, 250);
    };
    const channel = supabase!
      .channel(`inbox:${me}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, reload)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversation_members', filter: `user_id=eq.${me}` }, reload)
      .subscribe();
    return () => { supabase!.removeChannel(channel); };
  }, [me, loadConversations]);

  // Contador de no leídos en el título de la pestaña: "(3) Vaivén".
  const unreadTotal = conversations.reduce((n, c) => n + (c.blocked_by_me ? 0 : c.unread), 0);
  useEffect(() => {
    document.title = unreadTotal > 0 ? `(${unreadTotal}) ${TITLE}` : TITLE;
    return () => { document.title = TITLE; };
  }, [unreadTotal]);

  // Personas nuevas: solo por @usuario exacto (así nadie puede recorrer la lista de usuarios).
  useEffect(() => {
    const q = query.trim().replace(/^@/, '');
    if (!/^[A-Za-z0-9_]{3,15}$/.test(q)) { setResults(null); return; }
    const t = setTimeout(async () => {
      const { data, error } = await supabase!.rpc('search_profiles', { p_query: q });
      if (error) notify(friendlyError(error));
      else setResults((data ?? []) as Profile[]);
    }, 400);
    return () => clearTimeout(t);
  }, [query, notify]);

  async function openWith(personId: string) {
    const { data, error } = await supabase!.rpc('open_conversation', { p_peer: personId });
    if (error) return notify(friendlyError(error));
    const list = await loadConversations();
    const item = list.find((c) => c.id === data);
    if (item) select(item);
    setQuery('');
    setResults(null);
    setViewing(null);
  }

  async function showPeer(peerId: string) {
    const { data, error } = await supabase!.from('profiles').select(PROFILE_COLUMNS).eq('id', peerId).single();
    if (error) return notify(friendlyError(error));
    setViewing({ profile: data as Profile, fromSearch: false });
  }

  // Tus chats y contactos: por apodo, nombre o @usuario, con solo escribir una parte.
  const searching = query.trim().length > 0;
  const q = fold(query.trim().replace(/^@/, ''));
  const matches = (...values: (string | undefined)[]) => values.some((v) => v && fold(v).includes(q));
  const foundChats = searching ? conversations.filter((c) => matches(c.peer_nickname, c.peer_display_name, c.peer_username)) : [];
  const foundContacts = searching
    ? (contacts ?? []).filter((k) => !foundChats.some((c) => c.peer_id === k.id) && matches(k.nickname, k.display_name, k.username))
    : [];
  const known = new Set([...conversations.map((c) => c.peer_id), ...(contacts ?? []).map((k) => k.id)]);
  const newPeople = (results ?? []).filter((p) => !known.has(p.id));

  const requests = conversations.filter((c) => !c.accepted);
  const chats = conversations.filter((c) => c.accepted);
  const requestUnread = requests.reduce((n, c) => n + c.unread, 0);
  const chatsUnread = chats.reduce((n, c) => n + (c.blocked_by_me ? 0 : c.unread), 0);
  const contactOf = (id: string) => contacts?.find((k) => k.id === id);

  const chatRow = (c: ConversationItem) => (
    <button key={c.id} className="row" aria-current={active?.id === c.id} onClick={() => select(c)}>
      <PeerAvatar id={c.peer_id} name={c.peer_display_name} path={c.peer_avatar_path} size={48} showPresence={c.peer_show_presence} lastSeenAt={c.peer_last_seen_at} />
      <span className="row-main">
        <span className="row-top">
          <span className="row-name">{peerName(c)}</span>
          <span className="row-time">
            {c.muted && <BellOff size={13} className="muted-icon" aria-label="Silenciado" />}
            {listTime(c.last_message_at)}
          </span>
        </span>
        <span className="row-sub">
          {typing.has(c.id) ? (
            <TypingLabel id={c.peer_id} showPresence={c.peer_show_presence} lastSeenAt={c.peer_last_seen_at} />
          ) : (
            <span>
              {c.blocked_by_me ? '🚫 Bloqueado'
                : c.last_message_preview ? `${c.last_sender_id === me ? 'Tú: ' : ''}${c.last_message_preview}` : 'Nueva conversación'}
            </span>
          )}
          {c.unread > 0 && active?.id !== c.id && <span className={`badge ${c.muted ? 'muted' : ''}`}>{c.unread > 99 ? '99+' : c.unread}</span>}
        </span>
      </span>
    </button>
  );

  return (
    <PresenceProvider me={me} share={profile?.show_presence ?? false}>
      <div className={`app ${active ? 'in-room' : ''}`}>
        <aside className="sidebar" aria-label="Chats">
          <div className="sidebar-head">
            <span className="brand side-brand" aria-label="Vaivén">
              <img src="/brand/simbolo-transparente.svg" alt="" />
              <span className="landing-wordmark">Vaivén</span>
            </span>
            <button
              className="icon-btn bell" onClick={() => setShowSettings(true)}
              aria-label="Notificaciones y sonidos" title="Notificaciones y sonidos"
            >
              {settings.sound === 'ninguno' && !settings.alerts ? <BellOff size={20} /> : <Bell size={20} />}
            </button>
            <div className="menu">
              <button className="icon-btn" aria-label="Menú" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
                {profile ? <MyAvatar profile={profile} /> : <MoreVertical />}
              </button>
              {menu && (
                <div className="menu-pop" role="menu" onMouseLeave={() => setMenu(false)}>
                  <StatusChoices disabled={!profile?.show_presence} onPicked={() => setMenu(false)} />
                  <hr />
                  <button role="menuitem" onClick={() => { setEditing(true); setMenu(false); }}><UserRound size={18} /> Mi perfil</button>
                  <button role="menuitem" onClick={() => { setShowSettings(true); setMenu(false); }}><Bell size={18} /> Notificaciones y sonidos</button>
                  <button role="menuitem" onClick={() => { setShowBlocked(true); setMenu(false); }}><ShieldOff size={18} /> Personas bloqueadas</button>
                  <button role="menuitem" onClick={() => { toggle(); setMenu(false); }}>
                    {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />} Tema {theme === 'dark' ? 'claro' : 'oscuro'}
                  </button>
                  <hr />
                  <button role="menuitem" onClick={() => supabase!.auth.signOut()}><LogOut size={18} /> Cerrar sesión</button>
                </div>
              )}
            </div>
          </div>

          <label className="search">
            <span className="sr-only">Buscar un chat o iniciar uno nuevo</span>
            <Search size={18} />
            <input
              value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar un chat o iniciar uno nuevo"
              autoCapitalize="none" autoCorrect="off" spellCheck={false}
            />
            {query && (
              <button className="icon-btn" aria-label="Limpiar búsqueda" onClick={() => setQuery('')} style={{ position: 'absolute', right: 2, top: 2 }}>
                <X size={16} />
              </button>
            )}
          </label>

          {!searching && (
            <div className="side-tabs" role="tablist" aria-label="Secciones">
              <button role="tab" aria-selected={tab === 'chats'} onClick={() => setTab('chats')}>Chats</button>
              <button role="tab" aria-selected={tab === 'contactos'} onClick={() => setTab('contactos')}>Contactos</button>
              <button role="tab" aria-selected={tab === 'solicitudes'} onClick={() => setTab('solicitudes')}>
                Solicitudes{requests.length > 0 && <span className={`tab-count ${requestUnread ? 'hot' : ''}`}>{requests.length}</span>}
              </button>
            </div>
          )}

          <div className="list">
            {searching ? (
              <>
                {foundChats.length > 0 && <div className="list-title">Chats</div>}
                {foundChats.map(chatRow)}
                {foundContacts.length > 0 && <div className="list-title">Contactos</div>}
                {foundContacts.map((k) => (
                  <button key={k.id} type="button" className="row" onClick={() => openWith(k.id)}>
                    <PeerAvatar id={k.id} name={k.display_name} path={k.avatar_path} size={44} showPresence={k.show_presence} lastSeenAt={k.last_seen_at} />
                    <span className="row-main">
                      <span className="row-name">{k.nickname || k.display_name}</span>
                      <span className="row-sub"><span>{k.nickname ? `${k.display_name} · ` : ''}@{k.username}</span></span>
                    </span>
                  </button>
                ))}
                {newPeople.length > 0 && <div className="list-title">Iniciar un chat nuevo</div>}
                {newPeople.map((p) => (
                  <button key={p.id} className="row" onClick={() => setViewing({ profile: p, fromSearch: true })}>
                    <PeerAvatar id={p.id} name={p.display_name} path={p.avatar_path} showPresence={p.show_presence} lastSeenAt={p.last_seen_at} />
                    <span className="row-main">
                      <span className="row-name">{p.display_name}</span>
                      <span className="row-sub"><span>@{p.username}</span></span>
                    </span>
                  </button>
                ))}
                {!foundChats.length && !foundContacts.length && !newPeople.length && (
                  <p className="empty-list">
                    No encontramos “{query.trim()}” en tus chats ni contactos.<br />
                    Para hablar con alguien nuevo, escribe su <b>@usuario exacto</b>.
                  </p>
                )}
                {(foundChats.length > 0 || foundContacts.length > 0) && !newPeople.length && (
                  <p className="list-note">¿Buscas a alguien nuevo? Escribe su @usuario exacto.</p>
                )}
              </>
            ) : tab === 'chats' ? (
              chats.length === 0 ? (
                <div className="empty-list">
                  <img src="/brand/simbolo-transparente.svg" alt="" />
                  <p><b>Aún no tienes chats.</b><br />Escribe el @usuario exacto de alguien para empezar.</p>
                </div>
              ) : chats.map(chatRow)
            ) : tab === 'solicitudes' ? (
              requests.length === 0 ? (
                <p className="empty-list"><b>No tienes solicitudes.</b><br />Cuando alguien que no está en tus contactos te escriba por primera vez, aparecerá aquí para que decidas si aceptas.</p>
              ) : (
                <>
                  <p className="list-note">Estas personas quieren escribirte. No sabrán si viste su mensaje hasta que aceptes.</p>
                  {requests.map(chatRow)}
                </>
              )
            ) : contacts === null ? (
              <p className="empty-list">Cargando…</p>
            ) : contacts.length === 0 ? (
              <p className="empty-list"><Users size={28} /><br /><b>Aún no tienes contactos.</b><br />Abre el perfil de alguien y toca “Añadir a contactos”. Puedes ponerle un apodo que solo tú ves.</p>
            ) : contacts.map((k) => (
              <div key={k.id} className="row contact-row">
                <button type="button" className="row-open" onClick={() => openWith(k.id)}>
                  <PeerAvatar id={k.id} name={k.display_name} path={k.avatar_path} size={44} showPresence={k.show_presence} lastSeenAt={k.last_seen_at} />
                  <span className="row-main">
                    <span className="row-name">{k.nickname || k.display_name}</span>
                    <span className="row-sub"><span>{k.nickname ? `${k.display_name} · ` : ''}@{k.username}</span></span>
                  </span>
                </button>
                <button
                  type="button" className="icon-btn" aria-label={`Editar apodo de ${k.display_name}`} title="Editar apodo"
                  onClick={() => setContactEdit({ person: k, nickname: k.nickname, isContact: true })}
                ><Pencil size={16} /></button>
              </div>
            ))}
          </div>

          {/* En el celular, las secciones van abajo como íconos (como en las apps de mensajería). */}
          {!searching && (
            <nav className="bottom-nav" aria-label="Secciones">
              <button type="button" aria-current={tab === 'chats'} onClick={() => setTab('chats')}>
                <span className="bn-icon"><MessageCircle size={22} />{chatsUnread > 0 && <b className="bn-badge">{chatsUnread > 99 ? '99+' : chatsUnread}</b>}</span>
                Chats
              </button>
              <button type="button" aria-current={tab === 'contactos'} onClick={() => setTab('contactos')}>
                <span className="bn-icon"><Users size={22} /></span>
                Contactos
              </button>
              <button type="button" aria-current={tab === 'solicitudes'} onClick={() => setTab('solicitudes')}>
                <span className="bn-icon"><Inbox size={22} />{requests.length > 0 && <b className={`bn-badge ${requestUnread ? '' : 'soft'}`}>{requests.length}</b>}</span>
                Solicitudes
              </button>
            </nav>
          )}
        </aside>

        {active ? (
          <Room
            key={active.id} me={me} conversation={active} conversations={conversations}
            onBack={() => setActive(null)} onError={notify} onNotice={notify}
            peerTyping={typing.has(active.id)} onTyping={(on) => sendTyping(active.id, on)}
            onShowProfile={() => showPeer(active.peer_id)}
            onChanged={refreshAll}
            onClosed={() => { setActive(null); refreshAll(); }}
            onEditContact={() => setContactEdit({
              person: { id: active.peer_id, display_name: active.peer_display_name, username: active.peer_username },
              nickname: active.peer_nickname, isContact: active.is_contact,
            })}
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
            nickname={contactOf(viewing.profile.id)?.nickname}
            action={viewing.fromSearch ? { label: 'Enviar mensaje', onClick: () => openWith(viewing.profile.id) } : undefined}
            secondary={{
              label: contactOf(viewing.profile.id) ? 'Editar apodo' : 'Añadir a contactos',
              onClick: () => setContactEdit({
                person: viewing.profile, nickname: contactOf(viewing.profile.id)?.nickname ?? '', isContact: Boolean(contactOf(viewing.profile.id)),
              }),
            }}
          />
        )}
        {contactEdit && (
          <ContactDialog
            {...contactEdit} onClose={() => setContactEdit(null)}
            onSaved={(text) => { setContactEdit(null); notify(text); refreshAll(); }}
          />
        )}
        {showBlocked && <BlockedDialog onClose={() => setShowBlocked(false)} onChanged={refreshAll} />}
        {showSettings && <SettingsDialog onClose={() => setShowSettings(false)} />}
        {toast && <div className="toast" role="status">{toast}</div>}
      </div>
    </PresenceProvider>
  );
}
