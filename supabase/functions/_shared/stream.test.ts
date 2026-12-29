import { afterEach, describe, expect, it, vi } from "vitest";
import { openRouterTextStreamWithFallback, streamHeaders, withStreaming } from "./stream";

// Pomijamy: wszystko, co wymaga globali Deno (np. Deno.serve w index.ts funkcji).
// stream.ts jest czystym TS, wiec importuje sie normalnie.

const enc = new TextEncoder();

function sseStream(chunks: string[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(c) {
      for (const ch of chunks) c.enqueue(enc.encode(ch));
      c.close();
    },
  });
}

const frame = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;

async function readAll(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const dec = new TextDecoder();
  let out = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    out += dec.decode(value, { stream: true });
  }
  return out;
}

const resp = (body: ReadableStream<Uint8Array> | null) => ({ body }) as unknown as Response;

afterEach(() => {
  vi.useRealTimers();
});

describe("withStreaming", () => {
  it("dodaje stream:true i nie mutuje wejscia", () => {
    const input = { model: "x" };
    expect(withStreaming(input)).toEqual({ model: "x", stream: true });
    expect(input).toEqual({ model: "x" });
  });
});

describe("streamHeaders", () => {
  it("laczy CORS z naglowkami tekstowymi i wylacza buforowanie", () => {
    const h = streamHeaders({ "Access-Control-Allow-Origin": "*" }) as Record<string, string>;
    expect(h["Access-Control-Allow-Origin"]).toBe("*");
    expect(h["Content-Type"]).toContain("text/plain");
    expect(h["Cache-Control"]).toBe("no-cache");
    expect(h["X-Accel-Buffering"]).toBe("no");
  });
});

describe("openRouterTextStreamWithFallback", () => {
  it("rzuca, gdy odpowiedz nie ma body", async () => {
    await expect(openRouterTextStreamWithFallback(resp(null), vi.fn())).rejects.toThrow();
  });

  it("przepuszcza kawalki tresci i konczy na [DONE]", async () => {
    const fallback = vi.fn();
    const s = await openRouterTextStreamWithFallback(
      resp(sseStream([frame("Czesc"), frame(" swiecie"), "data: [DONE]\n\n"])),
      fallback,
    );
    expect(await readAll(s)).toBe("Czesc swiecie");
    expect(fallback).not.toHaveBeenCalled();
  });

  it("skleja ramki podzielone w polowie linii", async () => {
    const full = frame("Ala") + frame(" ma kota");
    const mid = Math.floor(full.length / 3);
    const s = await openRouterTextStreamWithFallback(
      resp(sseStream([full.slice(0, mid), full.slice(mid, mid * 2), full.slice(mid * 2)])),
      vi.fn(),
    );
    expect(await readAll(s)).toBe("Ala ma kota");
  });

  it("pomija komentarze keep-alive, niepelny JSON i puste delty", async () => {
    const s = await openRouterTextStreamWithFallback(
      resp(
        sseStream([
          ": OPENROUTER PROCESSING\n\n",
          "data: {zepsute\n\n",
          frame(""),
          'data: {"choices":[{"delta":{"role":"assistant"}}]}\n\n',
          frame("tresc"),
        ]),
      ),
      vi.fn(),
    );
    expect(await readAll(s)).toBe("tresc");
  });

  it("pusty strumien -> wola fallback i oddaje jego tekst", async () => {
    const fallback = vi.fn().mockResolvedValue("z fallbacku");
    const s = await openRouterTextStreamWithFallback(resp(sseStream([])), fallback);
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(await readAll(s)).toBe("z fallbacku");
  });

  it("strumien z samym [DONE] -> fallback", async () => {
    const fallback = vi.fn().mockResolvedValue("fb");
    const s = await openRouterTextStreamWithFallback(resp(sseStream(["data: [DONE]\n\n"])), fallback);
    expect(await readAll(s)).toBe("fb");
    expect(fallback).toHaveBeenCalledTimes(1);
  });

  it("blad fallbacku propaguje sie do wywolujacego", async () => {
    const fallback = vi.fn().mockRejectedValue(new Error("fb nie dziala"));
    await expect(openRouterTextStreamWithFallback(resp(sseStream([])), fallback)).rejects.toThrow("fb nie dziala");
  });

  it("brak pierwszego kawalka w 15 s (same keep-alive) -> fallback", async () => {
    vi.useFakeTimers();
    let ctrl!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        ctrl = c;
      },
    });
    const fallback = vi.fn().mockResolvedValue("po timeoucie");
    const p = openRouterTextStreamWithFallback(resp(body), fallback);
    ctrl.enqueue(enc.encode(": keep-alive\n"));
    await vi.advanceTimersByTimeAsync(16_000);
    const s = await p;
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(await readAll(s)).toBe("po timeoucie");
  });

  it("blad odczytu po pierwszym kawalku przerywa strumien bledem", async () => {
    let n = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        if (n++ === 0) c.enqueue(enc.encode(frame("start")));
        else c.error(new Error("zerwane"));
      },
    });
    const s = await openRouterTextStreamWithFallback(resp(body), vi.fn());
    await expect(readAll(s)).rejects.toThrow("zerwane");
  });
});
