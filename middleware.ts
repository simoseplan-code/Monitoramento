import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { sessaoExpirada } from "@/lib/sessao";
import { origemConfiavel } from "@/lib/seguranca";

const ROTAS_PUBLICAS = ["/login", "/cadastro", "/pendente", "/esqueci-senha"];

export async function middleware(request: NextRequest) {
  // Rotas de API cuidam da própria autenticação/rate limit.
  if (request.nextUrl.pathname.startsWith("/api")) {
    // CSRF: pedido que altera dados só é aceito se vier do próprio painel.
    const altera = !["GET", "HEAD", "OPTIONS"].includes(request.method);
    if (altera && !origemConfiavel(request.headers.get("origin"), request.headers.get("host"))) {
      return NextResponse.json({ error: "Origem não permitida." }, { status: 403 });
    }
    return NextResponse.next();
  }

  // Link do e-mail de recuperação: a rota valida o código e abre a sessão por conta própria.
  if (request.nextUrl.pathname.startsWith("/auth/confirmar")) {
    return NextResponse.next();
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;
  const rotaPublica = ROTAS_PUBLICAS.some((r) => pathname.startsWith(r));

  if (!user) {
    if (rotaPublica) return response;
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  // Sessão velha demais: encerra e manda pro login (ver lib/sessao.ts).
  // A tela de nova senha (aberta pelo link do e-mail) não passa pela expiração de sessão:
  // quem esqueceu a senha costuma ter o último login velho. A troca em si exige a marca
  // assinada gravada pelo link, então uma sessão antiga sozinha não consegue trocar a senha.
  if (!pathname.startsWith("/redefinir-senha") && sessaoExpirada(user.last_sign_in_at)) {
    await supabase.auth.signOut();
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    const redirect = NextResponse.redirect(url);
    // O signOut limpou os cookies em `response` — leva junto no redirect.
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }

  // Usuário logado: verifica status de aprovação para liberar áreas internas.
  let { data: profile } = await supabase
    .from("profiles")
    .select("status, is_admin, trocar_senha")
    .eq("id", user.id)
    .single();
  // Banco ainda sem a coluna trocar_senha (migration 0063 não rodada): não trava ninguém.
  if (!profile) {
    const { data } = await supabase.from("profiles").select("status, is_admin").eq("id", user.id).single();
    profile = data ? { ...data, trocar_senha: false } : null;
  }

  // DIGEPI (status "digepi", SQL 0090): só o Mapa de Recursos Hídricos, a troca de senha e a saída.
  if (profile?.status === "digepi") {
    if (profile.trocar_senha) {
      if (pathname.startsWith("/trocar-senha")) return response;
      const url = request.nextUrl.clone();
      url.pathname = "/trocar-senha";
      url.search = "";
      return NextResponse.redirect(url);
    }
    if (pathname.startsWith("/recursos-hidricos") || pathname.startsWith("/trocar-senha") || pathname.startsWith("/redefinir-senha")) return response;
    const url = request.nextUrl.clone();
    url.pathname = "/recursos-hidricos";
    url.search = "";
    return NextResponse.redirect(url);
  }

  if (!profile || profile.status !== "aprovado") {
    if (pathname.startsWith("/pendente")) return response;
    const url = request.nextUrl.clone();
    url.pathname = "/pendente";
    return NextResponse.redirect(url);
  }

  // Senha resetada pelo admin: só libera o painel depois de criar a nova senha.
  if (profile.trocar_senha) {
    if (pathname.startsWith("/trocar-senha")) return response;
    const url = request.nextUrl.clone();
    url.pathname = "/trocar-senha";
    url.search = "";
    return NextResponse.redirect(url);
  }
  if (pathname.startsWith("/trocar-senha")) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    return NextResponse.redirect(url);
  }

  if ((pathname.startsWith("/admin") || pathname.startsWith("/desempenho") || pathname.startsWith("/equipe") || pathname.startsWith("/sobreposicoes") || pathname.startsWith("/analise-concluidas") || pathname.startsWith("/analise-custos") || pathname.startsWith("/mapa-geral") || pathname.startsWith("/pesquisa-ponto")) && !profile.is_admin) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    return NextResponse.redirect(url);
  }

  if (rotaPublica) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
