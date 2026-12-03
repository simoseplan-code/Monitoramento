"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  LayoutGrid,
  ClipboardList,
  Building2,
  Users,
  ShieldCheck,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  ClipboardCheck,
  History,
  Layers,
  Ruler,
  Link2,
  ListTree,
  PlayCircle,
  CheckCircle2,
  MapPinned,
  Unlink,
  Copy,
  EyeOff,
  MapPin,
  Banknote,
  FileCheck2,
  BarChart3,
  Map as MapaIcon,
  Route,
  Droplets,
  Scale,
  FlaskConical,
  TrendingUp,
  LocateFixed,
  type LucideIcon,
} from "lucide-react";
import { SobrePainel } from "./SobrePainel";

type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  count?: number;
  adminOnly?: boolean;
  /** Itens do mesmo grupo ficam juntos, dentro de uma caixa com faixa colorida. */
  grupo?: GrupoMenu;
};

type GrupoMenu = "gestao" | "retiradas" | "diarias" | "siafe" | "georef" | "medicoes";

// Classes escritas por extenso para o Tailwind encontrá-las.
const GRUPOS: Record<GrupoMenu, { titulo: string; faixa: string; texto: string; destaque?: boolean }> = {
  gestao: { titulo: "Gestão", faixa: "border-l-series-1", texto: "text-series-1" },
  retiradas: { titulo: "Retiradas", faixa: "border-l-series-8", texto: "text-series-8" },
  siafe: { titulo: "Verificação SIAFE", faixa: "border-l-series-7", texto: "text-series-7" },
  diarias: { titulo: "Verificações diárias", faixa: "border-l-series-6", texto: "text-series-6", destaque: true },
  georef: { titulo: "Georreferenciamento", faixa: "border-l-series-4", texto: "text-status-warning" },
  medicoes: { titulo: "Medições", faixa: "border-l-series-3", texto: "text-series-3" },
};

export function Sidebar({
  nome,
  cargo,
  isAdmin,
  counts,
  digepi = false,
}: {
  nome: string;
  cargo?: string | null;
  isAdmin: boolean;
  /** Função DIGEPI: o menu mostra só o Mapa de Recursos Hídricos. */
  digepi?: boolean;
  counts: {
    acoes: number;
    pendentesAprovacao: number;
    novasAcoesPendentes: number;
    sobreposicoesPendentes?: number;
    sugestoesUnidadePendentes?: number;
    vinculacaoPendentes?: number;
    termosPendentes?: number;
    novasExecucaoPendentes?: number;
    novasConcluidasPendentes?: number;
  };
}) {
  const pathname = usePathname();
  const [colapsada, setColapsada] = useState(false);

  const itens: NavItem[] = [
    // Verificações diárias
    { href: "/novas-acoes", label: "Novas Ações", icon: ClipboardCheck, count: counts.novasAcoesPendentes || undefined, grupo: "diarias" },
    { href: "/novas-em-execucao", label: "Novas em Execução", icon: PlayCircle, count: counts.novasExecucaoPendentes || undefined, grupo: "diarias" },
    { href: "/novas-concluidas", label: "Novas Concluídas", icon: CheckCircle2, count: counts.novasConcluidasPendentes || undefined, grupo: "diarias" },
    { href: "/termos", label: "Termos (Outros Docs)", icon: FileCheck2, count: counts.termosPendentes || undefined, grupo: "diarias" },
    { href: "/unidade-quantidade", label: "Unidade/Quantidade", icon: Ruler, count: counts.sugestoesUnidadePendentes || undefined, grupo: "diarias" },
    { href: "/analise-territorio", label: "Análise geral", icon: MapaIcon, grupo: "diarias" },
    { href: "/nova-analise-teste", label: "Nova análise em teste", icon: FlaskConical, grupo: "diarias" },
    // Retiradas
    { href: "/acoes-desconsideradas", label: "Ações desconsideradas", icon: EyeOff, grupo: "retiradas" },
    // Verificação SIAFE
    { href: "/siafe-duplicado", label: "SIAFE duplicado", icon: Copy, grupo: "siafe" },
    { href: "/acoes-nao-vinculadas", label: "Não vinculadas SIAFE", icon: Unlink, grupo: "siafe" },
    { href: "/vinculacao", label: "Vinculação SIAFE", icon: Link2, count: counts.vinculacaoPendentes || undefined, grupo: "siafe" },
    { href: "/configuracao-td", label: "Configuração de TD", icon: ListTree, grupo: "siafe" },
    // Georreferenciamento
    { href: "/arquivos-kml", label: "Buscador de KML SIMO", icon: MapPinned, grupo: "georef" },
    { href: "/sobreposicoes", label: "Sobreposições", icon: Layers, count: counts.sobreposicoesPendentes || undefined, adminOnly: true, grupo: "georef" },
    { href: "/verificacao-bairros", label: "Verificação de bairros", icon: MapPin, grupo: "georef" },
    { href: "/mapa-geral", label: "Mapa geral", icon: Route, adminOnly: true, grupo: "georef" },
    { href: "/pesquisa-ponto", label: "Pesquisa ponto", icon: LocateFixed, adminOnly: true, grupo: "georef" },
    { href: "/recursos-hidricos", label: "Recursos Hídricos", icon: Droplets, grupo: "georef" },
    // Medições
    { href: "/compatibilizacao-medicoes", label: "Compatibilização de medições", icon: Scale, grupo: "medicoes" },
    // Gestão
    { href: "/", label: "Dashboard Gestão", icon: LayoutGrid, grupo: "gestao" },
    { href: "/acoes", label: "Ações", icon: ClipboardList, count: counts.acoes, grupo: "gestao" },
    { href: "/orgaos", label: "Órgãos", icon: Building2, grupo: "gestao" },
    { href: "/historico", label: "Histórico", icon: History, grupo: "gestao" },
    { href: "/desempenho", label: "Desempenho", icon: BarChart3, adminOnly: true, grupo: "gestao" },
    { href: "/equipe", label: "Equipe", icon: Users, count: counts.pendentesAprovacao || undefined, adminOnly: true, grupo: "gestao" },
    { href: "/admin", label: "Administração", icon: ShieldCheck, adminOnly: true, grupo: "gestao" },
    { href: "/analise-concluidas", label: "Análise de obras concluídas", icon: Banknote, adminOnly: true, grupo: "gestao" },
    { href: "/analise-custos", label: "Análise de custos", icon: TrendingUp, adminOnly: true, grupo: "gestao" },
  ];

  const iniciais = nome
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");

  const visiveis = digepi ? itens.filter((item) => item.href === "/recursos-hidricos") : itens.filter((item) => !item.adminOnly || isAdmin);
  // Junta os itens vizinhos do mesmo grupo num bloco só.
  const blocos: { grupo?: GrupoMenu; itens: NavItem[] }[] = [];
  for (const item of visiveis) {
    const ultimo = blocos[blocos.length - 1];
    if (ultimo && ultimo.grupo === item.grupo) ultimo.itens.push(item);
    else blocos.push({ grupo: item.grupo, itens: [item] });
  }

  const itemDoMenu = (item: NavItem) => {
    const ativo = pathname === item.href;
    const Icon = item.icon;
    return (
      <Link
        key={item.label}
        href={item.href}
        className={`group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
          ativo ? "bg-series-1 text-white shadow-card" : "text-ink-secondary hover:bg-plane hover:text-ink-primary"
        }`}
        title={colapsada ? item.label : undefined}
      >
        <Icon size={18} strokeWidth={2} />
        {!colapsada && <span className="truncate">{item.label}</span>}
        {!colapsada && item.count ? (
          <span className={`ml-auto rounded-full px-2 py-0.5 text-xs font-semibold ${ativo ? "bg-white/20 text-white" : "bg-status-warning-bg text-status-warning"}`}>{item.count}</span>
        ) : null}
      </Link>
    );
  };

  return (
    <aside
      className={`sticky top-0 flex h-screen shrink-0 flex-col border-r border-black/5 bg-surface transition-all duration-200 ${
        colapsada ? "w-[76px]" : "w-64"
      }`}
    >
      <div className="flex items-center gap-3 px-5 py-5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-series-1 text-white">
          <RefreshCw size={18} strokeWidth={2.25} />
        </div>
        {!colapsada && (
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-ink-primary">Monitoramento</p>
            <p className="truncate text-xs text-ink-muted">de Obras</p>
          </div>
        )}
        <SobrePainel />
      </div>

      {!colapsada && (
        <div className="mx-4 mb-4 flex items-center gap-3 rounded-xl bg-plane p-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-series-1/10 text-xs font-semibold text-series-1">
            {iniciais || "?"}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-ink-primary">{nome}</p>
            <p className="truncate text-xs text-ink-muted">{cargo || "Equipe"}</p>
          </div>
        </div>
      )}

      <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 pb-2 [scrollbar-width:thin]">
        {!colapsada && (
          <p className="px-2 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
            Menu principal
          </p>
        )}
        {blocos.map((bloco, i) =>
          bloco.grupo ? (
            <div key={i} className={`my-2 rounded-xl border ${GRUPOS[bloco.grupo].destaque ? "border-l-[6px] border-series-6/30 bg-series-6/10 py-2 shadow-card" : "border-l-4 border-black/5 bg-plane/60 py-1.5"} ${GRUPOS[bloco.grupo].faixa} ${colapsada ? "px-0.5" : "px-1.5"}`}>
              {!colapsada && <p className={`px-2 pb-1 pt-0.5 font-semibold uppercase tracking-wide ${GRUPOS[bloco.grupo].destaque ? "text-xs font-bold" : "text-[10px]"} ${GRUPOS[bloco.grupo].texto}`}>{GRUPOS[bloco.grupo].titulo}</p>}
              <div className="space-y-1">{bloco.itens.map(itemDoMenu)}</div>
            </div>
          ) : (
            <div key={i} className="space-y-1">
              {bloco.itens.map(itemDoMenu)}
            </div>
          )
        )}
      </nav>

      <button
        onClick={() => setColapsada((v) => !v)}
        className="mx-3 mb-4 flex items-center justify-center gap-2 rounded-lg border border-black/5 py-2 text-xs font-medium text-ink-muted transition-colors hover:bg-plane hover:text-ink-primary"
      >
        {colapsada ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
        {!colapsada && "Recolher"}
      </button>
    </aside>
  );
}
