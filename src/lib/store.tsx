import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AcaoPlano, Colaborador, ConfigTaxas, Dataset, Equipe, NdgsMes, Registro, Taxa } from "../types";
import { CONFIG_PADRAO } from "../types";
import { useAuth } from "./auth";
import { supabase } from "./supabase";
import { definirEquipes } from "./equipes";
import { definirColaboradores } from "./colaboradores";
import { apagarAcao, apagarNdgs, apagarRegistro, carregarDataset, gravarAcoes, gravarNdgs, gravarConfig, gravarEquipes, gravarExposicao, gravarRegistro, gravarTaxa, substituirTudo, acrescentarRegistros } from "./db";

const KEY = "cgb.dataset.v1";
const VAZIO = (): Dataset => ({ registros: [], taxas: [], exposicao: [], equipes: [], colaboradores: [], config: CONFIG_PADRAO, atualizadoEm: new Date().toISOString() });

const novoId = () =>
  globalThis.crypto?.randomUUID?.() ?? `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

function loadLocal(): Dataset {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...VAZIO(), ...(JSON.parse(raw) as Partial<Dataset>) } as Dataset;
  } catch {
    /* storage indisponível */
  }
  return VAZIO();
}

/** Cada operação devolve a mensagem de erro, ou null quando deu certo. */
type Resultado = Promise<string | null>;

interface DataCtx {
  data: Dataset;
  carregando: boolean;
  erro: string | null;
  nuvem: boolean;
  addRegistro: (r: Omit<Registro, "id">) => Resultado;
  updateRegistro: (r: Registro) => Resultado;
  removeRegistro: (id: string) => Resultado;
  setTaxa: (t: Taxa) => Resultado;
  setExposicao: (ano: number, mes: number, horas: number) => Resultado;
  setConfig: (c: ConfigTaxas) => Resultado;
  setEquipes: (lista: Equipe[]) => Resultado;
  /** insere ou atualiza meses do NDGS (só administrador) */
  setNdgs: (lista: NdgsMes[]) => Resultado;
  removeNdgs: (ano: number, mes: number) => Resultado;
  /** insere ou atualiza ações do plano de ação (só administrador) */
  setAcoes: (lista: AcaoPlano[]) => Resultado;
  removeAcao: (id: string) => Resultado;
  replaceAll: (d: Dataset) => Resultado;
  addHistorico: (lista: Registro[]) => Resultado;
  recarregar: () => Promise<void>;
}

const Ctx = createContext<DataCtx>(null!);
export const useData = () => useContext(Ctx);

const NEGADO = "Apenas administradores podem alterar os dados.";
const NEGADO_REG = "Seu perfil não permite registrar sinistros.";

export function DataProvider({ children }: { children: ReactNode }) {
  const { admin, registra } = useAuth();
  const nuvem = !!supabase;
  const [data, setData] = useState<Dataset>(nuvem ? VAZIO : loadLocal);
  const [carregando, setCarregando] = useState(nuvem);
  const [erro, setErro] = useState<string | null>(null);
  definirEquipes(data.equipes ?? []); // cadastro de equipes consultado por filtros e gráficos
  definirColaboradores(data.colaboradores ?? []);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const recarregar = useCallback(async () => {
    if (!supabase) return;
    try {
      setData(await carregarDataset());
      setErro(null);
    } catch (e) {
      setErro((e as { message?: string })?.message ?? "Não foi possível carregar os dados.");
    } finally {
      setCarregando(false);
    }
  }, []);

  // nuvem: carga inicial + atualização em tempo real (mudanças feitas em outros aparelhos)
  useEffect(() => {
    if (!supabase) return;
    recarregar();
    const agendar = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(recarregar, 700);
    };
    const canal = supabase
      .channel("dados-acidentes")
      .on("postgres_changes", { event: "*", schema: "public", table: "registros" }, agendar)
      .on("postgres_changes", { event: "*", schema: "public", table: "taxas" }, agendar)
      .subscribe();
    return () => {
      clearTimeout(timer.current);
      supabase!.removeChannel(canal);
    };
  }, [recarregar]);

  // local: persiste no navegador
  useEffect(() => {
    if (nuvem) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
    } catch {
      /* ignora */
    }
  }, [data, nuvem]);

  const agora = () => new Date().toISOString();

  const addRegistro = useCallback(
    async (r: Omit<Registro, "id">): Resultado => {
      if (!registra) return NEGADO_REG;
      const novo: Registro = { ...r, id: novoId() };
      if (nuvem) {
        const e = await gravarRegistro(novo);
        if (e) return e;
      }
      setData((d) => ({ ...d, registros: [...d.registros, novo], atualizadoEm: agora() }));
      return null;
    },
    [registra, nuvem],
  );

  const updateRegistro = useCallback(
    async (r: Registro): Resultado => {
      if (!registra) return NEGADO_REG;
      if (nuvem) {
        const e = await gravarRegistro(r);
        if (e) return e;
      }
      setData((d) => ({ ...d, registros: d.registros.map((x) => (x.id === r.id ? r : x)), atualizadoEm: agora() }));
      return null;
    },
    [registra, nuvem],
  );

  const removeRegistro = useCallback(
    async (id: string): Resultado => {
      if (!registra) return NEGADO_REG;
      if (nuvem) {
        const e = await apagarRegistro(id);
        if (e) return e;
      }
      setData((d) => ({ ...d, registros: d.registros.filter((x) => x.id !== id), atualizadoEm: agora() }));
      return null;
    },
    [registra, nuvem],
  );

  const setTaxa = useCallback(
    async (t: Taxa): Resultado => {
      if (!admin) return NEGADO;
      if (nuvem) {
        const e = await gravarTaxa(t);
        if (e) return e;
      }
      setData((d) => {
        const rest = d.taxas.filter((x) => !(x.ano === t.ano && x.mes === t.mes));
        return { ...d, taxas: [...rest, t].sort((a, b) => a.ano - b.ano || a.mes - b.mes), atualizadoEm: agora() };
      });
      return null;
    },
    [admin, nuvem],
  );

  const setExposicao = useCallback(
    async (ano: number, mes: number, horas: number): Resultado => {
      if (!admin) return NEGADO;
      if (nuvem) {
        const e = await gravarExposicao({ ano, mes, horas });
        if (e) return e;
      }
      setData((d) => {
        const rest = d.exposicao.filter((x) => !(x.ano === ano && x.mes === mes));
        return { ...d, exposicao: horas > 0 ? [...rest, { ano, mes, horas }].sort((a, b) => a.ano - b.ano || a.mes - b.mes) : rest, atualizadoEm: agora() };
      });
      return null;
    },
    [admin, nuvem],
  );

  const setConfig = useCallback(
    async (config: ConfigTaxas): Resultado => {
      if (!admin) return NEGADO;
      if (nuvem) {
        const e = await gravarConfig(config);
        if (e) return e;
      }
      setData((d) => ({ ...d, config, atualizadoEm: agora() }));
      return null;
    },
    [admin, nuvem],
  );

  const setEquipes = useCallback(
    async (lista: Equipe[]): Resultado => {
      if (!admin) return NEGADO;
      if (nuvem) {
        const e = await gravarEquipes(lista);
        if (e) return e;
      }
      setData((d) => ({ ...d, equipes: lista, atualizadoEm: agora() }));
      return null;
    },
    [admin, nuvem],
  );

  const setNdgs = useCallback(
    async (lista: NdgsMes[]): Resultado => {
      if (!admin) return NEGADO;
      if (nuvem) {
        const e = await gravarNdgs(lista);
        if (e) return e;
      }
      setData((d) => {
        const resto = (d.ndgs ?? []).filter((x) => !lista.some((n) => n.ano === x.ano && n.mes === x.mes));
        return { ...d, ndgs: [...resto, ...lista].sort((a, b) => a.ano - b.ano || a.mes - b.mes), atualizadoEm: agora() };
      });
      return null;
    },
    [admin, nuvem],
  );

  const removeNdgs = useCallback(
    async (ano: number, mes: number): Resultado => {
      if (!admin) return NEGADO;
      if (nuvem) {
        const e = await apagarNdgs(ano, mes);
        if (e) return e;
      }
      setData((d) => ({ ...d, ndgs: (d.ndgs ?? []).filter((x) => !(x.ano === ano && x.mes === mes)), atualizadoEm: agora() }));
      return null;
    },
    [admin, nuvem],
  );

  const setAcoes = useCallback(
    async (lista: AcaoPlano[]): Resultado => {
      if (!admin) return NEGADO;
      if (nuvem) {
        const e = await gravarAcoes(lista);
        if (e) return e;
      }
      setData((d) => {
        const resto = (d.acoes ?? []).filter((x) => !lista.some((n) => n.id === x.id));
        return { ...d, acoes: [...resto, ...lista], atualizadoEm: agora() };
      });
      return null;
    },
    [admin, nuvem],
  );

  const removeAcao = useCallback(
    async (id: string): Resultado => {
      if (!admin) return NEGADO;
      if (nuvem) {
        const e = await apagarAcao(id);
        if (e) return e;
      }
      setData((d) => ({ ...d, acoes: (d.acoes ?? []).filter((x) => x.id !== id), atualizadoEm: agora() }));
      return null;
    },
    [admin, nuvem],
  );

  const addHistorico = useCallback(
    async (lista: Registro[]): Resultado => {
      if (!admin) return NEGADO;
      if (nuvem) {
        const e = await acrescentarRegistros(lista);
        if (e) {
          await recarregar();
          return e;
        }
      }
      setData((atual) => {
        const jaTem = new Set(atual.registros.map((x) => x.id));
        const registros = [...atual.registros, ...lista.filter((x) => !jaTem.has(x.id))].sort((a, b) => a.data.localeCompare(b.data));
        return { ...atual, registros, atualizadoEm: agora() };
      });
      return null;
    },
    [admin, nuvem, recarregar],
  );

  const replaceAll = useCallback(
    async (d: Dataset): Resultado => {
      if (!admin) return NEGADO;
      if (nuvem) {
        const e = await substituirTudo(d);
        if (e) {
          await recarregar();
          return e;
        }
      }
      const anos = new Set(d.registros.map((x) => x.data.slice(0, 4)));
      setData((atual) => ({ ...d, registros: [...atual.registros.filter((x) => !anos.has(x.data.slice(0, 4))), ...d.registros].sort((a, b) => a.data.localeCompare(b.data)), exposicao: atual.exposicao, equipes: atual.equipes, colaboradores: atual.colaboradores, ndgs: atual.ndgs, acoes: atual.acoes, config: atual.config, atualizadoEm: agora() }));
      return null;
    },
    [admin, nuvem, recarregar],
  );

  const value = useMemo(
    () => ({ data, carregando, erro, nuvem, addRegistro, updateRegistro, removeRegistro, setTaxa, setExposicao, setConfig, setEquipes, setNdgs, removeNdgs, setAcoes, removeAcao, replaceAll, addHistorico, recarregar }),
    [data, carregando, erro, nuvem, addRegistro, updateRegistro, removeRegistro, setTaxa, setExposicao, setConfig, setEquipes, setNdgs, removeNdgs, setAcoes, removeAcao, replaceAll, addHistorico, recarregar],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
