import type { AcaoPlano, Colaborador, ConfigTaxas, Dataset, Equipe, Exposicao, NdgsMes, Registro, SituacaoAcao, Taxa } from "../types";
import { CONFIG_PADRAO, normBase } from "../types";
import { supabase } from "./supabase";
import { colaboradorDeLinha } from "./colaboradores";

type Linha = Record<string, any>;

const db = () => {
  if (!supabase) throw new Error("Banco não configurado");
  return supabase;
};

export const paraLinha = (r: Registro): Linha => ({
  id: r.id,
  categoria: r.categoria,
  data: r.data,
  hora: r.hora || null,
  turno: r.turno ?? "",
  colaborador: r.colaborador ?? "",
  prefixo: r.prefixo ?? "",
  processo: r.processo ?? "",
  base: normBase(r.base),
  cidade: r.cidade ?? "",
  supervisor: r.supervisor ?? "",
  tipo: r.tipo ?? "",
  caracteristica: r.caracteristica ?? "",
  definicao: r.definicao ?? "",
  descricao: r.descricao ?? "",
  envolvidos: r.envolvidos,
  gravidade: r.gravidade ?? "",
  lesao: r.lesao ?? "",
  cat: r.cat ?? "",
  trajeto: r.trajeto ?? "",
  comunicado_eqtl: r.comunicadoEqtl ?? "",
  dias_perdidos: r.diasPerdidos ?? null,
  // só envia quando preenchido: assim funciona mesmo antes de a coluna existir no banco
  ...(r.diasDebitados != null ? { dias_debitados: r.diasDebitados } : {}),
  acoes: r.acoes ?? [],
});

export const deLinha = (l: Linha): Registro => ({
  id: l.id,
  categoria: l.categoria,
  data: String(l.data).slice(0, 10),
  hora: l.hora ?? undefined,
  turno: l.turno ?? "",
  colaborador: l.colaborador ?? "",
  prefixo: l.prefixo ?? "",
  processo: l.processo ?? "",
  base: normBase(l.base),
  cidade: l.cidade ?? "",
  supervisor: l.supervisor ?? "",
  tipo: l.tipo ?? "",
  caracteristica: l.caracteristica ?? "",
  definicao: l.definicao ?? "",
  descricao: l.descricao ?? "",
  envolvidos: l.envolvidos === "TERCEIROS" ? "TERCEIROS" : "PRÓPRIOS",
  gravidade: l.gravidade ?? "",
  lesao: l.lesao ?? "",
  cat: l.cat ?? "",
  trajeto: l.trajeto ?? "",
  comunicadoEqtl: l.comunicado_eqtl ?? "",
  diasPerdidos: l.dias_perdidos ?? undefined,
  diasDebitados: l.dias_debitados ?? undefined,
  acoes: l.acoes ?? [],
});

const taxaParaLinha = (t: Taxa): Linha => ({ ano: t.ano, mes: t.mes, tg: t.tg, meta_tg: t.metaTg, tf: t.tf, tfca: t.tfca, meta_tf: t.metaTf });
const taxaDeLinha = (l: Linha): Taxa => ({ ano: l.ano, mes: l.mes, tg: l.tg, metaTg: l.meta_tg, tf: l.tf, tfca: l.tfca, metaTf: l.meta_tf });

const mensagem = (e: { message?: string } | null) => (e ? e.message || "Falha ao acessar o banco" : null);

async function todas(tabela: string, ordem: string[]): Promise<Linha[]> {
  const saida: Linha[] = [];
  for (let de = 0; ; de += 1000) {
    let q = db().from(tabela).select("*");
    for (const o of ordem) q = q.order(o);
    const { data, error } = await q.range(de, de + 999);
    if (error) throw error;
    saida.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return saida;
}

/** Tabelas criadas numa etapa posterior: se ainda não existirem, o app segue com valores padrão. */
async function opcional(tabela: string, ordem: string[]): Promise<Linha[]> {
  try {
    return await todas(tabela, ordem);
  } catch {
    return [];
  }
}

export async function carregarDataset(): Promise<Dataset> {
  const [regs, taxas, expo, conf, eq, col, nd, ac] = await Promise.all([
    todas("registros", ["data", "id"]),
    todas("taxas", ["ano", "mes"]),
    opcional("exposicao", ["ano", "mes"]),
    opcional("configuracao", ["chave"]),
    opcional("equipes", ["prefixo"]),
    opcional("colaboradores", ["id"]),
    opcional("ndgs", ["ano", "mes"]),
    opcional("plano_acoes", ["data_evento", "id"]),
  ]);
  const cfg = conf.find((c) => c.chave === "taxas")?.valor as Partial<ConfigTaxas> | undefined;
  const marcas = [...regs, ...taxas].map((l) => l.atualizado_em as string).filter(Boolean);
  return {
    registros: regs.map(deLinha),
    taxas: taxas.map(taxaDeLinha),
    equipes: eq.map((e) => ({ prefixo: e.prefixo, base: normBase(e.base), gerencia: e.gerencia ?? "", coordenador: e.coordenador ?? "", gerente: e.gerente ?? "" })),
    colaboradores: col.map(colaboradorDeLinha).filter((c): c is Colaborador => !!c),
    ndgs: nd.map(ndgsDeLinha),
    acoes: ac.map(acaoDeLinha),
    exposicao: expo.map((e) => ({ ano: e.ano, mes: e.mes, horas: Number(e.horas) })),
    config: { ...CONFIG_PADRAO, ...(cfg ?? {}) },
    atualizadoEm: marcas.length ? marcas.reduce((a, b) => (a > b ? a : b)) : new Date().toISOString(),
  };
}

export async function gravarRegistro(r: Registro): Promise<string | null> {
  const { error } = await db().from("registros").upsert(paraLinha(r));
  return mensagem(error);
}

export async function apagarRegistro(id: string): Promise<string | null> {
  const { error } = await db().from("registros").delete().eq("id", id);
  return mensagem(error);
}

export async function gravarTaxa(t: Taxa): Promise<string | null> {
  const { error } = await db().from("taxas").upsert(taxaParaLinha(t));
  return mensagem(error);
}

/** Substitui todo o conteúdo (usado ao importar a planilha). Não é atômico: se falhar no meio, importe de novo. */
export async function substituirTudo(d: Dataset): Promise<string | null> {
  const c = db();
  // apaga só os anos presentes na planilha: o histórico dos demais anos é preservado
  const anos = [...new Set(d.registros.map((x) => x.data.slice(0, 4)))];
  let r;
  for (const a of anos) {
    r = await c.from("registros").delete().gte("data", `${a}-01-01`).lte("data", `${a}-12-31`);
    if (r.error) return mensagem(r.error);
  }
  for (let i = 0; i < d.registros.length; i += 300) {
    r = await c.from("registros").insert(d.registros.slice(i, i + 300).map(paraLinha));
    if (r.error) return mensagem(r.error);
  }
  if (d.taxas.length) {
    r = await c.from("taxas").delete().gte("ano", 0);
    if (r.error) return mensagem(r.error);
    r = await c.from("taxas").insert(d.taxas.map(taxaParaLinha));
    if (r.error) return mensagem(r.error);
  }
  return null;
}

/** Acrescenta registros sem apagar nem sobrescrever os que já existem. */
export async function acrescentarRegistros(lista: Registro[]): Promise<string | null> {
  for (let i = 0; i < lista.length; i += 300) {
    const { error } = await db().from("registros").upsert(lista.slice(i, i + 300).map(paraLinha), { ignoreDuplicates: true });
    if (error) return mensagem(error);
  }
  return null;
}

const num = (v: unknown) => (v == null ? null : Number(v));
const ndgsDeLinha = (l: Linha): NdgsMes => ({ ano: l.ano, mes: l.mes, icad: num(l.icad), icit: num(l.icit), icia: num(l.icia), tfa: num(l.tfa), tga: num(l.tga), ipws: num(l.ipws), valor: num(l.valor) });
const ndgsParaLinha = (m: NdgsMes): Linha => ({ ano: m.ano, mes: m.mes, icad: m.icad ?? null, icit: m.icit ?? null, icia: m.icia ?? null, tfa: m.tfa ?? null, tga: m.tga ?? null, ipws: m.ipws ?? null, valor: m.valor ?? null });

const acaoDeLinha = (l: Linha): AcaoPlano => ({
  id: l.id,
  registroId: l.registro_id ?? null,
  dataEvento: l.data_evento,
  nome: l.nome ?? "",
  area: l.area ?? "",
  acao: l.acao ?? "",
  base: normBase(l.base),
  responsavel: l.responsavel ?? "",
  prazo: l.prazo ?? null,
  situacao: (l.situacao ?? "PENDENTE") as SituacaoAcao,
  tipo: l.tipo === "QUADRANTE" ? "QUADRANTE" : "RIAI",
  coordenador: l.coordenador || null,
  concluidoEm: l.concluido_em ?? null,
});
const acaoParaLinha = (a: AcaoPlano): Linha => ({
  id: a.id,
  registro_id: a.registroId ?? null,
  data_evento: a.dataEvento,
  nome: a.nome,
  area: a.area,
  acao: a.acao,
  base: normBase(a.base),
  responsavel: a.responsavel,
  prazo: a.prazo || null,
  situacao: a.situacao,
  tipo: a.tipo === "QUADRANTE" ? "QUADRANTE" : "RIAI",
  coordenador: a.coordenador || null,
  concluido_em: a.concluidoEm || null,
});

/** Grava (insere ou atualiza) ações do plano de ação. */
export async function gravarAcoes(lista: AcaoPlano[]): Promise<string | null> {
  if (!lista.length) return null;
  let { error } = await db().from("plano_acoes").upsert(lista.map(acaoParaLinha));
  // banco ainda sem a coluna "tipo" (migração não rodada): grava sem ela para não travar o plano
  if (error && /tipo|coordenador/i.test(error.message ?? "")) {
    ({ error } = await db().from("plano_acoes").upsert(lista.map((a) => { const { tipo: _t, coordenador: _c, ...resto } = acaoParaLinha(a); return resto; })));
  }
  return mensagem(error);
}

export async function apagarAcao(id: string): Promise<string | null> {
  const { error } = await db().from("plano_acoes").delete().eq("id", id);
  return mensagem(error);
}

/** Grava (insere ou atualiza) os meses do NDGS informados. */
export async function gravarNdgs(lista: NdgsMes[]): Promise<string | null> {
  if (!lista.length) return null;
  const { error } = await db().from("ndgs").upsert(lista.map(ndgsParaLinha));
  return mensagem(error);
}

export async function apagarNdgs(ano: number, mes: number): Promise<string | null> {
  const { error } = await db().from("ndgs").delete().eq("ano", ano).eq("mes", mes);
  return mensagem(error);
}

export async function gravarExposicao(e: Exposicao): Promise<string | null> {
  const c = db();
  if (!(e.horas > 0)) {
    const { error } = await c.from("exposicao").delete().eq("ano", e.ano).eq("mes", e.mes);
    return mensagem(error);
  }
  const { error } = await c.from("exposicao").upsert({ ano: e.ano, mes: e.mes, horas: e.horas });
  return mensagem(error);
}

export async function gravarConfig(cfg: ConfigTaxas): Promise<string | null> {
  const { error } = await db().from("configuracao").upsert({ chave: "taxas", valor: cfg });
  return mensagem(error);
}

/** Substitui o cadastro de equipes inteiro (importação da planilha). */
export async function gravarEquipes(lista: Equipe[]): Promise<string | null> {
  const c = db();
  const r = await c.from("equipes").delete().neq("prefixo", "");
  if (r.error) return mensagem(r.error);
  for (let i = 0; i < lista.length; i += 300) {
    const { error } = await c.from("equipes").insert(lista.slice(i, i + 300));
    if (error) return mensagem(error);
  }
  return null;
}
