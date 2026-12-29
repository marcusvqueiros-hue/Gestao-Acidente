import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";

/** Comunicado enviado pelo formulário público (projeto comunicado-de-sinistros). Aqui é só leitura. */
export interface Comunicado {
  id: string;
  numero: number;
  criado_em: string;
  responsavel_nome: string;
  responsavel_cargo: string;
  responsavel_chapa: string | null;
  empresa: string;
  tipo: string;
  gravidade: string;
  local: string;
  data: string; // AAAA-MM-DD
  hora: string; // HH:MM
  colaborador_nome: string;
  colaborador_cargo: string;
  colaborador_chapa: string | null;
  setor: string;
  equipe: string;
  base: string;
  atividade: string;
  lesao: string;
  descricao: string;
  afastamento: boolean;
}

/** Data e hora do envio no fuso do Maranhão. */
export const fmtEnvio = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Fortaleza", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(",", " às");
export const numeroDe = (c: Pick<Comunicado, "numero" | "criado_em">) => `${String(c.numero).padStart(4, "0")}/${c.criado_em.slice(0, 4)}`;

async function carregar(): Promise<Comunicado[]> {
  if (!supabase) return [];
  const saida: Comunicado[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await supabase.from("comunicados").select("*").order("data", { ascending: false }).order("hora", { ascending: false }).order("id").range(de, de + 999);
    if (error) throw error;
    saida.push(...((data ?? []) as Comunicado[]));
    if (!data || data.length < 1000) return saida;
  }
}

/** Lista de comunicados, atualizada na hora quando chega um novo. */
export function useComunicados() {
  const [lista, setLista] = useState<Comunicado[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");

  const recarregar = useCallback(async () => {
    try {
      setLista(await carregar());
      setErro("");
    } catch (e) {
      setErro((e as { message?: string })?.message ?? "falha ao acessar o banco");
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    recarregar();
    if (!supabase) return;
    const canal = supabase.channel("comunicados").on("postgres_changes", { event: "*", schema: "public", table: "comunicados" }, () => recarregar()).subscribe();
    return () => void supabase!.removeChannel(canal);
  }, [recarregar]);

  return { lista, carregando, erro, recarregar };
}
