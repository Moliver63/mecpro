/** Esqueleto de carregamento: ocupa o lugar do conteúdo para a tela nunca ficar em branco. */
const base = { background: "linear-gradient(90deg, var(--border) 25%, rgba(0,0,0,.04) 50%, var(--border) 75%)", backgroundSize: "200% 100%", animation: "esqueleto 1.4s ease-in-out infinite", borderRadius: 12 } as const;

export function Esqueleto({ altura = 16, largura = "100%" }: { altura?: number; largura?: number | string }) {
  return <div aria-hidden style={{ ...base, height: altura, width: largura }} />;
}

export function EsqueletoDeCartoes({ quantidade = 3, rotulo = "Carregando" }: { quantidade?: number; rotulo?: string }) {
  return (
    <div role="status" aria-label={rotulo} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: 16 }}>
      <style>{"@keyframes esqueleto{0%{background-position:200% 0}100%{background-position:-200% 0}}"}</style>
      {Array.from({ length: quantidade }).map((_, i) => (
        <div key={i} style={{ background: "white", border: "1px solid var(--border)", borderRadius: 16, padding: 24, display: "grid", gap: 12 }}>
          <Esqueleto altura={42} largura={42} />
          <Esqueleto altura={18} largura="70%" />
          <Esqueleto altura={12} largura="45%" />
        </div>
      ))}
    </div>
  );
}
