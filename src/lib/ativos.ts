/** Colaboradores ativos (média anual de todo o grupo): soma da coluna do ano na planilha ATIVOS, arredondada. */
export const ATIVOS: Record<number, number> = {
  2022: 832,
  2023: 983,
  2024: 1031,
  2025: 1058,
  2026: 1124,
};

export const inteiro = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 0 });

/** Ano exibido: o mais recente entre os selecionados; sem seleção, o mais recente com número informado. */
export function ativosDosAnos(selecionados: number[]) {
  const conhecidos = Object.keys(ATIVOS).map(Number).sort((a, b) => a - b);
  const anos = selecionados.length ? [...selecionados].sort((a, b) => a - b) : conhecidos.slice(-1);
  const ano = anos[anos.length - 1];
  const outros = anos.slice(0, -1).filter((a) => ATIVOS[a]);
  return { ano, valor: ATIVOS[ano] as number | undefined, outros };
}
