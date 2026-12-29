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
  const tipos = comoLista(a.tipos);
  const caracteristicas = comoLista(a.caracteristicas);
  const contem = (filtro: string[], valor: string) => !filtro.length || filtro.some((f) => valor.toUpperCase().includes(f));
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
      contem(tipos, r.tipo) &&
      contem(caracteristicas, r.caracteristica || r.tipo) &&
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

/** quadro geral de um ano para embasar recomendações, em uma única consulta */
function diagnostico(d: Dataset, pedido: number) {
  // plano para um ano que ainda não tem registros parte do último ano com acidentes
  const anos = d.registros.filter((r) => r.categoria === "acidente").map((r) => Number(r.data.slice(0, 4)));
  const ano = anos.includes(pedido) || !anos.length ? pedido : Math.max(...anos);
  const doAno = (a: number) => d.registros.filter((r) => r.data.startsWith(String(a)));
  const regs = doAno(ano);
  const acidentes = regs.filter((r) => r.categoria === "acidente");
  // ano anterior até o mesmo dia do último registro, para comparar períodos iguais
  const ultimo = acidentes.map((r) => r.data.slice(5)).sort().pop() ?? "12-31";
  const anterior = doAno(ano - 1).filter((r) => r.categoria === "acidente" && r.data.slice(5) <= ultimo);
  const graves = acidentes.filter((r) => r.lesao === "COM AFASTAMENTO" || r.lesao === "FATAL");
  const top = (lista: Registro[], campo: string, n = 6) => {
    const m = new Map<string, number>();
    for (const r of lista) m.set(CAMPOS[campo](r) || "não informado", (m.get(CAMPOS[campo](r) || "não informado") ?? 0) + 1);
    return Object.fromEntries([...m].sort((x, y) => y[1] - x[1]).slice(0, n));
  };
  return {
    ano,
    ...(ano !== pedido ? { aviso: `${pedido} não tem registros; estes são os dados de ${ano}, base para o plano de ${pedido}` } : {}),
    acidentes: acidentes.length,
    incidentes_internos: regs.length - acidentes.length,
    mesmo_periodo_ano_anterior: anterior.length,
    por_lesao: top(acidentes, "lesao"),
    por_caracteristica: top(acidentes, "caracteristica", 8),
    total_fatais: graves.filter((r) => r.lesao === "FATAL").length,
    total_com_afastamento: graves.filter((r) => r.lesao === "COM AFASTAMENTO").length,
    // um a um, para a IA não somar nem misturar casos graves
    casos_graves: graves.slice(0, 15).map((r) => [r.lesao, CAMPOS.caracteristica(r), r.processo, r.base, CAMPOS.mes(r)].join(" | ")),
    por_gerencia: top(acidentes, "gerencia"),
    por_base: top(acidentes, "base"),
    por_turno: top(acidentes, "turno"),
    por_dia_semana: top(acidentes, "dia_semana", 7),
    por_mes: top(acidentes, "mes", 12),
    plano_de_acao: (consultar(d, "consultar_plano_de_acao", { ano }) as Args).por_situacao,
  };
}

const arred = (n: number | null) => (n == null ? null : Math.round(n * 100) / 100);

/** números calculados pelo sistema, mostrados junto da recomendação para conferir o texto da IA */
export function conferencia(x: any): string {
  const casos = (x.casos_graves as string[]).map((c) => c.split(" | ").join(", "));
  const tipos = Object.entries(x.por_caracteristica).slice(0, 3).map(([k, v]) => `${k}: ${v}`);
  return [
    `Conferência do sistema (${x.ano}): ${x.acidentes} sinistros · fatais: ${x.total_fatais} · com afastamento: ${x.total_com_afastamento}`,
    casos.length ? `Casos graves: ${casos.join("; ")}` : "Nenhum caso grave registrado",
    `Principais tipos: ${tipos.join("; ")}`,
  ].join("\n");
}

export function consultar(d: Dataset, nome: string, a: Args): unknown {
  const ano = Number(a.ano) || new Date().getFullYear();
  if (nome === "consultar_sinistros") return sinistros(d, a);
  if (nome === "diagnostico_para_recomendacoes") return diagnostico(d, ano);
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
