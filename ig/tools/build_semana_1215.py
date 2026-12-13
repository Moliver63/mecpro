# Semana 15 a 21/12/2026. Reusa estilo e funcoes do build.py; rodar de dentro de ig/tools.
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
 dict(slug="2026-12-15-natal-ultima-revisao", date="2026-12-15", kind="carousel", slides=S("faixa",
  "<div class='tag'>Natal no Meta Ads</div><h1>5 pontos pra revisar na campanha <span class='hl'>antes do último fim de semana</span></h1><p>O Natal cai na sexta, 25/12.</p>"+SW(),
  NUM("01","Prazo de entrega","Quem compra presente precisa saber se chega a tempo.","Escreva no anúncio só a data que você consegue cumprir."),
  NUM("02","Data final da oferta","Oferta sem fim definido confunde quem vê depois.","Diga até quando vale, no texto e na página."),
  NUM("03","Estoque ou agenda","Anunciar o que acabou gasta verba e frustra o cliente.","Confira o que ainda pode vender e pause o resto."),
  NUM("04","Atendimento","Mensagem parada esfria a venda, ainda mais em semana corrida.","Defina quem responde e em quais horários."),
  NUM("05","Caminho no celular","Link lento ou quebrado derruba um anúncio bom.","Clique no seu anúncio e vá até o fim da compra."),
  END("Sua vez","Qual desses ainda falta aí?","Comenta o número e salva pra revisar hoje.","Comenta e salva")),
  caption="Antes do último fim de semana de compras, vale revisar a campanha de Natal.\n\nPrazo, data final, estoque, atendimento e link no celular.\n\nQual desses ainda falta aí? Comenta o número e salva o post.\n\n"+HN),
 dict(slug="2026-12-16-data-de-termino", date="2026-12-16", kind="image", slides=S("baixo",
  "<div class='tag'>Dica rápida</div><h1>Anúncio de Natal precisa de <span class='hl'>data pra acabar</span></h1>"+L([(1,"Abra o conjunto de anúncios"),(2,"Defina a data e a hora de término"),(3,"Use o último momento em que você ainda cumpre a oferta")])+FIX("Anote na agenda a hora de trocar o criativo ou pausar de vez.")),
  caption="Oferta de Natal rodando no dia 26 gasta verba e gera mensagem de cliente frustrado.\n\nDefina o término do anúncio agora, enquanto você lembra.\n\nVocê programa o fim ou pausa na mão? Comenta aqui.\n\nSalva pra usar nas próximas datas.\n\n"+HN),
 dict(slug="2026-12-17-reels-13", date="2026-12-17", kind="reel", scenes=S("azul",
  BIG("A 2ª parcela do 13º sai até <span class='hl'>sexta, 18/12</span>. Seu anúncio está pronto?", top="<div class='tag'>Meta Ads</div>"),
  BIG("Oferta que se entende <span class='hl'>de primeira</span>", "Produto, preço e prazo sem enrolação.", "<div class='num'>1</div>"),
  BIG("Prazo de entrega <span class='hl'>confirmado</span>", "Prometa só o que dá pra cumprir.", "<div class='num'>2</div>"),
  BIG("Alguém <span class='hl'>pra responder</span>", "Salva e comenta: já revisou?", "<div class='num'>3</div>")),
  caption="A segunda parcela do 13º precisa ser paga até sexta, 18/12.\n\nAntes disso, revise oferta, prazo de entrega e atendimento.\n\nSeu anúncio já está pronto? Comenta sim ou não.\n\nSalva pra conferir hoje.\n\n"+HN),
 dict(slug="2026-12-18-produto-do-briefing-ao-meta", date="2026-12-18", kind="image", slides=S("base",
  "<div class='tag'>Produto</div><h1>Do briefing ao <span class='hl'>anúncio no Meta</span></h1>"+L([(1,"Você conta o que vende e pra quem"),(2,"A IA cria a campanha a partir do briefing"),(3,"A campanha passa por verificações de qualidade"),(4,"Depois é publicada no Meta")])+"<div class='cta'>Conheça: link na bio</div>"),
  caption="A MecProAI cria campanhas de Meta Ads com IA a partir de um briefing, passa por verificações de qualidade antes de publicar e publica no Meta.\n\nLink na bio pra conhecer.\n\nQual etapa de uma campanha mais toma seu tempo hoje? Comenta aqui.\n\nSalva pra lembrar quando for criar a próxima.\n\n"+H),
 dict(slug="2026-12-19-reels-ultimo-fim-de-semana", date="2026-12-19", kind="reel", scenes=S("baixo",
  BIG("Último fim de semana antes do Natal. <span class='hl'>3 checagens</span> rápidas", top="<div class='tag'>Natal</div>"),
  BIG("O prazo do anúncio <span class='hl'>ainda vale?</span>", "Se a entrega não chega mais, troque o texto.", "<div class='num'>1</div>"),
  BIG("Seu <span class='hl'>horário</span> está visível?", "Diga quando a loja atende hoje e amanhã.", "<div class='num'>2</div>"),
  BIG("O produto <span class='hl'>ainda tem?</span>", "Salva e comenta: qual você vai checar?", "<div class='num'>3</div>")),
  caption="Último fim de semana antes do Natal.\n\nConfira se o prazo do anúncio ainda vale, se o horário está claro e se o produto ainda está disponível.\n\nQual dos três você vai checar primeiro? Comenta o número.\n\nSalva pra rever antes de abrir.\n\n"+HN),
 dict(slug="2026-12-20-prazo-acabou", date="2026-12-20", kind="carousel", slides=S("azul",
  "<div class='tag'>Semana do Natal</div><h1>A entrega não chega mais? <span class='hl'>4 caminhos</span> pro seu anúncio</h1><p>Vale usar os que o seu negócio já oferece.</p>"+SW(),
  NUM("01","Retirada no local","O cliente compra pela internet e busca quando puder.","Informe endereço, dias e horário de retirada."),
  NUM("02","Entrega na região","Quem está perto ainda pode receber a tempo.","Anuncie só para a área que você consegue atender."),
  NUM("03","Vale-presente","Resolve pra quem deixou pra última hora.","Explique como recebe, como usa e até quando vale."),
  NUM("04","Entrega depois do Natal","Alguns clientes aceitam esperar se souberem antes.","Deixe a nova data clara antes da compra."),
  END("Sua vez","Qual desses você consegue oferecer?","Comenta o número e salva pra ajustar o anúncio.","Comenta e salva")),
  caption="Quando a entrega já não chega a tempo, o anúncio precisa mudar.\n\nRetirada, entrega na região, vale-presente ou envio depois do Natal, sempre avisando antes da compra.\n\nQual desses o seu negócio consegue oferecer? Comenta o número.\n\nSalva pra ajustar sua campanha.\n\n"+HN),
 dict(slug="2026-12-21-antes-do-feriado", date="2026-12-21", kind="image", slides=S("faixa",
  "<div class='tag'>Dica rápida</div><h1>Antes do feriado, veja o que vai ficar <span class='hl'>rodando sozinho</span></h1>"+L([(1,"Quais campanhas continuam ativas em 24 e 25/12"),(2,"Quanto cada uma pode gastar por dia"),(3,"Quem vai responder as mensagens")])+FIX("Pause o que ninguém vai conseguir atender.")),
  caption="Feriado chega e muito anúncio continua gastando sem ninguém olhar.\n\nRevise o que fica ativo, o limite de gasto e quem responde.\n\nVocê deixa campanha rodando no Natal? Comenta sim ou não.\n\nSalva pra revisar antes do dia 24.\n\n"+HN),
]
# -framerate 30 no input: sem isso o reel de 4 cenas sai com 10,4 s em vez de 12,5 s
render = render.replace('"-loop","1",', '"-loop","1","-framerate","30",')
exec(render)
