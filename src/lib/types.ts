/** Perfil público: lo que cualquier persona con sesión puede ver. */
export interface Profile {
  id: string;
  username: string;
  display_name: string;
  bio: string;
  avatar_path: string | null;
  banner_path: string | null;
  hobbies: string[];
  music_genres: string[];
  favorite_music: string;
  show_presence: boolean;
  last_seen_at: string | null;
  created_at: string;
}

export const PROFILE_COLUMNS =
  'id, username, display_name, bio, avatar_path, banner_path, hobbies, music_genres, favorite_music, show_presence, last_seen_at, created_at';

export interface ConversationItem {
  id: string;
  peer_id: string;
  peer_username: string;
  peer_display_name: string;
  peer_avatar_path: string | null;
  peer_show_presence: boolean;
  peer_last_seen_at: string | null;
  last_message_at: string | null;
  last_message_preview: string | null;
  last_sender_id: string | null;
  unread: number;
}

export interface Message {
  id: number;
  conversation_id: string;
  sender_id: string;
  body: string;
  reply_to: number | null;
  client_nonce: string;
  created_at: string;
}

/** Mensaje en pantalla: puede estar enviándose o haber fallado. */
export interface UiMessage extends Message {
  status: 'sent' | 'sending' | 'failed';
}
