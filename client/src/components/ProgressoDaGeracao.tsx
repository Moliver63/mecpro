import { useEffect, useState } from "react";

export type Andamento = { etapa: string | null; indice: number; total: number; rotulo: string; percentual: number };

/** Consulta a etapa real da geração enquanto `ativo`. Nunca inventa porcentagem: sem resposta, mostra só "Iniciando". */
export function useAndamentoDaGeracao(projectId: number, desde: number, ativo: boolean): Andamento | null {
  const [a, setA] = useState<Andamento | null>(null);
  useEffect(() => {
    if (!ativo) { setA(null); return; }
    let vivo = true;
    const ler = async () => {
      try {
        const r = await fetch(`/api/campaigns/generation-status?projectId=${projectId}&after=${desde}`, { credentials: "include" });
        const j = r.ok ? await r.json() : null;
        if (vivo && j?.estado === "gerando" && typeof j.percentual === "number") setA(j);
      } catch { /* mantém a última etapa conhecida */ }
    };
    const t0 = setTimeout(ler, 800);
    const t = setInterval(ler, 2500);
    return () => { vivo = false; clearTimeout(t0); clearInterval(t); };
  }, [projectId, desde, ativo]);
  return a;
}

export function ProgressoDaGeracao({ andamento }: { andamento: Andamento | null }) {
  const a = andamento ?? { indice: 0, total: 5, rotulo: "Iniciando a geração", percentual: 5 };
  return (
    <div role="status" aria-live="polite" style={{ marginTop: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 6 }}>
        <span style={{ fontWeight: 600 }}>{a.rotulo}</span>
        <span style={{ color: "var(--muted)" }}>{a.indice > 0 ? `Etapa ${a.indice} de ${a.total}` : "Preparando"}</span>
      </div>
      <div style={{ height: 6, borderRadius: 999, background: "var(--border)", overflow: "hidden" }}>
        <div style={{ width: `${a.percentual}%`, height: "100%", background: "var(--green)", transition: "width .6s ease" }} />
      </div>
    </div>
  );
}
