# Semana 08 a 14/12/2026. Reusa estilo e funcoes do build.py; rodar de dentro de ig/tools.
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
 dict(slug="2026-12-08-natal-4-erros", date="2026-12-08", kind="carousel", slides=S("azul",
  "<div class='tag'>Natal no Meta Ads</div><h1>4 erros que atrapalham seu <span class='hl'>anúncio de Natal</span></h1><p>Dá pra corrigir ainda esta semana.</p>"+SW(),
  NUM("01","Oferta que precisa de explicação","Se o cliente precisa ler três vezes pra entender, ele passa batido.","Resuma a oferta em uma frase clara."),
  NUM("02","Prazo que você não sabe cumprir","Quem compra presente quer saber se chega a tempo.","Confirme com quem entrega antes de escrever a data."),
  NUM("03","Anúncio diferente da página","O cliente clica por uma oferta e encontra outra.","Use o mesmo produto, preço e prazo nos dois."),
  NUM("04","Ninguém pra atender","Mensagem sem resposta no mesmo dia esfria o cliente.","Defina quem responde e em quanto tempo."),
  END("Checklist","Quer o checklist de Meta Ads em PDF?","Manda a palavra CHECKLIST no direct e o assistente envia pra você.","Manda CHECKLIST no direct")),
  caption="Campanha de Natal com oferta confusa, prazo errado ou ninguém pra atender perde venda mesmo com anúncio bom.\n\nConfira esses 4 pontos antes de subir.\n\nManda a palavra CHECKLIST no direct e receba o checklist de Meta Ads em PDF.\n\nQual desses erros você já viu acontecer? Comenta o número e salva o post.\n\n"+HN),
 dict(slug="2026-12-09-nome-campanha", date="2026-12-09", kind="image", slides=S("baixo",
  "<div class='tag'>Dica rápida</div><h1>Dê <span class='hl'>nome</span> às campanhas pra achar o que funcionou</h1>"+L([(1,"A oferta ou o produto"),(2,"O público que vai ver"),(3,"A data de início")])+FIX("Exemplo: Natal | quem visitou | 08-12. Daqui a um mês você ainda entende o que é cada uma.")),
  caption="Campanha chamada \"Nova campanha 3\" não conta nada depois de um mês.\n\nNomeie com oferta, público e data pra comparar os resultados com calma.\n\nQual padrão de nome você usa hoje? Comenta aqui.\n\nSalva pra copiar na próxima campanha.\n\n"+H),
 dict(slug="2026-12-10-reels-vespera-12-12", date="2026-12-10", kind="reel", scenes=S("faixa",
  BIG("12.12 é sábado. Vai anunciar na <span class='hl'>véspera</span>? Cuidado com 3 erros", top="<div class='tag'>Meta Ads</div>"),
  BIG("Subir o anúncio <span class='hl'>em cima da hora</span>", "A análise pode atrasar e você perde o horário.", "<div class='num'>1</div>"),
  BIG("Oferta <span class='hl'>sem prazo</span> no anúncio", "Diga até quando ela vale.", "<div class='num'>2</div>"),
  BIG("Ninguém <span class='hl'>pra responder</span>", "Combine quem atende. Salva e comenta: vai anunciar?", "<div class='num'>3</div>")),
  caption="12.12 cai num sábado. Anúncio subido na véspera pode atrasar na análise, e oferta sem prazo confunde.\n\nDefina quem vai responder as mensagens.\n\nVocê vai anunciar nessa data? Comenta sim ou não.\n\nSalva pra conferir antes de publicar.\n\n"+H),
 dict(slug="2026-12-11-produto-briefing-itens", date="2026-12-11", kind="image", slides=S("base",
  "<div class='tag'>Produto</div><h1>O que colocar no <span class='hl'>briefing</span> da campanha</h1>"+L([(1,"O que você vende"),(2,"Quem você quer atingir"),(3,"A ação que você quer: venda, contato ou mensagem"),(4,"Até quando a oferta vale")])+"<div class='cta'>Conheça: link na bio</div>"),
  caption="A MecProAI cria campanhas de Meta Ads com IA a partir de um briefing, passa por verificações de qualidade antes de publicar e publica no Meta.\n\nBriefing claro ajuda a campanha a sair mais certa. Esses 4 itens são um bom começo.\n\nLink na bio pra conhecer.\n\nQual desses itens é mais difícil de responder? Comenta o número e salva o post.\n\n"+H),
 dict(slug="2026-12-12-reels-hoje-12-12", date="2026-12-12", kind="reel", scenes=S("azul",
  BIG("Hoje é 12.12. Seu <span class='hl'>atendimento</span> está pronto?", top="<div class='tag'>12.12</div>"),
  BIG("Mensagem sem resposta vira <span class='hl'>venda perdida</span>", "Quem chama quer resposta rápida.", "<div class='num'>1</div>"),
  BIG("Abra o <span class='hl'>link do anúncio</span> no celular", "Passe pelo caminho inteiro e veja se funciona.", "<div class='num'>2</div>"),
  BIG("Salva e comenta: você <span class='hl'>já conferiu</span> hoje?")),
  caption="Hoje é 12.12. Anúncio no ar não adianta se ninguém responde ou se o link não abre.\n\nConfira os dois agora.\n\nVocê já testou o seu hoje? Comenta sim ou não.\n\nSalva pra usar nas próximas datas.\n\n"+H),
 dict(slug="2026-12-13-ler-relatorio", date="2026-12-13", kind="carousel", slides=S("faixa",
  "<div class='tag'>Resultados</div><h1>4 perguntas pra ler o <span class='hl'>relatório</span> da campanha</h1><p>Relatório só ajuda se você sabe o que olhar.</p>"+SW(),
  NUM("01","Quanto custou cada resultado?","Divida o que você gastou pelo número de vendas, contatos ou mensagens.","Compare com o que você aceita pagar por cliente."),
  NUM("02","Quantas vezes a mesma pessoa viu?","A frequência mostra a repetição do anúncio para cada pessoa.","Se ela sobe e o resultado cai, troque o criativo."),
  NUM("03","Qual criativo trouxe resultado?","Olhe anúncio por anúncio, não só o total da campanha.","Pause o que gastou e não trouxe nada, depois de dar tempo pra entregar."),
  NUM("04","O número bate com as suas vendas?","Compare o relatório com seu caixa, sua planilha ou suas conversas.","Se não bate, revise o rastreio antes de decidir qualquer coisa."),
  END("Sua vez","Qual número você olha primeiro?","Comenta aqui e salva pra revisar a campanha de Natal.","Comenta e salva")),
  caption="Relatório de campanha só ajuda se você sabe o que olhar.\n\nCusto por resultado, frequência, criativo e se o número bate com as suas vendas.\n\nQual número você olha primeiro? Comenta aqui.\n\nSalva pra revisar a campanha de Natal.\n\n"+HN),
 dict(slug="2026-12-14-teste-5-segundos", date="2026-12-14", kind="image", slides=S("baixo",
  "<div class='tag'>Dica rápida</div><h1>Seu anúncio passa no <span class='hl'>teste dos 5 segundos?</span></h1>"+L([(1,"Mostre o anúncio a alguém que não conhece seu negócio"),(2,"Tire da tela depois de 5 segundos"),(3,"Peça pra ela explicar o que você vende")])+FIX("Se errou, reescreva o título e a primeira imagem antes de gastar o orçamento.")),
  caption="Se alguém leva mais de 5 segundos pra entender o que você vende, o anúncio está pedindo demais.\n\nFaça o teste com alguém de fora antes de publicar.\n\nJá testou seus anúncios assim? Comenta sim ou não.\n\nSalva pra usar no próximo criativo.\n\n"+H),
]
# -framerate 30 no input: sem isso o reel de 4 cenas sai com 10,4 s em vez de 12,5 s
render = render.replace('"-loop","1",', '"-loop","1","-framerate","30",')
exec(render)
