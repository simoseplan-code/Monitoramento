import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/layout/AppShell";
import { contarNovasAcoesPendentes } from "@/lib/novasAcoes";
import { PesquisaPonto } from "./PesquisaPonto";

// Pesquisa ponto: endereço (ou coordenada, ou clique no mapa) -> obras num raio de X metros. Só admin e chefe.
export default async function PesquisaPontoPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: profile } = await supabase.from("profiles").select("nome, cargo, is_admin").eq("id", user!.id).single();
  if (!profile?.is_admin) redirect("/");

  const [{ count: totalAcoes }, { count: pendentesAprovacao }, novasAcoesPendentes] = await Promise.all([
    supabase.from("obras").select("id_acao", { count: "exact", head: true }),
    supabase.from("profiles").select("id", { count: "exact", head: true }).eq("status", "pendente"),
    contarNovasAcoesPendentes(supabase),
  ]);

  return (
    <AppShell
      nome={profile?.nome ?? "Usuário"}
      cargo={profile?.cargo}
      isAdmin
      counts={{ acoes: totalAcoes ?? 0, pendentesAprovacao: pendentesAprovacao ?? 0, novasAcoesPendentes }}
      titulo="Pesquisa ponto"
      subtitulo="Digite um endereço (ou coordenada, ou clique no mapa) e veja as obras com traçado dentro do raio"
    >
      <PesquisaPonto />
    </AppShell>
  );
}
