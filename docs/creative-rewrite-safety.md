# Creative rewrite safety

The enrichment path passes the same CampaignFacts used by the final Fact Guard
to the rewrite loop. Current generated copy is explicitly not a fact source.
Visual observations can guide copy but do not prove delivery, price or scarcity.
An empty verifiedFacts list is not an exemption from universal claim checks.

Rewrites accept only five text fields through a strict Zod schema. Lengths,
placeholders and Fact Guard are checked before adoption. Matching text aliases
are synchronized on a clone; IDs, media and cover ordering are not editable by
the rewrite response. Conflicting alternate copy-bank entries still block.

At most two application-level rewrite attempts are made per card. Provider-level
retries remain bounded by the existing provider code. Errors record their cause
with credential redaction. Persistent factual conflicts stop before image work;
the final campaign guard remains in place after subsequent transformations.

Cloudflare images are cached and added to the approved library only after RAG
approval. Pending, rejected or failed validation returns no Cloudflare image to
the caller, which may use its existing fallback flow. This does not redesign or
certify every fallback provider. RAG thresholds were not lowered.

Reference: https://ai.google.dev/gemini-api/docs/structured-output
Structured JSON does not guarantee semantic correctness; application validation
is required. This patch uses local schema validation with the existing JSON mode,
not a new provider or SDK migration.

Local regression tests do not certify live provider behavior. Production smoke
testing with the actual campaign is still needed; no Meta publication is part
of these tests. Missing facts must be collected from the user, not fabricated.

## Campos opcionais vazios e nulos (2026-11-20, atualizado 2026-12-27)

`pain`, `solution`, `script`, `shortDescription` e `bodyText` sao opcionais no schema.
Quando o provedor os devolve vazios (`"pain": ""`) ou nulos (`"script": null`), ou
nao os envia, contam como nao enviados: nao geram `CREATIVE_REPAIR_REQUIRED` nem
pedido de conserto por IA, e o texto nao e inventado. Decisao do Michel (27/12):
para esses campos, nulo ou ausente passa; texto vazio (`""`) em `bodyText` barra,
porque um corpo de anuncio em branco nao e "nao enviado", e um defeito.
`headline`, `description`, `copy`, `hook` e `cta` seguem obrigatorios, inclusive
contra `null`. Codigo: `CAMPOS_OPCIONAIS_NULL_OK` em `server/creativeRewriteGuard.ts`.
Caso real: campanha da Shadia Hasan, Groq devolveu os quatro criativos sem
`pain`/`solution` e, com Gemini 403 e Cloudflare 410, nao havia quem consertasse;
a geracao era barrada por um campo que nao e exigido.

## Roteiro de card de vídeo (2026-12-27)

`script` é opcional em anúncio comum (nulo ou ausente passa). Em card de **vídeo**
(`format`, `type`, `mediaType` ou `creativeType` com vídeo, reels ou stories) o
roteiro é a própria peça: se vier nulo ou vazio, só aquele card é reparado
(`repararRoteiros`, campo `script`, no máximo `REPAROS_DE_ROTEIRO_MAX` = 2
tentativas por card, sem tocar nos outros cards, na mídia nem na ordem). Se
ainda faltar, a geração falha com `card N: script: roteiro ausente (obrigatorio
em anuncio de video)`, que traduz para a mensagem fixa de reparo em
`shared/generationErrors.ts`. O roteiro nunca é inventado fora do reparo por IA, que
passa pelo Fact Guard como qualquer outro campo.

### Como o gerador marca o card como video

A regra do roteiro nao depende de a IA ter escrito "Video" por extenso. `enrichCreativesWithScoresAndImages` chama `gravarMidiaDosCards` na entrada e grava `mediaType` (`video`, `image` ou `carousel`) em todo card. Ordem de decisao em `midiaDoCard`: o que o proprio card declara (`mediaType`, `creativeType`, `format`, `type`) vence; so na falta disso vale o formato que o usuario pediu (`mediaFormat`; "mixed" nao decide). "Stories 9:16" sozinho nao decide: pode ser imagem estatica ou video, e imagem nao exige roteiro. Um `mediaType` valido ja existente nunca e trocado.

### Midia real enviada decide, nunca o rotulo da IA (decisao do Michel, 27/12/2026)

Quando o cliente envia fotos reais (`realImages`), todo card sai com `mediaType` "image" (ou "carousel", se o proprio card for carrossel), mesmo que a IA tenha escrito "Reels" ou "Video" no `format`. Foto real nunca exige roteiro. So na falta de midia real vale o rotulo do card e, depois, o formato pedido. Video real enviado entra no fluxo de publicacao (`upload_creative_video`), depois da geracao, e nao passa por esta regra.

