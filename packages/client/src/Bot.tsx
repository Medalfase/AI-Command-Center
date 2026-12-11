// Little animated agent avatar. Its pose comes only from the agent's presence in
// the journal (agent.activity events) and the global paused flag; nothing here
// animates on a timer of its own beyond idle breathing.
import type { AgentActivity } from '@acc/shared';

export function Bot({ color, activity, paused, size = 72, label }: {
  color: string; activity: AgentActivity; paused?: boolean; size?: number; label?: string;
}) {
  const state = paused ? 'paused' : activity;
  return (
    <svg
      className="bot" data-activity={state} width={size} height={size} viewBox="0 0 80 80"
      style={{ ['--c' as string]: color }} role="img" aria-label={label ?? `Agent is ${state}`}
    >
      <ellipse className="bot-shadow" cx="40" cy="74" rx="18" ry="3" />
      <g className="bot-body">
        <g className="bot-antenna">
          <path d="M40 14V6" />
          <circle cx="40" cy="5" r="3.2" className="bot-tip" />
        </g>
        <rect x="16" y="14" width="48" height="32" rx="13" className="bot-head" />
        <rect x="22" y="21" width="36" height="17" rx="8.5" className="bot-visor" />
        <g className="bot-eyes">
          <rect x="29" y="25.5" width="6" height="8" rx="3" className="bot-eye" />
          <rect x="45" y="25.5" width="6" height="8" rx="3" className="bot-eye" />
        </g>
        <g className="bot-xeyes">
          <path d="M29 26l6 7M35 26l-6 7M45 26l6 7M51 26l-6 7" />
        </g>
        <rect x="27" y="49" width="26" height="18" rx="7" className="bot-torso" />
        <circle cx="40" cy="58" r="3" className="bot-core" />
        <rect x="18" y="51" width="7" height="12" rx="3.5" className="bot-arm bot-arm-l" />
        <rect x="55" y="51" width="7" height="12" rx="3.5" className="bot-arm bot-arm-r" />
      </g>
      {/* activity props */}
      <g className="prop prop-laptop"><rect x="22" y="62" width="36" height="12" rx="2" /><rect x="25" y="64" width="30" height="7" rx="1" className="screen" /></g>
      <g className="prop prop-lens"><circle cx="62" cy="30" r="7" /><path d="M67 35l6 6" /></g>
      <g className="prop prop-check"><rect x="58" y="44" width="16" height="20" rx="3" /><path d="M62 54l3 3 5-6" /></g>
      <g className="prop prop-pen"><path d="M60 64l12-12 3 3-12 12h-3z" /></g>
      <g className="prop prop-nodes"><circle cx="66" cy="20" r="3" /><circle cx="74" cy="30" r="3" /><circle cx="64" cy="36" r="3" /><path d="M66 20l8 10-10 6z" /></g>
      <g className="prop prop-dots"><circle cx="60" cy="10" r="2.5" /><circle cx="67" cy="10" r="2.5" /><circle cx="74" cy="10" r="2.5" /></g>
      <g className="prop prop-alert"><circle cx="66" cy="12" r="8" /><path d="M66 7v6M66 16v.5" /></g>
      <g className="prop prop-pause"><circle cx="66" cy="12" r="8" /><path d="M63.5 8.5v7M68.5 8.5v7" /></g>
    </svg>
  );
}

export function AgentDot({ color, name, size = 22 }: { color: string; name: string; size?: number }) {
  return (
    <span className="agent-dot" style={{ ['--c' as string]: color, width: size, height: size, fontSize: size * 0.48 }} title={name} aria-label={name}>
      {name.slice(0, 1)}
    </span>
  );
}
