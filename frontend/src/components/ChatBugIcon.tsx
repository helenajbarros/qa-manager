/**
 * Ícone do chat de ajuda: balão de conversa com um bichinho (bug) dentro.
 * Usa currentColor, então herda a cor do botão ou do texto onde for colocado.
 */
export default function ChatBugIcon({ size = 22, title }: { size?: number; title?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"
      role={title ? "img" : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      {title && <title>{title}</title>}
      {/* balão de conversa com a pontinha embaixo à esquerda */}
      <path d="M5 2h14a3 3 0 013 3v8a3 3 0 01-3 3h-7.5L7 20.5V16H5a3 3 0 01-3-3V5a3 3 0 013-3z"
        stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      {/* bug: cabeça, corpo, antenas e patas */}
      <circle cx="12" cy="5.4" r="1.25" fill="currentColor" />
      <ellipse cx="12" cy="9.7" rx="2.5" ry="3.1" fill="currentColor" />
      <path d="M11.4 4.6L10.5 3.6M12.6 4.6L13.5 3.6" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
      <path d="M9.6 8.4L7.9 7.7M9.5 9.8H7.6M9.6 11.2L7.9 12M14.4 8.4L16.1 7.7M14.5 9.8H16.4M14.4 11.2L16.1 12"
        stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
      <path d="M12 7.3V12.6" stroke="var(--accent, #2563EB)" strokeWidth="0.8" strokeLinecap="round" opacity="0.7" />
    </svg>
  );
}
