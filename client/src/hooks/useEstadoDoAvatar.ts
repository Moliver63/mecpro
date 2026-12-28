import { useEffect, useRef, useState } from "react";
import type { EstadoDoAvatar } from "@/lib/avatarConfig";
import {
  DURACAO_ACENANDO_MS, DURACAO_COMEMORANDO_MS, campanhaFicouPronta, duracaoDaFala, estadoDoAvatar, respostaChegou,
  type MensagemDoAvatar,
} from "@/lib/avatarEstado";

const INTERVALO_DO_SERVIDOR_MS = 4000;

/** Liga o avatar ao fluxo real do chat de criação de campanha. */
export function useEstadoDoAvatar(opcoes: { aberto: boolean; carregando: boolean; ultimaMensagem?: MensagemDoAvatar | null }): EstadoDoAvatar {
  const { aberto, carregando, ultimaMensagem } = opcoes;
  const [acenando, setAcenando] = useState(false);
  const [falando, setFalando] = useState(false);
  const [comemorando, setComemorando] = useState(false);
  const [servidorGerando, setServidorGerando] = useState(false);
  const eraCarregando = useRef(carregando);
  const ultimaConclusao = useRef<number | null | undefined>(undefined);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout> | undefined>>({});

  const por = (nome: string, set: (v: boolean) => void, ms: number) => {
    set(true);
    if (timers.current[nome]) clearTimeout(timers.current[nome]);
    timers.current[nome] = setTimeout(() => set(false), ms);
  };

  // Abriu o chat: acena.
  useEffect(() => { if (aberto) por("acenando", setAcenando, DURACAO_ACENANDO_MS); else setAcenando(false); }, [aberto]);

  // O assistente acabou de responder: fala pelo tempo proporcional ao texto; campanha criada na resposta: comemora.
  useEffect(() => {
    const r = respostaChegou(eraCarregando.current, carregando, ultimaMensagem);
    eraCarregando.current = carregando;
    if (!r.fala) return;
    por("falando", setFalando, duracaoDaFala(r.texto));
    if (r.campanhaPronta) por("comemorando", setComemorando, DURACAO_COMEMORANDO_MS);
  }, [carregando, ultimaMensagem]);

  // Estado da geração no servidor: pensando enquanto roda, comemorando quando uma campanha termina.
  useEffect(() => {
    if (!aberto) return;
    let vivo = true;
    ultimaConclusao.current = undefined;
    const ler = async () => {
      if (typeof document !== "undefined" && document.hidden) return;
      try {
        const r = await fetch("/api/campaigns/generation-activity", { credentials: "include", cache: "no-store" });
        const j = r.ok ? await r.json() : null;
        if (!vivo || !j) return;
        setServidorGerando(!!j.gerando);
        if (campanhaFicouPronta(ultimaConclusao.current, j.concluidaEm)) por("comemorando", setComemorando, DURACAO_COMEMORANDO_MS);
        ultimaConclusao.current = j.concluidaEm ?? null;
      } catch { /* sem rede: mantém o estado atual */ }
    };
    void ler();
    const t = setInterval(ler, INTERVALO_DO_SERVIDOR_MS);
    return () => { vivo = false; clearInterval(t); setServidorGerando(false); };
  }, [aberto]);

  useEffect(() => () => { for (const t of Object.values(timers.current)) if (t) clearTimeout(t); }, []);

  return estadoDoAvatar({ acenando, falando, comemorando, pensando: carregando || servidorGerando });
}
