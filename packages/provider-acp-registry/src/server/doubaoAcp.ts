import type { AcpAdapterFlavor } from "@t3tools/provider-acp/server/adapter";
import type { AcpRegistrySettings } from "../settings.ts";

const BINARY_NAME = /^(?:doubao|dola)(?:\.(?:exe|cmd|bat))?$/i;
const ARG_BINARY_NAME = /^(?:doubao|dola)\.(?:exe|cmd|bat)$/i;
const BARE_LABEL = /^(?:Write file|Edit file|File operation)$/;

const baseName = (value: string) =>
  (value.trim().replace(/^["']+|["']+$/g, "").split(/[\\/]/).pop() ?? "");

export const isDoubaoAcpAgent = (
  settings: Pick<AcpRegistrySettings, "source" | "agentId" | "commandPath" | "commandArgs">,
): boolean => {
  const agentId = settings.source === "local" ? "" : settings.agentId.trim().toLowerCase();
  if (agentId === "doubao" || agentId === "doubao-cli" || agentId === "dola") return true;
  if (BINARY_NAME.test(baseName(settings.commandPath))) return true;
  return settings.commandArgs.some((arg) => ARG_BINARY_NAME.test(baseName(arg)));
};

const isBarePreviewLabel = (text: string): boolean => BARE_LABEL.test(text.trim());

const isPreviewBodyText = (text: string): boolean => {
  const bare = text.trim();
  if (!bare) return false;
  const lead = text.trimStart();
  if (/^--- [^\n]+\r?\n\+\+\+ [^\n]+/.test(lead)) return true;
  if (/^(?:(?:Write|Edit) file|File operation)\r?\n--- [^\n]+\r?\n\+\+\+ [^\n]+/.test(bare)) return true;
  return /^(?:Write|Edit) file ([^\r\n]+)\r?\n\1(?=\r?\n|$)/.test(text);
};

export const isDoubaoPseudoThoughtText = (text: string): boolean =>
  typeof text === "string" && (isBarePreviewLabel(text) || isPreviewBodyText(text));

export const makeDoubaoPseudoThoughtFilter = (): NonNullable<
  AcpAdapterFlavor["ignoreSessionUpdate"]
> => {
  const candidates = new Set<string>();
  const confirmed = new Set<string>();
  const remember = (set: Set<string>, key: string) => {
    set.delete(key);
    set.add(key);
    if (set.size > 4096) {
      const oldest = set.values().next().value;
      if (oldest !== undefined) set.delete(oldest);
    }
  };

  return (notification) => {
    const update = notification?.update;
    if (
      !update ||
      update.sessionUpdate !== "agent_thought_chunk" ||
      update.content?.type !== "text" ||
      typeof update.content.text !== "string"
    ) {
      return false;
    }
    const { text } = update.content;
    const id = typeof update.messageId === "string" && update.messageId ? update.messageId : null;
    const sessionId = typeof notification.sessionId === "string" ? notification.sessionId : "";
    if (id !== null) {
      const key = `${sessionId}\u0000${id}`;
      if (confirmed.has(key)) return true;
      if (candidates.has(key)) {
        const revisionSnapshot = /\/\d+$/.test(id) && /^(?:Write|Edit) file [^\r\n]+\r?\n/.test(text);
        if (isPreviewBodyText(text) || revisionSnapshot) {
          candidates.delete(key);
          remember(confirmed, key);
          return true;
        }
        candidates.delete(key);
        return false;
      }
      if (isPreviewBodyText(text)) {
        remember(confirmed, key);
        return true;
      }
      if (/\/\d+$/.test(id) && /^(?:Write|Edit) file [^\r\n]+\r?\n/.test(text)) {
        remember(confirmed, key);
        return true;
      }
      if (isBarePreviewLabel(text)) {
        remember(candidates, key);
        return true;
      }
      return false;
    }
    return isPreviewBodyText(text);
  };
};
