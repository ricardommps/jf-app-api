# Swagger UI

A interface da avaliação antropométrica está disponível em `/api/v2/docs` (local: `http://localhost:3000/api/v2/docs`). O contrato JSON é servido em `/api/v2/docs-json` diretamente de `docs/anthropometry/openapi.json`.

Use **Authorize** para informar um JWT válido e **Try it out** para executar os endpoints. As chamadas continuam sujeitas à autenticação e às permissões da API. O JWT não é persistido pelo Swagger ao recarregar a página.

A documentação pode ser aberta sem token e cobre os endpoints de antropometria. A documentação existente de pacotes permanece em `/api/v2/customer-lesson-packages/swagger`.

A mesma configuração é carregada por `src/main.ts` e `api/index.ts`. CSS e JavaScript são servidos pela própria API, sem CDN. O build TypeScript inclui o contrato JSON no `dist`, e `vercel.json` inclui os arquivos estáticos do Swagger UI no bundle da função.
