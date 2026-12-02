export interface Profile {
  id: string;
  username: string;
  display_name: string;
  bio: string;
  avatar_path: string | null;
}

export interface PersonResult {
  id: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
}

export interface ConversationItem {
  id: string;
  peer_id: string;
  peer_username: string;
  peer_display_name: string;
  peer_avatar_path: string | null;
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
