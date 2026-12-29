import type * as XLSXNS from "xlsx";
import type { Acao, Registro } from "../types";
import { normBase } from "../types";
import { PROCESSOS, clean, readTable, toISODate } from "./parse";

/** Planilhas antigas (2022 e 2023): abas "Banco de Eventos Acidentais" e "Banco de Incidentes". */
type X = typeof XLSXNS;
type Linha = Record<string, unknown>;

const CARACTERISTICA: Record<string, string> = {
  "TRÂNSITO": "TRÂNSITO (COLISÃO, DANOS MATERIAIS)",
  "TRAJETO": "TRÂNSITO (TRAJETO)",
  "EXECUÇÃO": "",
  "ATAQUE DE INSETOS": "ATAQUE DE ANIMAIS/INSETOS",
  "ATINGIDO POR OBJETO EM MOVIMENTO": "GOLPEADO POR (ATINGIDO POR OBJETO EM MOVIMENTO)",
  "CONTATO COM OBJETO PERFURANTE": "CORTE/PERFURAÇÃO",
  "CONTATO COM OBJETO PERFUROCORTANTE": "CORTE/PERFURAÇÃO",
  "CONTATO COM OBJETO PERFURUCORTANTE": "CORTE/PERFURAÇÃO",
  "CURTO CIRCUITO": "CONTATO COM ELETRICIDADE",
  "GOLPEADO CONTRA": "GOLPEADO CONTRA/EM (CORRENDO, COLIDINDO, BATENDO, SOTERRAMENTO)",
  "PRENSAGEM DE MEMBRO(S)": "PEGO ENTRE OU SOB (ESMAGADO, AMPUTADO)",
  "QUEDA DE ÁVORE": "QUEDA DE DIFERENÇA DE NIVEL",
  "QUEDA DE MESMO NÍVEL": "QUEDA NO MESMO NÍVEL (ESCORREGÃO E QUEDA, TROPEÇÃO)",
  "QUEDA NO MESMO NÍVEL": "QUEDA NO MESMO NÍVEL (ESCORREGÃO E QUEDA, TROPEÇÃO)",
};

/** colunas (prazo, realização, status) das etapas do plano em cada formato; a etapa 7 de 2023 tem início e fim */
const ETAPAS_2022 = [["PRAZO", "REALIZAÇÃO", "STATUS"], ["PRAZO2", "REALIZAÇÃO3", "STATUS5"], ["PRAZO6", "REALIZAÇÃO7", "STATUS9"], ["PRAZO10", "REALIZAÇÃO11", "STATUS13"], ["PRAZO14", "REALIZAÇÃO15", "STATUS17"], ["PRAZO18", "REALIZAÇÃO19", "STATUS21"], ["PRAZO22", "REALIZAÇÃO23", "STATUS25"], ["PRAZO26", "REALIZAÇÃO27", "STATUS29"]];
const ETAPAS_2023 = [
  ...[1, 2, 3, 4, 5, 6].map((n) => [`${n}. PRAZO`, `${n}. REALIZAÇÃO`, `${n}. STATUS`]),
  ["7. ÍNICIO", "7. FIM", ""],
  ["", "8. REALIZAÇÃO", ""],
];

function etapas(o: Linha): Acao[] {
  const colunas = "1. PRAZO" in o ? ETAPAS_2023 : ETAPAS_2022;
  return colunas.flatMap(([p, r, s], i) => {
    const prazo = toISODate(o[p]);
    const realizacao = toISODate(o[r]);
    // texto no lugar da data (ex.: "A programar data") é mantido como situação da etapa
    const anotacao = realizacao ? "" : clean(o[r]);
    const status = clean(o[s]) || anotacao || undefined;
    return prazo || realizacao || anotacao ? [{ etapa: i + 1, prazo, realizacao, status }] : [];
  });
}

function registro(o: Linha, i: number, categoria: Registro["categoria"]): Registro | null {
  const data = toISODate(o["DATA"]);
  if (!data) return null;
  const original = clean(o["TIPO"]).toUpperCase();
  const acidente = categoria === "acidente";
  const formulario = toISODate(o["FORM1"]);
  const processo = clean(o["PROCESSO"]).toUpperCase();
  return {
    // id estável: importar a mesma planilha de novo não duplica
    id: `hist-${acidente ? "acc" : "inc"}-${data}-${i}`,
    categoria,
    data,
    turno: "",
    colaborador: clean(o["NOME DO COLABORADOR"]),
    prefixo: clean(o["PREFIXO"]),
    processo: PROCESSOS[processo] ?? processo,
    base: normBase(clean(o["BASE"] ?? o["SECCIONAL"]).toUpperCase()),
    cidade: clean(o["CIDADE"]),
    supervisor: clean(o["SUPERVISOR"]),
    tipo: !acidente ? original : original === "TRÂNSITO" || original === "TRAJETO" ? "SINIS. TRÂNSITO" : "TÍPICO",
    caracteristica: acidente ? (CARACTERISTICA[original] ?? original) : "",
    definicao: [acidente && original ? `Classificação na planilha de origem: ${original}` : "", formulario ? `Formulário de ${formulario.split("-").reverse().join("/")}` : ""].filter(Boolean).join(" · "),
    descricao: String(o["DESCRIÇÃO DO ACIDENTE"] ?? o["DESCRIÇÃO"] ?? "").trim(),
    envolvidos: "PRÓPRIOS",
    gravidade: clean(o["GRAVIDADE"]).toUpperCase(),
    lesao: clean(o["LESÃO"]).toUpperCase(),
    cat: clean(o["Nº DA CAT"]),
    trajeto: original === "TRAJETO" ? "SIM" : "",
    comunicadoEqtl: "",
    acoes: etapas(o),
  };
}

/** Devolve null quando o arquivo não é uma planilha no formato antigo. */
export function parseHistorico(X: X, wb: XLSXNS.WorkBook): Registro[] | null {
  if (wb.Sheets["BASE"] || !wb.Sheets["Banco de Eventos Acidentais"]) return null;
  const ler = (aba: string, categoria: Registro["categoria"]) =>
    readTable(X, wb, aba, ["DATA", "PREFIXO"]).flatMap((o, i) => registro(o, i, categoria) ?? []);
  return [...ler("Banco de Eventos Acidentais", "acidente"), ...ler("Banco de Incidentes", "incidente_interno")];
}
