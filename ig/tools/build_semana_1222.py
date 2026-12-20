# Semana 22 a 28/12/2026. Reusa estilo e funcoes do build.py; rodar de dentro de ig/tools.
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

POSTS = [
 dict(slug="2026-12-22-pausar-ou-manter", date="2026-12-22", kind="carousel", slides=S("faixa",
  "<div class='tag'>Natal no Meta Ads</div><h1>Pausar ou manter a campanha no feriado? <span class='hl'>4 perguntas</span> pra decidir</h1><p>O Natal cai na sexta, 25/12.</p>"+SW(),
  NUM("01","Alguém responde?","Mensagem sem resposta esfria o cliente, mesmo em dia de festa.","Se ninguém vai atender, pause ou avise o horário."),
  NUM("02","A oferta vale até quando?","Anúncio com prazo vencido confunde quem vê.","Troque o texto ou pause no dia em que a oferta acaba."),
  NUM("03","O estoque aguenta?","Vender o que não tem gera cancelamento e cliente chateado.","Pause os anúncios dos itens que acabaram."),
  NUM("04","O limite de gasto está definido?","Campanha sem acompanhamento pode gastar mais do que você planejou.","Defina o orçamento diário que você aceita gastar sem olhar."),
  END("Sua vez","Você pausa ou mantém no Natal?","Comenta pausa ou mantém e salva pra decidir até o dia 24.","Comenta e salva")),
  caption="Campanha rodando no feriado precisa de decisão, não de esquecimento.\n\nResponda as 4 perguntas e escolha: pausar ou manter.\n\nVocê pausa ou mantém no Natal? Comenta aqui.\n\nSalva pra decidir até o dia 24.\n\n"+HN),
 dict(slug="2026-12-23-reels-combinados-24", date="2026-12-23", kind="reel", scenes=S("azul",
  BIG("Amanhã é 24/12. <span class='hl'>3 combinados</span> antes de fechar o computador", top="<div class='tag'>Meta Ads</div>"),
  BIG("Quem <span class='hl'>responde</span> as mensagens?", "Combine horário e responsável.", "<div class='num'>1</div>"),
  BIG("Qual o <span class='hl'>limite de gasto</span> por dia?", "Defina e confira de novo.", "<div class='num'>2</div>"),
  BIG("Qual anúncio <span class='hl'>pausar</span> hoje?", "Salva e comenta: qual você pausa?", "<div class='num'>3</div>")),
  caption="Amanhã é véspera de Natal.\n\nAntes de fechar o computador, combine quem responde, defina o limite de gasto e pause o que não dá pra atender.\n\nQual dos três você ainda não resolveu? Comenta o número.\n\nSalva pra conferir hoje.\n\n"+HN),
 dict(slug="2026-12-24-horario-de-atendimento", date="2026-12-24", kind="image", slides=S("baixo",
  "<div class='tag'>Dica rápida</div><h1>Avise seu <span class='hl'>horário de atendimento</span> no feriado</h1>"+L([(1,"Escreva o horário de 24, 25 e 26/12"),(2,"Deixe o aviso na resposta automática ou na mensagem de boas-vindas"),(3,"Confira se o link do anúncio leva pra onde o cliente espera")])+FIX("Quem sabe quando será respondido espera melhor.")),
  caption="Quem chama no feriado e não sabe quando será respondido pode desistir.\n\nAvise os horários de 24, 25 e 26/12 onde o cliente entra em contato.\n\nVocê já deixou o aviso pronto? Comenta sim ou não.\n\nSalva pra usar no Ano Novo também.\n\n"+HN),
 dict(slug="2026-12-25-produto-briefing-4-itens", date="2026-12-25", kind="image", slides=S("base",
  "<div class='tag'>Produto</div><h1>O que entra num <span class='hl'>bom briefing</span> de campanha</h1>"+L([(1,"O que você vende"),(2,"Pra quem você vende"),(3,"Como o cliente compra ou chama"),(4,"O objetivo: venda, contato ou mensagem")])+"<div class='cta'>Conheça: link na bio</div>"),
  caption="A MecProAI cria campanhas de Meta Ads com IA a partir de um briefing, passa por verificações de qualidade antes de publicar e publica no Meta.\n\nPor isso o briefing importa: o que vende, pra quem, como o cliente compra e qual o objetivo.\n\nQual dessas informações é mais difícil de explicar? Comenta aqui.\n\nSalva e vê no link da bio.\n\n"+H),
 dict(slug="2026-12-26-reels-relatorio-pos-natal", date="2026-12-26", kind="reel", scenes=S("baixo",
  BIG("Natal passou. <span class='hl'>O que olhar</span> no relatório", top="<div class='tag'>Meta Ads</div>"),
  BIG("Compare com a <span class='hl'>semana anterior</span>", "Dia de feriado foge do padrão.", "<div class='num'>1</div>"),
  BIG("Veja o <span class='hl'>custo por resultado</span>", "Mesma métrica, mesmo período.", "<div class='num'>2</div>"),
  BIG("Mantenha o que <span class='hl'>funcionou</span>", "Salva e comenta: o que você mantém?", "<div class='num'>3</div>")),
  caption="Depois do Natal, o relatório conta uma história diferente da de um dia comum.\n\nCompare com a semana anterior, olhe o custo por resultado e mantenha o que funcionou.\n\nO que você vai manter? Comenta aqui.\n\nSalva pra olhar com calma.\n\n"+HN),
 dict(slug="2026-12-27-reveillon-defina-ate-terca", date="2026-12-27", kind="image", slides=S("faixa",
  "<div class='tag'>Dica rápida</div><h1>Réveillon e Ano Novo: <span class='hl'>defina até terça</span></h1>"+L([(1,"O que roda em 31/12 e 01/01"),(2,"Quem atende nesses dias"),(3,"A data final de cada oferta")])+FIX("Quem planeja na terça não corre na quinta.")),
  caption="O dia 31/12 cai numa quinta e o 01/01, numa sexta.\n\nDefina até terça o que roda, quem atende e quando cada oferta acaba.\n\nSeu anúncio de Ano Novo já está pronto? Comenta sim ou não.\n\nSalva pra não esquecer.\n\n"+H),
 dict(slug="2026-12-28-primeira-campanha-2027", date="2026-12-28", kind="carousel", slides=S("azul",
  "<div class='tag'>Checklist</div><h1>Primeira campanha de 2027: <span class='hl'>5 itens</span> pra conferir antes de publicar</h1><p>Leva 5 minutos.</p>"+SW(),
  NUM("01","Objetivo definido","Venda, contato ou mensagem muda quem o Meta procura.","Escolha pela ação que você quer receber."),
  NUM("02","Público e região","Anunciar pra todo mundo dilui a verba.","Defina onde o cliente mora e quem você atende."),
  NUM("03","Oferta com prazo claro","Quem vê precisa entender o que é e até quando vale.","Escreva a data final no anúncio e na página."),
  NUM("04","Mais de um criativo","Com uma versão só, você não compara nada.","Suba variações com ganchos diferentes."),
  NUM("05","Caminho testado no celular","Link quebrado queima orçamento.","Clique no seu anúncio e vá até o fim."),
  END("Quer o PDF?","Manda <span class='hl'>CHECKLIST</span> no direct","O checklist completo chega por mensagem.","Manda CHECKLIST no direct")),
  caption="Antes de publicar a primeira campanha de 2027, confira esses 5 itens.\n\nQuer o checklist completo em PDF? Manda a palavra CHECKLIST no direct.\n\nQual desses você mais esquece? Comenta o número.\n\nSalva o post pra usar na hora de publicar.\n\n"+H),
]
render = render.replace('"-loop","1",', '"-loop","1","-framerate","30",')
exec(render)
