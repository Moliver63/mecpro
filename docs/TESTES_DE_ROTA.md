# Testes de rota: o token vem do login de verdade

Criterio do Michel (27/12/2026): todo teste de rota usa o token **no formato que o login emite** (`userId`, `iat`, 7 dias), nunca um token montado a mao nem um `user` injetado direto no contexto.

## Por que

O polling da geracao e dois endpoints antigos liam `payload.sub`, que nenhum JWT emitido tem (so `userId`). Nenhum teste pegou porque os testes de rota injetavam `ctx.user` e nunca liam um token. O erro so apareceu na revisao Goldfish.

## Como

- `server/sessionToken.ts`: emissor unico (`emitirTokenDeLogin`, usado por login por senha, Google e Facebook), leitor (`lerTokenDeLogin`) e `usuarioDaSessao` (o que o `createContext` do tRPC faz com o cookie `token`).
- `server/__tests__/helpers/sessao.ts`: `contextoPorLogin(usuario, diretorio)`, `usuarioPorLogin(...)`, `contextoSemLogin()`, `tokenDeLoginDe(...)`. Todos chamam o emissor de producao.
- `server/__tests__/tokensDeTeste.test.ts` guarda o criterio: nenhum teste usa `new SignJWT(`/`jwt.sign(`, nenhum `createCaller({ user: ... })` com usuario literal, e a emissao do login so existe no emissor unico.
- Regra para teste novo: o usuario do caso sai de `contextoPorLogin`. Caso negativo (sem login, chave errada, token adulterado) tambem usa o emissor, com outra chave, ou `contextoSemLogin()`.

## Revisao dos testes existentes (27/12/2026)

| Teste | Antes | Agora |
|---|---|---|
| `geracaoDono.test.ts` | `user` injetado no `createCaller` | usuario vem de token real; caso extra: chave errada, token adulterado e lixo viram UNAUTHORIZED |
| `isolamentoEntreClientes.test.ts` | `createCaller({ user: B })` | `usuarioPorLogin` |
| `isolamentoRotasRestantes.test.ts` | `createCaller({ user: B })` | `usuarioPorLogin` |
| `sessionUserId.test.ts` | token montado a mao com `SignJWT` | emissor real; guarda contra `payload.sub` |
| `passwordSetup.test.ts` | contava `new SignJWT(` nos 3 pontos de login | confere que os 3 usam o emissor unico e que o `createContext` usa `usuarioDaSessao` |
| `authLogout.test.ts`, `swNavegacaoApi.test.ts` | nao usam token (checagem estatica) | sem mudanca necessaria |
| `mcpCallerRotas.test.ts`, `conexaoResolverFonte.test.ts` | checagem estatica de fonte | sem mudanca necessaria |

## Pendencia

Os endpoints Express do `index.ts` (14 pontos que leem o token com `jwtVerify`) ainda nao tem teste de requisicao ponta a ponta; hoje so o helper `userIdDoPayload` e o formato do token sao testados. Um teste com `supertest` sobre o app completo exigiria banco. Registrado para quando houver banco de teste.
