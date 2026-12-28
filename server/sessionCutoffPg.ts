import { getPool } from "./db";
import { criarCorteDeSessao, lojaDeCorteEmPg } from "./sessionCutoff";
import { log } from "./logger";

/** Instancia unica de producao (cache compartilhado entre o middleware e a rota que grava o corte). */
export const cortesDeSessao = criarCorteDeSessao(lojaDeCorteEmPg(getPool as any), {
  registrar: (msg) => log.warn("auth", msg),
});
