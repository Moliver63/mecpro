# Semana 01 a 07/12/2026. Reusa estilo e funcoes do build.py; rodar de dentro de ig/tools.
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
 dict(slug="2026-12-01-reels-pos-black", date="2026-12-01", kind="reel", scenes=S("base",
  BIG("Antes da campanha de Natal, <span class='hl'>olhe sua Black Friday</span>", top="<div class='tag'>Pós Black Friday</div>"),
  BIG("Qual anúncio trouxe <span class='hl'>venda ou conversa?</span>", "Curtida sozinha não paga a conta.", "<div class='num'>1</div>"),
  BIG("Qual oferta o público <span class='hl'>entendeu mais rápido?</span>", "Comece o Natal por ela.", "<div class='num'>2</div>"),
  BIG("<span class='hl'>Salva</span> e anote as respostas antes de criar o próximo anúncio")),
  caption="A Black Friday deixou pistas pro seu Natal.\n\nOlhe qual anúncio trouxe venda ou conversa e qual oferta o público entendeu mais rápido.\n\nO que mais funcionou aí? Comenta aqui.\n\nSalva pra revisar antes da próxima campanha.\n\n"+HN),
 dict(slug="2026-12-02-natal-5-passos", date="2026-12-02", kind="carousel", slides=S("azul",
  "<div class='tag'>Natal no Meta Ads</div><h1>5 passos pra montar sua <span class='hl'>campanha de Natal</span></h1><p>Pra fazer com calma, antes da última semana.</p>"+SW(),
  NUM("01","Escolha a oferta principal","Um produto, serviço ou kit fácil de entender em uma frase.","Se precisar de um parágrafo pra explicar, simplifique."),
  NUM("02","Defina o prazo","Até quando dá pra pedir e receber antes do dia 25.","Confirme com quem entrega antes de escrever no anúncio."),
  NUM("03","Separe os públicos","Quem já comprou, quem já interagiu e quem ainda não te conhece.","Escreva uma mensagem diferente pra cada grupo."),
  NUM("04","Prepare mais de um criativo","Imagem, carrossel e vídeo curto com a mesma oferta.","Teste ganchos diferentes e compare o resultado."),
  NUM("05","Publique com folga","O anúncio passa por análise do Meta e pode ser reprovado.","Suba alguns dias antes pra ter tempo de corrigir."),
  END("Fechamento","Qual passo ainda falta aí?","Comenta o número e volta nesse post quando for montar a campanha.","Salva pra usar depois")),
  caption="Campanha de Natal montada na pressa costuma sair com oferta confusa e prazo errado.\n\nSiga esses 5 passos antes da última semana.\n\nQual deles ainda falta aí? Comenta o número.\n\nSalva pra usar na hora de montar.\n\n"+HN),
 dict(slug="2026-12-03-13-salario", date="2026-12-03", kind="image", slides=S("baixo",
  "<div class='tag'>Dica rápida</div><h1>2ª parcela do 13º: <span class='hl'>até 18/12</span></h1><p>O prazo legal é dia 20, que cai num domingo em 2026. Ajuste seu calendário:</p>"+L([(1,"Revise a oferta antes dessa semana"),(2,"Mostre preço e forma de pagamento com clareza"),(3,"Deixe alguém pronto pra responder as mensagens")])+FIX("Não conte só com o 13º. Diga por que vale comprar de você.")),
  caption="A segunda parcela do 13º precisa ser paga até 18/12 neste ano, porque o dia 20 cai num domingo.\n\nUse os dias antes disso pra deixar oferta, anúncio e atendimento prontos.\n\nSeu negócio sente diferença nas vendas nessa época? Conta aqui.\n\nSalva pra marcar a data.\n\n"+HN),
 dict(slug="2026-12-04-publico-black-friday", date="2026-12-04", kind="carousel", slides=S("faixa",
  "<div class='tag'>Públicos</div><h1>Passou a Black Friday. <span class='hl'>Pra quem anunciar agora?</span></h1><p>4 grupos que já tiveram contato com você.</p>"+SW(),
  NUM("01","Quem comprou","Já confiou em você uma vez.","Ofereça um item que combine com a compra anterior."),
  NUM("02","Quem visitou e não comprou","Viu o produto no site e saiu. Exige o pixel ou a API de Conversões.","Responda a dúvida que trava: prazo, preço ou troca."),
  NUM("03","Quem interagiu no perfil","Curtiu, comentou, salvou ou mandou mensagem.","Convide pra um próximo passo simples, como chamar no direct."),
  NUM("04","Quem assistiu seus vídeos","Dá pra criar público a partir de quem viu uma parte do vídeo.","Continue o assunto e apresente a oferta."),
  END("Atenção","Use só dados que você pode usar.","Lista de clientes precisa respeitar a LGPD. Público muito pequeno também pode não entregar.","Salva pra montar os seus")),
  caption="Quem já teve contato com a sua marca é um bom começo pra campanha de dezembro.\n\nSepare por comportamento e fale diferente com cada grupo.\n\nQual desses públicos você nunca criou? Comenta o número.\n\nSalva pra montar no Gerenciador.\n\n"+H),
 dict(slug="2026-12-05-reels-12-12", date="2026-12-05", kind="reel", scenes=S("baixo",
  BIG("12.12 cai num <span class='hl'>sábado</span>. Vai anunciar?", top="<div class='tag'>Falta 1 semana</div>"),
  BIG("Escolha <span class='hl'>uma oferta</span> que cabe na sua margem", top="<div class='num'>1</div>"),
  BIG("Suba o anúncio <span class='hl'>antes de sexta</span> pra dar tempo da análise", top="<div class='num'>2</div>"),
  BIG("Combine quem <span class='hl'>responde no sábado</span>. Comenta: vai ou não vai?", top="<div class='num'>3</div>")),
  caption="Sábado que vem é 12.12. Só vale entrar se a oferta couber na sua margem e tiver gente pra atender.\n\nVocê vai fazer campanha nessa data? Comenta sim ou não.\n\nSalva pra organizar a semana.\n\n"+H),
 dict(slug="2026-12-06-produto-briefing", date="2026-12-06", kind="image", slides=S("azul",
  "<div class='tag'>Produto</div><h1>Do briefing ao <span class='hl'>anúncio no Meta</span></h1>"+L([(1,"Você envia o briefing do seu negócio"),(2,"A IA cria a campanha de Meta Ads"),(3,"A campanha passa por verificações de qualidade"),(4,"A publicação é feita no Meta")])+"<div class='cta'>Conheça: link na bio</div>"),
  caption="A MecProAI cria campanhas de Meta Ads com IA a partir de um briefing, passa por verificações de qualidade antes de publicar e publica no Meta.\n\nLink na bio pra conhecer.\n\nQual parte de criar uma campanha mais toma seu tempo? Comenta aqui.\n\nSalva pra ver com calma.\n\n"+H),
 dict(slug="2026-12-07-prazo-no-anuncio", date="2026-12-07", kind="image", slides=S("faixa",
  "<div class='tag'>Dica rápida</div><h1>No anúncio de Natal, <span class='hl'>diga a data limite</span></h1>"+L([(1,"Até quando pedir pra receber antes do dia 25"),(2,"Quais regiões esse prazo atende"),(3,"O que acontece com quem pedir depois: retirada, vale-presente ou entrega em janeiro")])+FIX("Só prometa o prazo que a sua entrega consegue cumprir.")),
  caption="Quem compra presente quer saber se chega a tempo.\n\nColoque a data limite no criativo e na página, só com prazo que você consegue cumprir.\n\nQual é o último dia de pedido aí? Conta nos comentários.\n\nSalva pra lembrar de colocar no anúncio.\n\n"+HN),
]
# -framerate 30 no input: sem isso o reel de 4 cenas sai com 10,4 s em vez de 12,5 s
render = render.replace('"-loop","1",', '"-loop","1","-framerate","30",')
exec(render)
