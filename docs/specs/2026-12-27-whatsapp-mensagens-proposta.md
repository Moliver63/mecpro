# Proposta: mensagens por WhatsApp no MecProAI

Status: PROPOSTA, nada implementado. A tela /messages continua "Em breve". DECISÃO DO MICHEL em cada ponto marcado.

## O que seria
Responder e acompanhar conversas de leads dentro do MecProAI, por qualquer cliente, sobre a conta de WhatsApp dele.

## Caminho oficial
Somente a WhatsApp Business Platform (Cloud API) da Meta. Nada de automação de WhatsApp Web, número pessoal ou biblioteca não oficial: viola os termos e derruba o número.

## O que precisa existir
1. Conta WhatsApp Business (WABA) dentro do Business Manager do cliente, com verificação do negócio.
2. Um número de telefone dedicado por cliente, que não esteja em uso no app WhatsApp comum (ou migrado).
3. Permissões Meta do app: whatsapp_business_management e whatsapp_business_messaging, com App Review aprovado. Hoje o app não pede essas permissões. DECISÃO DO MICHEL: abrir o App Review.
4. Conexão por autorização, seguindo a spec 2026-12-07 (um provedor novo em `server/connections/`, token por projeto, `resolverConexao` como leitor único, dono sem passe de admin).
5. Webhook de entrada (mensagens e status), com validação de assinatura, idempotência por id de mensagem e limite de taxa.
6. Modelos (templates) aprovados pela Meta para iniciar conversa fora da janela de 24 horas. Dentro da janela, texto livre.
7. Tela de conversa: lista de contatos, histórico, envio, estados de entrega, janela de 24 h visível, estados de carregando, vazio, erro e sucesso.
8. Opt-in e opt-out do contato (LGPD): registrar origem do consentimento, respeitar "parar".

## Custo
- Meta cobra por conversa/mensagem de modelo, por categoria (marketing, utilidade, autenticação, serviço) e por país. Tabela muda; conferir a oficial antes de precificar. DECISÃO DO MICHEL: repassar ao cliente, embutir no plano ou cobrar por uso.
- Custo próprio: armazenamento do histórico, fila de envio, suporte.

## Riscos
- Qualidade do número: denúncias e bloqueios reduzem o limite de envio.
- Mensagem automática de IA responde em nome do cliente: exigir confirmação do cliente antes de qualquer envio e nunca inventar fatos (Fact Guard vale aqui também).
- Dado pessoal de leads de vários clientes: isolamento por projeto, sem cruzar clientes.

## Fases sugeridas
1. Decidir permissões, custo e número (este documento).
2. Conexão do WABA e recebimento de mensagens (somente leitura).
3. Envio manual com modelos aprovados.
4. Sugestão de resposta por IA, sempre com confirmação humana.

## Decisões abertas
- Abrir o App Review da Meta agora?
- Modelo de cobrança do custo por mensagem.
- Começar só com leitura (fase 2) ou esperar o pacote completo?
