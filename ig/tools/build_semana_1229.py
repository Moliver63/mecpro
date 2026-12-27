# Semana 29/12/2026 a 04/01/2027. Reusa estilo e funcoes do build.py; rodar de dentro de ig/tools.
import os
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "build.py")).read()
head, tail = src.split("POSTS = [", 1)
exec(head)
render = 'os.makedirs("out", exist_ok=True)' + tail.split('os.makedirs("out", exist_ok=True)', 1)[1]

# Variacoes dentro da mesma paleta, pra semana nao ficar toda igual
V = {
 "base": "",
 "baixo": "<style>.glow{top:auto;right:auto;bottom:-320px;left:-350px;background:radial-gradient(circle,rgba(125,211,252,.22),transparent 65%)}.num{color:#7DD3FC}</style>",
 "faixa": "<style>body::before{content:'';position:absolute;left:0;top:0;bottom:0;width:22px;background:linear-gradient(#3B82F6,#7DD3FC)}.fix{border-color:#7DD3FC;background:rgba(125,211,252,.09)}.fix b{color:#7DD3FC}</style>",
 "azul": "<style>body{background:linear-gradient(165deg,#0B1020 45%,#15306B)}.item i{color:#7DD3FC}.fix{border-color:#7DD3FC;background:rgba(125,211,252,.10)}.fix b{color:#7DD3FC}</style>",
}
def S(v, *slides): return [V[v] + s for s in slides]
def SW(): return "<div class='cta ghost'>Arrasta pro lado →</div>"
def END(tag, title, txt, cta): return f"<div class='tag'>{tag}</div><h2>{title}</h2><p>{txt}</p><div class='cta'>{cta}</div>"
def BIG(t, p="", top=""): return top + f"<div class='big' style='margin-top:40px'>{t}</div>" + (f"<p>{p}</p>" if p else "")

H = "#metaads #trafegopago #marketingdigital #anunciosonline #mecproai"
HN = "#metaads #trafegopago #marketingdigital #natal #mecproai"

HN = "#metaads #trafegopago #marketingdigital #anunciosonline #mecproai"
POSTS = [
 dict(slug="2026-12-29-reveillon-5-erros", date="2026-12-29", kind="carousel", slides=S("faixa",
  "<div class='tag'>Réveillon no Meta Ads</div><h1>Anúncio de virada: <span class='hl'>5 erros</span> que custam caro</h1><p>O dia 31/12 cai numa quinta e o 01/01, numa sexta.</p>"+SW(),
  NUM("01","Oferta sem data final","Quem vê na sexta uma oferta que acabou na quinta se frustra.","Escreva a data e a hora finais no anúncio e na página."),
  NUM("02","Ninguém para atender","Mensagem sem resposta em 31/12 e 01/01 esfria o cliente.","Avise o horário de atendimento desses dias."),
  NUM("03","Orçamento sem limite","Campanha sem acompanhamento pode gastar mais do que você planejou.","Defina o orçamento diário que você aceita gastar sem olhar."),
  NUM("04","Anúncio de Natal ainda no ar","Texto de Natal em janeiro passa a impressão de abandono.","Troque o criativo ou pause os anúncios de Natal."),
  NUM("05","Link não testado","Link quebrado queima verba em poucas horas.","Clique no seu anúncio pelo celular e vá até o fim."),
  END("Sua vez","Qual desses erros você já cometeu?","Comenta o número e salva pra conferir antes da virada.","Comenta e salva")),
  caption="Anúncio de Réveillon tem erro que se repete todo ano: oferta sem data final, ninguém para atender, orçamento sem limite, texto de Natal ainda no ar e link sem teste.\n\nPasse pelos 5 antes da virada.\n\nQual desses erros você já cometeu? Comenta o número.\n\nSalva pra conferir na quinta.\n\n"+HN),
 dict(slug="2026-12-30-reels-3-combinados-31", date="2026-12-30", kind="reel", scenes=S("azul",
  BIG("Amanhã é 31/12. <span class='hl'>3 combinados</span> pro seu anúncio", top="<div class='tag'>Meta Ads</div>"),
  BIG("Qual anúncio <span class='hl'>roda</span> na virada?", "Escolha e pause o resto.", "<div class='num'>1</div>"),
  BIG("Quem <span class='hl'>responde</span> em 31/12 e 01/01?", "Combine horário e responsável.", "<div class='num'>2</div>"),
  BIG("Até quando vale a <span class='hl'>oferta</span>?", "Salva e comenta: qual falta resolver?", "<div class='num'>3</div>")),
  caption="Amanhã é 31/12.\n\nAntes de fechar o computador, combine qual anúncio roda na virada, quem responde as mensagens e até quando vale a oferta.\n\nQual dos três ainda falta resolver? Comenta o número.\n\nSalva pra conferir hoje.\n\n"+HN),
 dict(slug="2026-12-31-hoje-3-conferencias", date="2026-12-31", kind="image", slides=S("baixo",
  "<div class='tag'>Dica rápida</div><h1>Hoje é 31: <span class='hl'>3 conferências</span> antes da virada</h1>"+L([(1,"A oferta tem data final visível no anúncio e na página?"),(2,"O orçamento diário está no limite que você aceita?"),(3,"O aviso de horário de 01/01 está pronto?")])+FIX("Dois minutos agora evitam surpresa na sexta.")),
  caption="Dois minutos hoje evitam dor de cabeça amanhã.\n\nConfira a data final da oferta, o limite de gasto por dia e o aviso de horário de 01/01.\n\nVocê já conferiu os três? Comenta sim ou não.\n\nSalva pra usar no próximo feriado.\n\n"+HN),
 dict(slug="2027-01-01-reels-meta-2027", date="2027-01-01", kind="reel", scenes=S("faixa",
  BIG("Anúncios em 2027: <span class='hl'>3 perguntas</span> pra definir sua meta", top="<div class='tag'>Meta Ads</div>"),
  BIG("Qual <span class='hl'>ação</span> você quer receber?", "Venda, contato ou mensagem.", "<div class='num'>1</div>"),
  BIG("Quanto você <span class='hl'>investe</span> por mês?", "Defina um valor que cabe no caixa.", "<div class='num'>2</div>"),
  BIG("Quando você olha o <span class='hl'>relatório</span>?", "Salva e comenta: qual você já definiu?", "<div class='num'>3</div>")),
  caption="Meta de anúncio sem pergunta clara vira palpite.\n\nDefina qual ação você quer receber, quanto investe por mês e em que dia olha o relatório.\n\nQual dessas três você já definiu? Comenta o número.\n\nSalva pra planejar o ano.\n\n"+HN),
 dict(slug="2027-01-02-planejar-2027-5-passos", date="2027-01-02", kind="carousel", slides=S("azul",
  "<div class='tag'>Planejamento</div><h1>Anúncios em 2027: <span class='hl'>5 passos</span> pra começar organizado</h1><p>Leva meia hora e poupa o ano inteiro.</p>"+SW(),
  NUM("01","Um objetivo por campanha","Misturar objetivos confunde quem entrega o anúncio.","Escolha venda, contato ou mensagem pra cada campanha."),
  NUM("02","Orçamento do mês","Sem valor definido, a decisão vira ansiedade.","Anote quanto investe e divida pelos dias."),
  NUM("03","Três variações de criativo","Com uma versão só, você não compara nada.","Prepare ganchos diferentes pro mesmo público."),
  NUM("04","Dia fixo pro relatório","Olhar todo dia gera decisão por impulso.","Escolha um dia da semana e uma hora pra analisar."),
  NUM("05","Caderno de testes","Quem não anota repete o mesmo erro.","Registre o que testou e o que aprendeu."),
  END("Sua vez","Qual passo você costuma pular?","Comenta o número e salva pro seu planejamento.","Comenta e salva")),
  caption="Começar o ano com anúncio organizado poupa verba e dor de cabeça.\n\nUm objetivo por campanha, orçamento do mês, três variações de criativo, um dia fixo pro relatório e um caderno de testes.\n\nQual passo você costuma pular? Comenta o número.\n\nSalva pro seu planejamento de 2027.\n\n"+HN),
 dict(slug="2027-01-03-teste-3-regras", date="2027-01-03", kind="image", slides=S("faixa",
  "<div class='tag'>Dica rápida</div><h1>Testar anúncio: <span class='hl'>3 regras</span> pra não se enganar</h1>"+L([(1,"Mude uma coisa por vez: gancho, imagem ou texto"),(2,"Use o mesmo público e o mesmo orçamento"),(3,"Espere dados suficientes antes de decidir")])+FIX("Decidir com poucos cliques engana.")),
  caption="Teste mal feito dá conclusão errada.\n\nMude uma coisa por vez, mantenha público e orçamento iguais e espere dados suficientes antes de escolher o vencedor.\n\nO que você vai testar primeiro em 2027? Conta nos comentários.\n\nSalva pra seguir no próximo teste.\n\n"+HN),
 dict(slug="2027-01-04-produto-3-etapas", date="2027-01-04", kind="image", slides=S("base",
  "<div class='tag'>Produto</div><h1>Da ideia ao anúncio: <span class='hl'>3 etapas</span> da MecProAI</h1>"+L([(1,"Você escreve o briefing da campanha"),(2,"A IA cria a campanha de Meta Ads"),(3,"Verificações de qualidade antes de publicar, e a publicação no Meta")])+"<div class='cta'>Conheça: link na bio</div>"),
  caption="A MecProAI cria campanhas de Meta Ads com IA a partir de um briefing, passa por verificações de qualidade antes de publicar e publica no Meta.\n\nVocê conta o que vende, pra quem e qual o objetivo, e a plataforma cuida do resto do caminho.\n\nQual dessas etapas mais te dá trabalho hoje? Comenta aqui.\n\nSalva e vê no link da bio.\n\n"+HN),
]
render = render.replace('"-loop","1",', '"-loop","1","-framerate","30",')
exec(render)
