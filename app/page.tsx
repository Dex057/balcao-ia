"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import EXEMPLOS from "@/lib/audios-exemplo.json";
import type { VisaoPedido } from "@/lib/store";

type Modo = "ia" | "regras" | "regras-apos-falha";
type Resultado = { resposta: string; modo: Modo; pedido?: VisaoPedido; transcricao?: string } | { erro: string };
type Estado = { pedidos: VisaoPedido[]; provedor: string | null; transcricaoReal: boolean };

const MENSAGENS = [
  "Oi, aqui é do Bar do Tião. Manda 3 fardos de refrigerante e 2 de água, por favor.",
  "Bom dia! Empório Dona Lurdes. Preciso de 6 cafés, uma dúzia de macarrão e 4 detergentes.",
  "Manda arroz e feijão pra cá",
];
const PERGUNTAS = ["Quanto vendi essa semana?", "Qual produto mais saiu este mês?", "Qual cliente mais comprou no mês passado?", "Tem pedido pendente?"];
const ROTULO_MODO: Record<Modo, string> = { ia: "Respondido pela IA", regras: "Modo demonstração (regras)", "regras-apos-falha": "A IA não respondeu; regras assumiram" };

async function enviar(url: string, corpo: BodyInit, json = true): Promise<Resultado> {
  try {
    const r = await fetch(url, { method: "POST", body: corpo, headers: json ? { "Content-Type": "application/json" } : undefined });
    return await r.json();
  } catch {
    return { erro: "Sem conexão com o servidor. Tente de novo." };
  }
}

function Icone({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
const ICONE = {
  enviar: "M5 12h14M13 6l6 6-6 6",
  mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3",
  parar: "M7 7h10v10H7z",
  ok: "M5 12l5 5 9-10",
  nao: "M6 6l12 12M18 6L6 18",
};

function Resposta({ r }: { r: Resultado | null }) {
  if (!r) return null;
  if ("erro" in r) return <p className="aviso erro" role="alert">{r.erro}</p>;
  return (
    <div className="resposta" aria-live="polite">
      {r.transcricao && (
        <p className="transcricao">
          <span>Transcrição</span>“{r.transcricao}”
        </p>
      )}
      <p className="fala">{r.resposta}</p>
      <p className={`modo modo-${r.modo}`}>{ROTULO_MODO[r.modo]}</p>
      {r.pedido && <p className="registrado">Pedido registrado como <strong>pendente</strong>. Aprove ou recuse no painel.</p>}
    </div>
  );
}

function AbaMensagem({ aoRegistrar }: { aoRegistrar: () => void }) {
  const [texto, setTexto] = useState("");
  const [remetente, setRemetente] = useState("");
  const [r, setR] = useState<Resultado | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function submeter(e: React.FormEvent) {
    e.preventDefault();
    if (!texto.trim() || ocupado) return;
    setOcupado(true);
    const res = await enviar("/api/mensagem", JSON.stringify({ texto, remetente: remetente || undefined }));
    setR(res);
    setOcupado(false);
    if ("pedido" in res && res.pedido) aoRegistrar();
  }

  return (
    <form onSubmit={submeter} className="aba">
      <p className="explica">Cole a mensagem que chegou do cliente. O agente identifica cliente, produtos e quantidades e registra o pedido como pendente.</p>
      <label htmlFor="msg">Mensagem do cliente</label>
      <textarea id="msg" value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={1000} rows={4} placeholder="Ex.: Aqui é do Bar do Tião, manda 3 fardos de refrigerante" />
      <div className="exemplos" aria-label="Exemplos de mensagem">
        {MENSAGENS.map((m) => (
          <button type="button" key={m} className="chip" onClick={() => setTexto(m)}>
            {m.length > 44 ? m.slice(0, 44) + "…" : m}
          </button>
        ))}
      </div>
      <div className="linha">
        <div className="campo">
          <label htmlFor="rem">Telefone do remetente <span className="opcional">(opcional)</span></label>
          <input id="rem" value={remetente} onChange={(e) => setRemetente(e.target.value)} maxLength={30} inputMode="tel" placeholder="11 95555-0104" />
        </div>
        <button className="primario" disabled={ocupado || !texto.trim()}>
          {ocupado ? "Registrando…" : "Registrar pedido"} <Icone d={ICONE.enviar} />
        </button>
      </div>
      <Resposta r={r} />
    </form>
  );
}

function AbaPergunta() {
  const [pergunta, setPergunta] = useState("");
  const [historico, setHistorico] = useState<{ p: string; r: Resultado }[]>([]);
  const [ocupado, setOcupado] = useState(false);

  async function perguntar(p: string) {
    if (!p.trim() || ocupado) return;
    setOcupado(true);
    const r = await enviar("/api/pergunta", JSON.stringify({ pergunta: p }));
    setHistorico((h) => [{ p, r }, ...h].slice(0, 10));
    setPergunta("");
    setOcupado(false);
  }

  return (
    <div className="aba">
      <p className="explica">Pergunte em linguagem natural. O agente consulta as vendas aprovadas por ferramentas (as mesmas expostas pelo servidor MCP).</p>
      <form
        className="linha"
        onSubmit={(e) => {
          e.preventDefault();
          perguntar(pergunta);
        }}
      >
        <div className="campo">
          <label htmlFor="perg">Sua pergunta</label>
          <input id="perg" value={pergunta} onChange={(e) => setPergunta(e.target.value)} maxLength={500} placeholder="Quanto vendi essa semana?" />
        </div>
        <button className="primario" disabled={ocupado || !pergunta.trim()}>
          {ocupado ? "Consultando…" : "Perguntar"} <Icone d={ICONE.enviar} />
        </button>
      </form>
      <div className="exemplos" aria-label="Exemplos de pergunta">
        {PERGUNTAS.map((p) => (
          <button type="button" key={p} className="chip" onClick={() => perguntar(p)} disabled={ocupado}>
            {p}
          </button>
        ))}
      </div>
      <ol className="conversa">
        {historico.map((h, i) => (
          <li key={historico.length - i}>
            <p className="pergunta">{h.p}</p>
            <Resposta r={h.r} />
          </li>
        ))}
      </ol>
    </div>
  );
}

function AbaAudio({ aoRegistrar, transcricaoReal }: { aoRegistrar: () => void; transcricaoReal: boolean }) {
  const [r, setR] = useState<Resultado | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [gravando, setGravando] = useState(false);
  const gravador = useRef<MediaRecorder | null>(null);

  async function mandar(blob: Blob, nome: string) {
    setOcupado(true);
    setR(null);
    const form = new FormData();
    form.append("audio", blob, nome);
    const res = await enviar("/api/audio", form, false);
    setR(res);
    setOcupado(false);
    if ("pedido" in res && res.pedido) aoRegistrar();
  }

  async function exemplo(arquivo: string) {
    const blob = await (await fetch(`/audios/${arquivo}`)).blob();
    mandar(blob, arquivo);
  }

  async function alternarGravacao() {
    if (gravando) return gravador.current?.stop();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const partes: Blob[] = [];
      rec.ondataavailable = (e) => partes.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setGravando(false);
        mandar(new Blob(partes, { type: rec.mimeType }), "gravacao");
      };
      rec.start();
      gravador.current = rec;
      setGravando(true);
      setTimeout(() => rec.state === "recording" && rec.stop(), 60_000); // no máximo 1 minuto
    } catch {
      setR({ erro: "Não foi possível acessar o microfone. Verifique a permissão do navegador." });
    }
  }

  return (
    <div className="aba">
      <p className="explica">
        O áudio é transcrito e segue o mesmo fluxo da mensagem.{" "}
        {transcricaoReal ? "A transcrição real está ativa." : "No modo demonstração, só os três áudios de exemplo têm transcrição."}
      </p>
      <ul className="audios">
        {EXEMPLOS.map((e) => (
          <li key={e.arquivo}>
            <div>
              <strong>{e.titulo}</strong>
              <audio controls preload="none" src={`/audios/${e.arquivo}`} />
            </div>
            <button className="secundario" onClick={() => exemplo(e.arquivo)} disabled={ocupado}>
              Enviar este áudio
            </button>
          </li>
        ))}
      </ul>
      <div className="linha gravar">
        <button className={gravando ? "perigo" : "secundario"} onClick={alternarGravacao} disabled={ocupado} aria-pressed={gravando}>
          <Icone d={gravando ? ICONE.parar : ICONE.mic} /> {gravando ? "Parar e enviar" : "Gravar áudio"}
        </button>
        <label className="arquivo">
          Enviar arquivo
          <input type="file" accept="audio/*" disabled={ocupado} onChange={(e) => e.target.files?.[0] && mandar(e.target.files[0], e.target.files[0].name)} />
        </label>
        <span className="opcional">até 4 MB</span>
      </div>
      {ocupado && <p className="aviso">Transcrevendo e registrando…</p>}
      <Resposta r={r} />
    </div>
  );
}

const hora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const STATUS = { pendente: "Pendente", aprovado: "Aprovado", recusado: "Recusado" };

function Painel({ pedidos, aoDecidir }: { pedidos: VisaoPedido[]; aoDecidir: () => void }) {
  const [erro, setErro] = useState("");
  const [decidindo, setDecidindo] = useState("");
  const pendentes = pedidos.filter((p) => p.status === "pendente");
  const decididos = pedidos.filter((p) => p.status !== "pendente");

  async function decidir(id: string, acao: "aprovar" | "recusar") {
    setDecidindo(id);
    const r = await enviar("/api/pedidos", JSON.stringify({ id, acao }));
    setErro("erro" in r ? r.erro : "");
    setDecidindo("");
    aoDecidir();
  }

  const cartao = (p: VisaoPedido) => (
    <li key={p.id} className={`pedido status-${p.status}`}>
      <header>
        <strong>{p.cliente}</strong>
        <span className="carimbo">{STATUS[p.status]}</span>
      </header>
      <table>
        <tbody>
          {p.itens.map((i) => (
            <tr key={i.produto}>
              <td className="qtd">{i.quantidade}×</td>
              <td>{i.produto}</td>
              <td className="valor">{i.subtotal}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td />
            <td>Total</td>
            <td className="valor">{p.total}</td>
          </tr>
        </tfoot>
      </table>
      <p className="origem">
        {p.origem === "audio" ? "Áudio" : "Mensagem"} · {hora(p.criadoEm)}
      </p>
      {p.status === "pendente" && (
        <div className="acoes">
          <button className="aprovar" onClick={() => decidir(p.id, "aprovar")} disabled={decidindo === p.id}>
            <Icone d={ICONE.ok} /> Aprovar
          </button>
          <button className="recusar" onClick={() => decidir(p.id, "recusar")} disabled={decidindo === p.id}>
            <Icone d={ICONE.nao} /> Recusar
          </button>
        </div>
      )}
    </li>
  );

  return (
    <section className="painel" aria-labelledby="titulo-painel">
      <h2 id="titulo-painel">
        Pedidos para aprovar <span className="contagem">{pendentes.length}</span>
      </h2>
      <p className="explica">Só depois de aprovado o pedido conta como venda nas perguntas.</p>
      {erro && <p className="aviso erro" role="alert">{erro}</p>}
      {pendentes.length === 0 && <p className="vazio">Nenhum pedido aguardando. Registre um por mensagem ou áudio.</p>}
      <ul className="pedidos">{pendentes.map(cartao)}</ul>
      {decididos.length > 0 && (
        <>
          <h3>Decididos</h3>
          <ul className="pedidos">{decididos.slice(0, 10).map(cartao)}</ul>
        </>
      )}
    </section>
  );
}

const ABAS = [
  { id: "mensagem", rotulo: "Pedido por mensagem" },
  { id: "pergunta", rotulo: "Pergunte ao sistema" },
  { id: "audio", rotulo: "Pedido por áudio" },
] as const;

export default function Pagina() {
  const [aba, setAba] = useState<(typeof ABAS)[number]["id"]>("mensagem");
  const [estado, setEstado] = useState<Estado>({ pedidos: [], provedor: null, transcricaoReal: false });

  const atualizar = useCallback(async () => {
    const r = await fetch("/api/pedidos").then((x) => x.json()).catch(() => null);
    if (r?.pedidos) setEstado(r);
  }, []);
  useEffect(() => {
    atualizar();
  }, [atualizar]);

  return (
    <>
      <header className="topo">
        <div className="marca">
          <span className="ponto" aria-hidden="true" />
          <div>
            <h1>Balcão</h1>
            <p>Distribuidora Vale do Ipê</p>
          </div>
        </div>
        <p className="status">{estado.provedor ? `IA: ${estado.provedor}` : "Modo demonstração · sem IA"}</p>
      </header>
      <main className="grade">
        <section className="entrada">
          <div role="tablist" aria-label="Capacidades" className="abas">
            {ABAS.map((a) => (
              <button key={a.id} role="tab" id={`aba-${a.id}`} aria-selected={aba === a.id} aria-controls="conteudo" onClick={() => setAba(a.id)}>
                {a.rotulo}
              </button>
            ))}
          </div>
          <div id="conteudo" role="tabpanel" aria-labelledby={`aba-${aba}`}>
            {aba === "mensagem" && <AbaMensagem aoRegistrar={atualizar} />}
            {aba === "pergunta" && <AbaPergunta />}
            {aba === "audio" && <AbaAudio aoRegistrar={atualizar} transcricaoReal={estado.transcricaoReal} />}
          </div>
        </section>
        <Painel pedidos={estado.pedidos} aoDecidir={atualizar} />
      </main>
      <footer className="rodape">Dados fictícios. Cada visitante vê apenas os próprios pedidos.</footer>
    </>
  );
}
