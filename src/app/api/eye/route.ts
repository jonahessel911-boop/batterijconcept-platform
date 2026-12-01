import { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { COOKIE_NAME, verifySessionToken } from "@/lib/auth-session";
import { isAdminAdviseur, isAdminEmail } from "@/lib/admin-adviseur";
import { EYE_SYSTEM } from "@/lib/eye-system";
import { EYE_TOOLS, eyeLeesRegel, runEyeTool } from "@/lib/eye-tools";

export const runtime = "nodejs";
export const maxDuration = 120;

const MODEL = process.env.ANTHROPIC_MODEL?.trim() || "claude-opus-5-5";
const FALLBACK_MODEL = "claude-sonnet-4-5";

type ClientMessage = { role: "user" | "assistant"; content: string };

type TextBlock = { type: "text"; text: string };
type ToolUseBlock = {
  type: "tool_use";
  id: string;
  name: string;
  input: Record<string, unknown>;
};
type ThinkingBlock = {
  type: "thinking";
  thinking: string;
  signature: string;
};
type ContentBlock = TextBlock | ToolUseBlock | ThinkingBlock | Record<string, unknown>;

type HistoryMessage = {
  role: "user" | "assistant";
  content: string | ContentBlock[] | unknown[];
};

async function requireEye() {
  const jar = await cookies();
  const raw = await verifySessionToken(jar.get(COOKIE_NAME)?.value);
  if (!raw) return { error: "Niet ingelogd", status: 401 as const };
  const { resolveLiveSession } = await import("@/lib/auth-require-admin");
  const session = await resolveLiveSession(raw);
  const mag =
    session.rol === "admin" ||
    session.rol === "backoffice" ||
    isAdminEmail(session.email) ||
    isAdminAdviseur({ naam: session.naam, email: session.email });
  if (!mag) {
    return {
      error: `Geen toegang (rol: ${session.rol})`,
      status: 403 as const,
    };
  }
  return { session };
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export async function GET() {
  const auth = await requireEye();
  if ("error" in auth) return json({ error: auth.error }, auth.status);
  return json({
    geconfigureerd: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
    model: MODEL,
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireEye();
  if ("error" in auth) return json({ error: auth.error }, auth.status);

  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) {
    return json(
      {
        error:
          "ANTHROPIC_API_KEY ontbreekt. Zet de sleutel in .env.local en herstart de server.",
      },
      503
    );
  }

  let body: { messages?: ClientMessage[] } = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: "Ongeldige vraag" }, 400);
  }

  const incoming = Array.isArray(body.messages) ? body.messages : [];
  const history: HistoryMessage[] = incoming
    .filter(
      (m) =>
        m &&
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string" &&
        m.content.trim()
    )
    .slice(-16)
    .map((m) => ({
      role: m.role,
      content: m.content.trim().slice(0, 8000),
    }));

  if (!history.some((m) => m.role === "user")) {
    return json({ error: "Geen vraag" }, 400);
  }
  prefixVandaag(history);

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: unknown) => {
        try {
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        } catch {
          /* client weg */
        }
      };
      try {
        await runLoop(key, history, send, req.signal);
        send({ t: "done" });
      } catch (e) {
        if (req.signal.aborted) return;
        const message = e instanceof Error ? e.message : "Eye liep vast";
        send({ t: "error", text: message });
        send({ t: "done" });
      } finally {
        try {
          controller.close();
        } catch {
          /* al dicht */
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function prefixVandaag(history: HistoryMessage[]) {
  const vandaag = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Amsterdam",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const message = history[i];
    if (message.role !== "user" || typeof message.content !== "string") continue;
    if (!message.content.startsWith("Vandaag:")) {
      message.content = `Vandaag: ${vandaag}\n${message.content}`;
    }
    return;
  }
}

async function runLoop(
  key: string,
  history: HistoryMessage[],
  send: (event: unknown) => void,
  signal: AbortSignal
) {
  for (let round = 0; round < 8; round += 1) {
    if (signal.aborted) return;
    send({
      t: "status",
      text: round === 0 ? "Claude leest de vraag" : "Claude kijkt verder",
    });
    const blocks = await streamClaude(key, history, send, signal);
    const tools = blocks.filter((b): b is ToolUseBlock => b.type === "tool_use");
    if (tools.length === 0) return;

    const results: unknown[] = [];
    for (const tool of tools) {
      if (signal.aborted) return;
      const regel = eyeLeesRegel(tool.name, tool.input);
      send({ t: "tool", phase: "start", name: tool.name, detail: regel });
      const out = await runEyeTool(tool.name, tool.input);
      send({
        t: "tool",
        phase: "done",
        name: tool.name,
        detail: out.summary,
        tables: out.tables ?? [],
      });
      results.push({
        type: "tool_result",
        tool_use_id: tool.id,
        content: JSON.stringify(out.data).slice(0, 14000),
      });
    }

    history.push({ role: "assistant", content: blocks });
    history.push({ role: "user", content: results });
  }
  send({
    t: "error",
    text: "Eye stopte na acht leesrondes. Stel de vraag kleiner.",
  });
}

type StreamOpts = { model: string; thinking: boolean };

async function streamClaude(
  key: string,
  messages: HistoryMessage[],
  send: (event: unknown) => void,
  signal: AbortSignal
): Promise<ContentBlock[]> {
  try {
    return await streamOnce(key, messages, send, signal, {
      model: MODEL,
      thinking: true,
    });
  } catch (e) {
    if (signal.aborted) throw e;
    const msg = e instanceof Error ? e.message : String(e);
    if (/thinking|output_config|effort|adaptive/i.test(msg)) {
      send({ t: "status", text: "Denken uitzetten, opnieuw proberen" });
      return streamOnce(key, messages, send, signal, {
        model: MODEL,
        thinking: false,
      });
    }
    if (/model/i.test(msg) && MODEL !== FALLBACK_MODEL) {
      send({ t: "status", text: "Model niet beschikbaar, eenvoudiger model" });
      return streamOnce(key, messages, send, signal, {
        model: FALLBACK_MODEL,
        thinking: false,
      });
    }
    throw e;
  }
}

async function streamOnce(
  key: string,
  messages: HistoryMessage[],
  send: (event: unknown) => void,
  signal: AbortSignal,
  opts: StreamOpts
): Promise<ContentBlock[]> {
  const body: Record<string, unknown> = {
    model: opts.model,
    max_tokens: opts.thinking ? 16000 : 4000,
    system: [
      {
        type: "text",
        text: EYE_SYSTEM,
        cache_control: { type: "ephemeral" },
      },
    ],
    tools: EYE_TOOLS,
    tool_choice: { type: "auto" },
    messages,
    stream: true,
  };
  if (opts.thinking) {
    body.thinking = { type: "adaptive" };
    body.output_config = { effort: "high" };
  }

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    signal,
    headers: {
      "content-type": "application/json",
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
      "anthropic-beta": "prompt-caching-2024-07-31",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok || !res.body) {
    const raw = await res.text().catch(() => "");
    let message = `Claude antwoordde met ${res.status}`;
    try {
      const parsed = JSON.parse(raw) as {
        error?: { message?: string };
      };
      if (parsed.error?.message) message = parsed.error.message;
    } catch {
      if (raw.trim()) message = raw.trim().slice(0, 400);
    }
    throw new Error(message);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  const blocks: ContentBlock[] = [];
  let stopReason = "";
  let current:
    | { type: "text"; text: string }
    | { type: "tool_use"; id: string; name: string; input_json: string }
    | { type: "thinking"; thinking: string; signature: string }
    | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() || "";
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      let ev: {
        type?: string;
        content_block?: {
          type?: string;
          id?: string;
          name?: string;
          text?: string;
          data?: string;
        };
        delta?: {
          type?: string;
          text?: string;
          partial_json?: string;
          thinking?: string;
          signature?: string;
          stop_reason?: string | null;
        };
        error?: { message?: string };
      };
      try {
        ev = JSON.parse(data);
      } catch {
        continue;
      }
      if (ev.type === "error") {
        throw new Error(ev.error?.message || "Claude-fout");
      }
      if (ev.type === "message_delta" && ev.delta?.stop_reason) {
        stopReason = ev.delta.stop_reason;
      }
      if (ev.type === "content_block_start" && ev.content_block) {
        if (ev.content_block.type === "text") {
          current = { type: "text", text: ev.content_block.text || "" };
        } else if (ev.content_block.type === "thinking") {
          current = { type: "thinking", thinking: "", signature: "" };
          send({ t: "status", text: "Eye denkt na" });
        } else if (ev.content_block.type === "redacted_thinking") {
          blocks.push(ev.content_block as ContentBlock);
          current = null;
        } else if (ev.content_block.type === "tool_use") {
          current = {
            type: "tool_use",
            id: ev.content_block.id || "",
            name: ev.content_block.name || "",
            input_json: "",
          };
          send({
            t: "status",
            text: eyeLeesRegel(current.name, {}),
          });
        }
      } else if (ev.type === "content_block_delta" && current) {
        if (ev.delta?.type === "text_delta" && current.type === "text") {
          current.text += ev.delta.text || "";
          if (ev.delta.text) send({ t: "text", text: ev.delta.text });
        } else if (
          ev.delta?.type === "thinking_delta" &&
          current.type === "thinking"
        ) {
          current.thinking += ev.delta.thinking || "";
        } else if (
          ev.delta?.type === "signature_delta" &&
          current.type === "thinking"
        ) {
          current.signature += ev.delta.signature || "";
        } else if (
          ev.delta?.type === "input_json_delta" &&
          current.type === "tool_use"
        ) {
          current.input_json += ev.delta.partial_json || "";
        }
      } else if (ev.type === "content_block_stop" && current) {
        if (current.type === "text") {
          blocks.push({ type: "text", text: current.text });
        } else if (current.type === "thinking") {
          blocks.push({
            type: "thinking",
            thinking: current.thinking,
            signature: current.signature,
          });
        } else {
          let input: Record<string, unknown> = {};
          try {
            const parsed = JSON.parse(current.input_json || "{}") as unknown;
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
              input = parsed as Record<string, unknown>;
            }
          } catch {
            input = {};
          }
          blocks.push({
            type: "tool_use",
            id: current.id,
            name: current.name,
            input,
          });
          send({
            t: "status",
            text: eyeLeesRegel(current.name, input),
          });
        }
        current = null;
      }
    }
  }

  if (stopReason === "refusal") {
    throw new Error("Eye weigerde deze vraag.");
  }

  return blocks;
}
