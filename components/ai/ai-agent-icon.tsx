import { clsx } from "clsx";

/** The AI agent icon. The PNG is used as a mask so it takes the surrounding text colour, like a lucide icon. */
export function AiAgentIcon({ size, className }: { size: number; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={clsx("inline-block bg-current", className)}
      style={{ width: size, height: size, mask: "url(/icons/ai-agent.png) center / contain no-repeat" }}
    />
  );
}
