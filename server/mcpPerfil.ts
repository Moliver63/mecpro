import { ErroDePerfil } from "../shared/profileValidation";

type Resultado = { content: Array<{ type: "text"; text: string }>; isError?: true };

export interface DepsPerfilMcp {
  getProjectById: (id: number) => Promise<any>;
  upsertClientProfile: (dados: any) => Promise<unknown>;
}

export function normalizarSite(bruto: unknown): string | undefined {
  const raw = String(bruto || "").trim();
  if (!raw) return undefined;
  if (/^https?:\/\//i.test(raw)) return raw.replace(/^http:\/\//i, "https://");
  const lower = raw.toLowerCase().replace(/\s+/g, "");
  if (/^[a-z0-9][a-z0-9._-]*\.[a-z]{2,}(\/.*)?$/.test(lower)) return `https://${lower}`;
  return raw;
}

/**
 * Corpo da tool `set_client_profile`. Perfil invalido (ErroDePerfil: nome vazio, campo obrigatorio) volta como
 * resposta de erro com a mensagem em portugues, igual ao dono-nao-confere; erro inesperado continua subindo.
 */
export async function salvarPerfilPeloMcp(deps: DepsPerfilMcp, userId: number, input: any): Promise<Resultado> {
  const project: any = await deps.getProjectById(input.projectId);
  if (!project || project.userId !== userId) {
    return { content: [{ type: "text", text: `Projeto ${input.projectId} não encontrado ou não pertence a este usuário.` }], isError: true };
  }
  try {
    await deps.upsertClientProfile({ ...input, websiteUrl: normalizarSite(input.websiteUrl) });
  } catch (e) {
    if (e instanceof ErroDePerfil) {
      return { content: [{ type: "text", text: `Perfil não salvo: ${e.message}` }], isError: true };
    }
    throw e;
  }
  return { content: [{ type: "text", text: `Perfil do cliente salvo para o projeto ${input.projectId} (${project.name}).` }] };
}
