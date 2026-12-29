-- CGB · Comunicado de Sinistros
-- Rode uma vez em: Supabase → SQL Editor → New query → Run.
-- Só cria objetos novos: não altera nem apaga nenhuma tabela existente. Pode ser rodado de novo.

create table if not exists public.comunicados (
  id                 uuid primary key,
  numero             bigint generated always as identity unique,
  criado_em          timestamptz not null default now(),
  responsavel_nome   text not null,
  responsavel_cargo  text not null,
  responsavel_chapa  text,
  empresa            text not null default 'CGB',
  tipo               text not null check (tipo in ('Sinistro de trânsito', 'Típico', 'Incidente', 'Primeiros Socorros')),
  gravidade          text not null check (gravidade in ('Leve', 'Moderado', 'Grave', 'Fatal')),
  local              text not null,
  data               date not null,
  hora               text not null check (hora ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  colaborador_nome   text not null,
  colaborador_cargo  text not null default '',
  colaborador_chapa  text,
  setor              text not null check (setor in ('ADM', 'OFI', 'LOG', 'GSTC', 'GERE', 'GOMAN', 'SPOT')),
  equipe             text not null,
  base               text not null default '',
  atividade          text not null,
  lesao              text not null,
  descricao          text not null,
  afastamento        boolean not null
);
create index if not exists comunicados_data_idx on public.comunicados (data desc);

-- Tentativas erradas do código da empresa (o IP é guardado embaralhado): limita quem tenta adivinhar.
create table if not exists public.comunicados_tentativas (
  id     bigint generated always as identity primary key,
  origem text not null,
  em     timestamptz not null default now()
);
create index if not exists comunicados_tentativas_idx on public.comunicados_tentativas (origem, em);

-- Segurança: quem tem login no Gestão de Sinistro lê; só o servidor do formulário grava.
alter table public.comunicados            enable row level security;
alter table public.comunicados_tentativas enable row level security;

drop policy if exists comunicados_ler on public.comunicados;
create policy comunicados_ler on public.comunicados for select to authenticated
  using (public.meu_perfil() is not null);

revoke all on public.comunicados, public.comunicados_tentativas from anon, authenticated;
grant select on public.comunicados to authenticated;
grant select, insert, delete on public.comunicados, public.comunicados_tentativas to service_role;

-- Comunicados novos aparecem na hora no Gestão de Sinistro.
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'comunicados') then
    alter publication supabase_realtime add table public.comunicados;
  end if;
end
$$;

notify pgrst, 'reload schema';

select 'Tabela comunicados pronta' as resultado;
