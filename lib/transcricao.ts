import { createHash } from "node:crypto";
import EXEMPLOS from "./audios-exemplo.json";

export { EXEMPLOS };

// Abaixo do limite de 4,5 MB do corpo de requisição na Vercel, com folga para o multipart.
export const MAX_AUDIO = 4 * 1024 * 1024;

// Formato reconhecido pelos primeiros bytes; o tipo declarado pelo navegador não basta.
const FORMATOS: { ext: string; tipo: string; confere: (b: Uint8Array) => boolean }[] = [
  { ext: "wav", tipo: "audio/wav", confere: (b) => ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WAVE" },
  { ext: "ogg", tipo: "audio/ogg", confere: (b) => ascii(b, 0, 4) === "OggS" },
  { ext: "webm", tipo: "audio/webm", confere: (b) => b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3 },
  { ext: "mp3", tipo: "audio/mpeg", confere: (b) => ascii(b, 0, 3) === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) },
  { ext: "m4a", tipo: "audio/mp4", confere: (b) => ascii(b, 4, 8) === "ftyp" },
];
const ascii = (b: Uint8Array, de: number, ate: number) => String.fromCharCode(...b.subarray(de, ate));

export type Formato = (typeof FORMATOS)[number];

export function validarAudio(bytes: Uint8Array, tipoDeclarado: string): Formato | { erro: string } {
  if (bytes.length < 100) return { erro: "Áudio vazio ou curto demais." };
  if (bytes.length > MAX_AUDIO) return { erro: "Áudio grande demais (máximo de 4 MB, cerca de 2 minutos)." };
  if (tipoDeclarado && !/^(audio\/|video\/(webm|mp4)|application\/octet-stream)/.test(tipoDeclarado)) return { erro: "O arquivo enviado não é um áudio." };
  return FORMATOS.find((f) => f.confere(bytes)) ?? { erro: "Formato de áudio não suportado. Use WAV, MP3, M4A, OGG ou WEBM." };
}

// Modo demonstração: só os áudios de exemplo têm transcrição guardada.
export function transcricaoDeExemplo(bytes: Uint8Array): string | null {
  const hash = createHash("sha256").update(bytes).digest("hex");
  return EXEMPLOS.find((e) => e.sha256 === hash)?.transcricao ?? null;
}

export const transcricaoConfigurada = (env: Record<string, string | undefined> = process.env) => !!env.TRANSCRICAO_API_KEY;

// Endpoint compatível com /audio/transcriptions (OpenAI, Groq e outros): multipart com file e model, resposta { text }.
export async function transcrever(bytes: Uint8Array, formato: Formato, env: Record<string, string | undefined> = process.env, buscar: typeof fetch = fetch): Promise<string> {
  const corpo = new FormData();
  corpo.append("file", new Blob([bytes as Uint8Array<ArrayBuffer>], { type: formato.tipo }), `audio.${formato.ext}`);
  corpo.append("model", env.TRANSCRICAO_MODELO || "gpt-transcribe");
  if (env.TRANSCRICAO_IDIOMA) corpo.append("language", env.TRANSCRICAO_IDIOMA);
  const r = await buscar(env.TRANSCRICAO_URL || "https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.TRANSCRICAO_API_KEY}` },
    body: corpo,
    signal: AbortSignal.timeout(60_000),
  });
  if (!r.ok) throw new Error(`Transcrição ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const json = (await r.json().catch(() => null)) as { text?: unknown } | null;
  const texto = typeof json?.text === "string" ? json.text.trim() : "";
  if (!texto) throw new Error("Transcrição sem texto.");
  return texto.slice(0, 1000);
}
