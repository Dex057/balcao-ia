// Distribuidora fictícia: catálogo, clientes e histórico de vendas inventados.
export const EMPRESA = "Distribuidora Vale do Ipê";

export type Produto = { id: string; nome: string; precoCentavos: number; apelidos: string[]; peso: number };
export type Cliente = { id: string; nome: string; telefone: string; apelidos: string[] };
export type Item = { produtoId: string; quantidade: number; precoCentavos: number };
export type Venda = { id: string; data: string; clienteId: string; itens: Item[]; totalCentavos: number };

// apelidos já normalizados (minúsculas, sem acento); peso = popularidade no histórico gerado.
export const PRODUTOS: Produto[] = [
  { id: "P01", nome: "Arroz tipo 1 · pacote 5 kg", precoCentavos: 2890, apelidos: ["arroz"], peso: 9 },
  { id: "P02", nome: "Feijão carioca · pacote 1 kg", precoCentavos: 849, apelidos: ["feijao"], peso: 8 },
  { id: "P03", nome: "Açúcar cristal · pacote 5 kg", precoCentavos: 2190, apelidos: ["acucar"], peso: 5 },
  { id: "P04", nome: "Café torrado e moído · 500 g", precoCentavos: 1890, apelidos: ["cafe"], peso: 7 },
  { id: "P05", nome: "Óleo de soja · 900 ml", precoCentavos: 799, apelidos: ["oleo"], peso: 6 },
  { id: "P06", nome: "Farinha de trigo · 1 kg", precoCentavos: 549, apelidos: ["farinha", "trigo"], peso: 4 },
  { id: "P07", nome: "Macarrão espaguete · 500 g", precoCentavos: 459, apelidos: ["macarrao", "espaguete"], peso: 5 },
  { id: "P08", nome: "Leite integral 1 L · caixa com 12", precoCentavos: 6290, apelidos: ["leite"], peso: 6 },
  { id: "P09", nome: "Refrigerante de cola 2 L · fardo com 6", precoCentavos: 4590, apelidos: ["refrigerante", "refri"], peso: 7 },
  { id: "P10", nome: "Água mineral 500 ml · fardo com 12", precoCentavos: 1990, apelidos: ["agua"], peso: 6 },
  { id: "P11", nome: "Sabão em pó · 1 kg", precoCentavos: 1490, apelidos: ["sabao"], peso: 3 },
  { id: "P12", nome: "Detergente · 500 ml", precoCentavos: 299, apelidos: ["detergente"], peso: 4 },
];

export const CLIENTES: Cliente[] = [
  { id: "C01", nome: "Mercadinho São Jorge", telefone: "11955550101", apelidos: ["sao jorge"] },
  { id: "C02", nome: "Bar do Tião", telefone: "11955550102", apelidos: ["bar do tiao", "tiao"] },
  { id: "C03", nome: "Padaria Pão Quente", telefone: "11955550103", apelidos: ["pao quente"] },
  { id: "C04", nome: "Empório Dona Lurdes", telefone: "11955550104", apelidos: ["dona lurdes", "lurdes"] },
  { id: "C05", nome: "Lanchonete da Esquina", telefone: "11955550105", apelidos: ["lanchonete da esquina", "esquina"] },
  { id: "C06", nome: "Mercearia Bom Preço", telefone: "11955550106", apelidos: ["bom preco"] },
];

export const produto = (id: string) => PRODUTOS.find((p) => p.id === id);
export const cliente = (id: string) => CLIENTES.find((c) => c.id === id);

export const reais = (centavos: number) => (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\s/g, " ");
export const normalizar = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Datas como "AAAA-MM-DD" no fuso de São Paulo.
export const hoje = (agora = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(agora);
export function somarDias(data: string, n: number) {
  const d = new Date(data + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const diaDaSemana = (data: string) => new Date(data + "T12:00:00Z").getUTCDay(); // 0 = domingo
export const dataValida = (s: unknown): s is string =>
  typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(s + "T12:00:00Z").toISOString().slice(0, 10) === s;

// Gerador determinístico: o mesmo dia sempre produz as mesmas vendas.
function sorteador(semente: string) {
  let h = 2166136261;
  for (const ch of semente) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

const DIAS_DE_HISTORICO = 90;

export function historico(agora = new Date()): Venda[] {
  const vendas: Venda[] = [];
  const pesoTotal = PRODUTOS.reduce((s, p) => s + p.peso, 0);
  for (let i = DIAS_DE_HISTORICO - 1; i >= 0; i--) {
    const data = somarDias(hoje(agora), -i);
    const r = sorteador(data);
    const dia = diaDaSemana(data);
    const quantos = dia === 0 ? 0 : dia === 6 ? 1 + Math.floor(r() * 3) : 3 + Math.floor(r() * 4);
    for (let k = 0; k < quantos; k++) {
      const itens: Item[] = [];
      const n = 1 + Math.floor(r() * 4);
      while (itens.length < n) {
        let alvo = r() * pesoTotal;
        const p = PRODUTOS.find((x) => (alvo -= x.peso) < 0) ?? PRODUTOS[0];
        if (!itens.some((it) => it.produtoId === p.id)) itens.push({ produtoId: p.id, quantidade: 1 + Math.floor(r() * 10), precoCentavos: p.precoCentavos });
      }
      const c = CLIENTES[Math.floor(r() * CLIENTES.length)];
      vendas.push({ id: `H-${data.replaceAll("-", "")}-${k + 1}`, data, clienteId: c.id, itens, totalCentavos: total(itens) });
    }
  }
  return vendas;
}

export const total = (itens: Item[]) => itens.reduce((s, i) => s + i.quantidade * i.precoCentavos, 0);
