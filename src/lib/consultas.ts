/** Consultas que o chat pede: rodam no navegador e devolvem só totais, sem nomes, CAT ou descrições. */
import { MESES, type Dataset, type Registro } from "../types";
import { coordenadorDe } from "./coordenacao";
import { diaDaSemana } from "./parse";
import { situacaoEfetiva, completa } from "./plano";
import { serieTaxas } from "./taxas";
import { ATIVOS } from "./ativos";

type Args = Record<string, any>;

const CAMPOS: Record<string, (r: Registro) => string> = {
  ano: (r) => r.data.slice(0, 4),
  mes: (r) => MESES[Number(r.data.slice(5, 7)) - 1],
  base: (r) => r.base,
  gerencia: (r) => r.processo,
  coordenador: (r) => coordenadorDe(r),
  caracteristica: (r) => r.caracteristica || r.tipo,
  tipo: (r) => r.tipo,
  lesao: (r) => r.lesao,
  gravidade: (r) => r.gravidade,
  turno: (r) => r.turno,
  dia_semana: (r) => diaDaSemana(r.data),
  envolvidos: (r) => r.envolvidos,
};

const comoLista = (v: unknown): string[] => (v == null || v === "" ? [] : (Array.isArray(v) ? v : [v]).map((x) => String(x).toUpperCase()));
const serve = (filtro: string[], valor: string | number) => !filtro.length || filtro.includes(String(valor).toUpperCase());

function sinistros(d: Dataset, a: Args) {
  const anos = comoLista(a.anos);
  const meses = comoLista(a.meses);
  const bases = comoLista(a.bases);
  const gerencias = comoLista(a.gerencias);
  const lesoes = comoLista(a.lesoes);
  const coord = String(a.coordenador ?? "").toLowerCase();
  const categoria = a.categoria === "incidente_interno" ? "incidente_interno" : "acidente";
  const lista = d.registros.filter(
    (r) =>
      r.categoria === categoria &&
      serve(anos, r.data.slice(0, 4)) &&
      serve(meses, Number(r.data.slice(5, 7))) &&
      serve(bases, r.base) &&
      serve(gerencias, r.processo) &&
      serve(lesoes, r.lesao) &&
      (!coord || coordenadorDe(r).toLowerCase().includes(coord)),
  );
  const campos = (Array.isArray(a.agrupar_por) ? a.agrupar_por : [a.agrupar_por]).filter((c: string) => CAMPOS[c]).slice(0, 2);
  const saida: Args = { categoria, total: lista.length, anos_na_base: [...new Set(d.registros.map((r) => r.data.slice(0, 4)))].sort() };
  if (campos.length) {
    const grupos = new Map<string, number>();
    for (const r of lista) {
      const chave = campos.map((c: string) => CAMPOS[c](r) || "não informado").join(" | ");
      grupos.set(chave, (grupos.get(chave) ?? 0) + 1);
    }
    saida.agrupado_por = campos;
    saida.grupos = Object.fromEntries([...grupos].sort((x, y) => y[1] - x[1]).slice(0, 40));
    if (grupos.size > 40) saida.grupos_omitidos = grupos.size - 40;
  }
  return saida;
}

const arred = (n: number | null) => (n == null ? null : Math.round(n * 100) / 100);

export function consultar(d: Dataset, nome: string, a: Args): unknown {
  const ano = Number(a.ano) || new Date().getFullYear();
  if (nome === "consultar_sinistros") return sinistros(d, a);
  if (nome === "consultar_taxas")
    return { ano, acumulado_no_ano: serieTaxas(d, ano, true).filter((t) => t.tf != null).map((t) => ({ mes: MESES[t.mes - 1], TF: arred(t.tf), TFCA: arred(t.tfca), TG: arred(t.tg), meta_TF: t.metaTf, meta_TG: t.metaTg })) };
  if (nome === "consultar_plano_de_acao") {
    const base = comoLista(a.base);
    const ger = comoLista(a.gerencia);
    const acoes = (d.acoes ?? []).filter((x) => completa(x) && (!a.ano || x.dataEvento.startsWith(String(ano))) && serve(base, x.base) && serve(ger, x.area));
    const porSituacao: Record<string, number> = {};
    for (const x of acoes) porSituacao[situacaoEfetiva(x)] = (porSituacao[situacaoEfetiva(x)] ?? 0) + 1;
    return { total: acoes.length, por_situacao: porSituacao };
  }
  if (nome === "consultar_ndgs_e_ativos")
    return {
      ano,
      colaboradores_ativos: ATIVOS[ano] ?? "não informado",
      ndgs: (d.ndgs ?? []).filter((m) => m.ano === ano).map((m) => ({ mes: MESES[m.mes - 1], ICAD: m.icad, ICIT: m.icit, ICIA: m.icia, TFA: m.tfa, TGA: m.tga, IPWS: m.ipws, NDGS: m.valor })),
    };
  return { erro: "consulta desconhecida" };
}
