# Pausar campanhas Upgraded Smart+ do TikTok pelo MecProAI

## Problema
`set_tiktok_status` falha em 29/11 nas campanhas 1883023824372786, 1883023204769809 e 1883016802913346:
`TikTok [adgroup/status/update/] 40002: This API does not support Upgraded Smart Plus ads.`
Como `mudarStatusTikTok` (server/tiktokPublicar.ts) atualiza grupo antes da campanha, a campanha nunca é pausada.

## Mudança
Quando o TikTok recusa os endpoints comuns por ser Smart+, o status é aplicado só na campanha por
`smart_plus/campaign/status/update/` (corpo: advertiser_id, campaign_ids, operation_status).
Falha listada em `error_list` vira erro, e o sucesso só é declarado após reler o status em `campaign/get/`. Outros erros continuam subindo sem segunda tentativa.
A resposta do MCP informa que só a campanha mudou. Vale para qualquer cliente, em ENABLE e DISABLE
(ENABLE continua exigindo confirmadoPeloUsuario=true).

## Fora do escopo
Tela TikTokCampaigns, orçamento, publicação, grupos e anúncios Smart+.
