import { useEffect, useRef, useState } from 'react';

// Selección propia de emojis por categoría (sin librerías externas).
const GROUPS: Array<{ icon: string; label: string; emojis: string }> = [
  { icon: '😊', label: 'Caras', emojis: '😀😃😄😁😆😅😂🤣🥲😊😇🙂😉😌😍🥰😘😗😋😛😜🤪😝🤗🤭🤫🤔🫡🤐🤨😐😑😶🙄😏😬😴🥱😷🤒🤕🥵🥶😵🤯🤠🥳😎🤓🧐😕😟🙁😮😯😲😳🥺🥹😦😨😰😥😢😭😱😖😣😞😓😩😫😤😡😠🤬😈💀🤡👻👽🤖😺😸😹😻😼😽🙀😿😾' },
  { icon: '👋', label: 'Gestos', emojis: '👋🤚🖐️✋🖖👌🤌🤏✌️🤞🫰🤟🤘🤙👈👉👆👇☝️👍👎✊👊🤛🤜👏🙌🫶👐🤲🤝🙏💪🫂👀💃🕺🙋🙆🙅🤷🤦' },
  { icon: '❤️', label: 'Corazones', emojis: '❤️🧡💛💚💙💜🤎🖤🤍💖💗💓💞💕💘💝💟❣️💔❤️‍🔥✨⭐🌟💫🔥💯💢💥💬💭🗯️' },
  { icon: '🎉', label: 'Celebrar', emojis: '🎉🎊🎈🎁🎂🍰🥂🍾🍕🍔🌮🍟🍿☕🧋🍦🍫🍩⚽🏀🎮🎧🎵🎬📸🏆🥇🎯🎨📚💻📱⏰' },
  { icon: '🌸', label: 'Naturaleza', emojis: '🌸🌹🌻🌷🌼🍀🌱🌴🌵🍁🍂🌙☀️⛅🌧️⛈️❄️🌈🌊🐶🐱🐭🐹🐰🦊🐻🐼🐨🐯🦁🐮🐷🐸🐵🐔🐧🐦🦋🐢🐬🦄' },
];

export default function EmojiPicker({ onPick, onClose }: { onPick: (emoji: string) => void; onClose: () => void }) {
  const [tab, setTab] = useState(0);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function outside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    function esc(e: KeyboardEvent) { if (e.key === 'Escape') onClose(); }
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', esc); };
  }, [onClose]);

  // Separa por "grafema" para no partir emojis compuestos (❤️‍🔥, ☝️…).
  const segmenter = new Intl.Segmenter('es', { granularity: 'grapheme' });
  const emojis = [...segmenter.segment(GROUPS[tab].emojis)].map((s) => s.segment);

  return (
    <div className="emoji-pop" ref={ref} role="dialog" aria-label="Emojis">
      <div className="emoji-tabs" role="tablist">
        {GROUPS.map((g, i) => (
          <button key={g.label} type="button" role="tab" aria-selected={i === tab} title={g.label} onClick={() => setTab(i)}>
            {g.icon}
          </button>
        ))}
      </div>
      <div className="emoji-grid">
        {emojis.map((e) => (
          <button key={e} type="button" onClick={() => onPick(e)} aria-label={e}>{e}</button>
        ))}
      </div>
    </div>
  );
}
