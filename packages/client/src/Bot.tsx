// Small coloured initial used in lists. (The animated bots live in Sprite.tsx / Office.tsx.)
export function AgentDot({ color, name, size = 22 }: { color: string; name: string; size?: number }) {
  return (
    <span className="agent-dot" style={{ ['--c' as string]: color, width: size, height: size, fontSize: size * 0.48 }} title={name} aria-label={name}>
      {name.slice(0, 1)}
    </span>
  );
}
