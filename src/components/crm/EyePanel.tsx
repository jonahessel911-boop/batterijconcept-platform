"use client";

import { useEffect, useRef, useState } from "react";

type EyeTable = {
  title: string;
  columns: string[];
  rows: string[][];
};

type Step = {
  id: string;
  name: string;
  detail: string;
  done: boolean;
  tables: EyeTable[];
};

type ChatMsg = {
  id: string;
  role: "user" | "assistant";
  text: string;
  steps: Step[];
};

type EyeEvent =
  | { t: "status"; text: string }
  | { t: "text"; text: string }
  | {
      t: "tool";
      phase: "start" | "done";
      name: string;
      detail: string;
      tables?: EyeTable[];
    }
  | { t: "error"; text: string }
  | { t: "done" };

const VOORBEELDEN = [
  "Wat valt buiten de werkwijze of staat nog open?",
  "Zoek factuur 0176 en 0166. Bij welk project horen ze en wat is de status?",
];

function nid() {
  return Math.random().toString(36).slice(2, 10);
}

export function EyePanel() {
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [queue, setQueue] = useState<string | null>(null);
  const [sleutel, setSleutel] = useState<boolean | null>(null);
  const [model, setModel] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const messagesRef = useRef(messages);
  const busyRef = useRef(false);
  const queueRef = useRef<string | null>(null);
  messagesRef.current = messages;
  busyRef.current = busy;

  useEffect(() => {
    let stop = false;
    void fetch("/api/eye")
      .then(async (res) => {
        const data = (await res.json().catch(() => null)) as {
          geconfigureerd?: boolean;
          model?: string;
          error?: string;
        } | null;
        if (stop || !data) return;
        if (typeof data.geconfigureerd === "boolean") setSleutel(data.geconfigureerd);
        if (data.model) setModel(data.model);
      })
      .catch(() => {
        if (!stop) setSleutel(null);
      });
    return () => {
      stop = true;
    };
  }, []);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, status, busy]);

  function write(next: ChatMsg[]) {
    messagesRef.current = next;
    setMessages(next);
  }

  function patchAssistant(id: string, fn: (msg: ChatMsg) => ChatMsg) {
    write(messagesRef.current.map((m) => (m.id === id ? fn(m) : m)));
  }

  async function run(text: string) {
    const vraag = text.trim();
    if (!vraag) return;
    if (busyRef.current) {
      queueRef.current = vraag;
      setQueue(vraag);
      setDraft("");
      return;
    }

    const user: ChatMsg = { id: nid(), role: "user", text: vraag, steps: [] };
    const assistantId = nid();
    const assistant: ChatMsg = {
      id: assistantId,
      role: "assistant",
      text: "",
      steps: [],
    };
    const history = [...messagesRef.current, user]
      .filter((m) => m.text.trim())
      .slice(-16)
      .map((m) => ({ role: m.role, content: m.text }));

    write([...messagesRef.current, user, assistant]);
    setDraft("");
    busyRef.current = true;
    setBusy(true);
    setStatus("Claude leest de vraag");

    const ctrl = new AbortController();
    abortRef.current = ctrl;

    try {
      const res = await fetch("/api/eye", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: history }),
        signal: ctrl.signal,
      });
      const type = res.headers.get("content-type") || "";
      if (!res.ok || !type.includes("ndjson") || !res.body) {
        const data = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(data?.error || "Eye kon niet starten");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() || "";
        for (const line of lines) {
          if (!line.trim()) continue;
          let ev: EyeEvent;
          try {
            ev = JSON.parse(line) as EyeEvent;
          } catch {
            continue;
          }
          if (ev.t === "status") setStatus(ev.text);
          if (ev.t === "text") {
            setStatus("");
            patchAssistant(assistantId, (m) => ({ ...m, text: m.text + ev.text }));
          }
          if (ev.t === "tool" && ev.phase === "start") {
            setStatus("");
            patchAssistant(assistantId, (m) => {
              const last = m.steps[m.steps.length - 1];
              if (last && !last.done && last.name === ev.name) {
                return {
                  ...m,
                  steps: m.steps.map((s, i) =>
                    i === m.steps.length - 1 ? { ...s, detail: ev.detail } : s
                  ),
                };
              }
              return {
                ...m,
                steps: [
                  ...m.steps,
                  {
                    id: nid(),
                    name: ev.name,
                    detail: ev.detail,
                    done: false,
                    tables: [],
                  },
                ],
              };
            });
          }
          if (ev.t === "tool" && ev.phase === "done") {
            patchAssistant(assistantId, (m) => {
              const idx = [...m.steps]
                .reverse()
                .findIndex((s) => s.name === ev.name && !s.done);
              const tables = ev.tables || [];
              if (idx === -1) {
                return {
                  ...m,
                  steps: [
                    ...m.steps,
                    {
                      id: nid(),
                      name: ev.name,
                      detail: ev.detail,
                      done: true,
                      tables,
                    },
                  ],
                };
              }
              const at = m.steps.length - 1 - idx;
              return {
                ...m,
                steps: m.steps.map((s, i) =>
                  i === at ? { ...s, detail: ev.detail, done: true, tables } : s
                ),
              };
            });
          }
          if (ev.t === "error") {
            patchAssistant(assistantId, (m) => ({
              ...m,
              text: m.text
                ? `${m.text}\n\n${ev.text}`
                : ev.text,
            }));
          }
        }
      }
    } catch (e) {
      if (ctrl.signal.aborted) {
        patchAssistant(assistantId, (m) => ({
          ...m,
          text: m.text || "Gestopt.",
        }));
      } else {
        const message = e instanceof Error ? e.message : "Eye liep vast";
        patchAssistant(assistantId, (m) => ({
          ...m,
          text: m.text ? `${m.text}\n\n${message}` : message,
        }));
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
      busyRef.current = false;
      setStatus("");
      const next = queueRef.current;
      if (next) {
        queueRef.current = null;
        setQueue(null);
        void run(next);
      }
    }
  }

  function stop() {
    abortRef.current?.abort();
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-white text-ink">
      <div ref={scroller} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        <div className="flex min-h-full w-full min-w-0 flex-col px-5 py-5">
          {messages.length === 0 ? (
            <div className="flex flex-col">
              <h2 className="font-display text-2xl font-semibold tracking-tight text-ink">
                Wat valt buiten de operatie?
              </h2>
              <p className="mt-2 max-w-lg text-sm leading-relaxed text-muted">
                Eye leest orders, facturen en de werkwijze. Terwijl hij bezig
                is zie je wat hij opent.
              </p>
              {sleutel === false ? (
                <p className="mt-4 max-w-lg border border-[#C45A12]/30 bg-[#FFF0E6] px-4 py-3 text-sm leading-relaxed text-[#C45A12]">
                  De Claude-sleutel staat er nog niet in. Zet ANTHROPIC_API_KEY
                  in .env.local en herstart de server.
                </p>
              ) : null}
              <div className="mt-5 flex flex-col gap-2">
                {VOORBEELDEN.map((vraag) => (
                  <button
                    key={vraag}
                    type="button"
                    onClick={() => void run(vraag)}
                    className="border border-line bg-white px-4 py-3 text-left text-sm leading-relaxed text-ink hover:bg-wash"
                  >
                    {vraag}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-5 pb-4">
              {messages.map((msg) =>
                msg.role === "user" ? (
                  <div
                    key={msg.id}
                    className="ml-auto max-w-[85%] border border-line bg-wash px-4 py-3 text-sm leading-relaxed text-ink"
                  >
                    {msg.text}
                  </div>
                ) : (
                  <div key={msg.id} className="w-full min-w-0">
                    {msg.steps.length > 0 ? (
                      <div className="mb-3 space-y-2">
                        {msg.steps.map((step) => (
                          <div key={step.id}>
                            <p
                              className={
                                step.done
                                  ? "text-[13px] font-medium text-ink"
                                  : "text-[13px] font-medium text-[#C45A12]"
                              }
                            >
                              {step.done ? "Gelezen" : "Leest"} · {step.detail}
                            </p>
                            {(step.tables ?? []).map((table, ti) => (
                              <DataTable key={`${table.title}-${ti}`} table={table} />
                            ))}
                          </div>
                        ))}
                      </div>
                    ) : null}
                    {msg.text ? (
                      <Answer text={msg.text} />
                    ) : busy && msg.id === messages[messages.length - 1]?.id ? (
                      <p className="text-sm text-muted">
                        <span className="mr-2 inline-flex gap-1 align-middle">
                          <Dot />
                          <Dot delay="150ms" />
                          <Dot delay="300ms" />
                        </span>
                        {status || "Bezig"}
                      </p>
                    ) : null}
                  </div>
                )
              )}
            </div>
          )}
        </div>
      </div>

      <div className="shrink-0 border-t border-line bg-white px-5 py-3">
        <div className="w-full">
          {queue ? (
            <p className="mb-2 truncate text-xs text-muted">
              In de wachtrij: {queue}
            </p>
          ) : null}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run(draft);
            }}
            className="flex items-end gap-2 border border-line bg-white px-3 py-2"
          >
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void run(draft);
                }
              }}
              rows={1}
              placeholder="Vraag over een order, factuur of wat er blijft liggen"
              className="max-h-36 min-h-[40px] flex-1 resize-none bg-transparent py-2 text-sm text-ink outline-none placeholder:text-muted"
            />
            {busy ? (
              <button
                type="button"
                onClick={stop}
                className="mb-1 flex h-9 w-9 shrink-0 items-center justify-center bg-[#0a4727] text-white"
                aria-label="Stoppen"
                title="Stoppen"
              >
                <span className="block h-2.5 w-2.5 bg-white" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!draft.trim()}
                className="mb-1 flex h-9 w-9 shrink-0 items-center justify-center bg-[#0a4727] text-white disabled:bg-[#d7ddd9] disabled:text-[#8a938d]"
                aria-label="Versturen"
              >
                <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path d="M8 12V4M5 7l3-3 3 3" />
                </svg>
              </button>
            )}
          </form>
          <p className="mt-2 text-[11px] text-muted">
            Alleen lezen
            {model ? ` · ${model}` : ""}
            {sleutel === false ? " · sleutel ontbreekt" : ""}
          </p>
        </div>
      </div>
    </div>
  );
}

function korteCel(cell: string, eerste: boolean): string {
  if (!eerste) return cell;
  const kop = cell.split("·")[0]?.trim();
  return kop && kop.length >= 4 ? kop : cell;
}

function DataTable({ table }: { table: EyeTable }) {
  return (
    <div className="mt-2 max-w-full overflow-x-auto border border-line bg-white">
      {table.title ? (
        <p className="border-b border-line bg-wash px-3 py-1.5 text-xs font-semibold text-ink">
          {table.title}
        </p>
      ) : null}
      <table className="w-full border-collapse text-left text-[13px]">
        <thead>
          <tr className="text-[11px] uppercase tracking-wide text-muted">
            {table.columns.map((col, i) => (
              <th
                key={col}
                className={
                  i === 0
                    ? "px-3 py-1.5 font-medium"
                    : "px-3 py-1.5 text-right font-medium"
                }
              >
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, ri) => {
            const totaal = row[0] === "Totaal";
            return (
              <tr
                key={ri}
                className={
                  totaal
                    ? "border-t border-line font-semibold"
                    : "border-t border-line"
                }
              >
                {row.map((cell, ci) => (
                  <td
                    key={ci}
                    className={
                      ci === 0
                        ? "whitespace-nowrap px-3 py-1.5"
                        : "whitespace-nowrap px-3 py-1.5 text-right tabular-nums"
                    }
                  >
                    {korteCel(cell, ci === 0)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Answer({ text }: { text: string }) {
  const blocks = antwoordBlokken(text);
  return (
    <div className="min-w-0 space-y-2 text-sm leading-relaxed text-ink">
      {blocks.map((block, i) =>
        block.kind === "table" ? (
          <DataTable
            key={i}
            table={{ title: "", columns: block.columns, rows: block.rows }}
          />
        ) : (
          <p key={i} className="whitespace-pre-wrap">
            {inline(block.text)}
          </p>
        )
      )}
    </div>
  );
}

function inline(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? (
      <strong key={i} className="font-semibold">
        {part.slice(2, -2)}
      </strong>
    ) : (
      <span key={i}>{part}</span>
    )
  );
}

function antwoordBlokken(text: string): Array<
  | { kind: "text"; text: string }
  | { kind: "table"; columns: string[]; rows: string[][] }
> {
  const lines = text.split("\n");
  const out: Array<
    | { kind: "text"; text: string }
    | { kind: "table"; columns: string[]; rows: string[][] }
  > = [];
  let buf: string[] = [];
  const flush = () => {
    const value = buf.join("\n").trim();
    if (value) out.push({ kind: "text", text: value });
    buf = [];
  };
  let i = 0;
  while (i < lines.length) {
    const loose = looseRun(lines, i);
    if (loose) {
      flush();
      out.push({ kind: "table", columns: loose.columns, rows: loose.rows });
      i = loose.next;
      continue;
    }
    if (isPipe(lines[i]) && i + 1 < lines.length && isSep(lines[i + 1])) {
      flush();
      const columns = cells(lines[i]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && isPipe(lines[i]) && !isSep(lines[i])) {
        rows.push(cells(lines[i]));
        i += 1;
      }
      if (columns.length > 1 && rows.length > 0) {
        out.push({ kind: "table", columns, rows });
      }
      continue;
    }
    buf.push(lines[i]);
    i += 1;
  }
  flush();
  return out;
}

function looseRun(
  lines: string[],
  start: number
): { columns: string[]; rows: string[][]; next: number } | null {
  if (!isLooseRow(lines[start])) return null;
  let end = start + 1;
  while (end < lines.length && isLooseRow(lines[end])) end += 1;
  if (end - start < 2) return null;
  const parsed = lines.slice(start, end).map(cells);
  const width = parsed[0].length;
  if (width < 2 || parsed.some((row) => row.length !== width)) return null;
  return { columns: parsed[0], rows: parsed.slice(1), next: end };
}

function isLooseRow(line: string) {
  const value = line.trim();
  if (!value || value.length > 500) return false;
  if (value.startsWith("Bron:")) return false;
  return (value.match(/\|/g) || []).length >= 1 && !value.startsWith("|");
}

function isPipe(line: string) {
  const value = line.trim();
  return value.startsWith("|") && (value.match(/\|/g) || []).length >= 2;
}

function isSep(line: string) {
  return line.includes("-") && !/[a-zA-Z0-9]/.test(line) && line.includes("|");
}

function cells(line: string) {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function Dot({ delay = "0ms" }: { delay?: string }) {
  return (
    <span
      className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-[#0a4727]"
      style={{ animationDelay: delay }}
    />
  );
}
