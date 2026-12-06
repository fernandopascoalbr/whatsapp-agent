# Research: decisões técnicas

| # | Decisão | Motivo | Alternativas rejeitadas |
|---|---|---|---|
| R1 | Acessos e tentativas no `appdb` | o comando de recuperação é outro processo e precisa encerrar acessos e tirar o bloqueio com o backend no ar (US1.9); encerramento sobrevive a reinício | memória do backend com rota interna de administração (caminho de rede novo e sensível); reiniciar o backend na recuperação |
| R2 | Comando = `docker compose exec backend node dist/admin.js` | reaproveita imagem, regras e credencial; nada exposto; só quem opera o Docker | rota HTTP interna; SQL em shell no `appdb` (duplicaria regras e hash) |
| R3 | `scrypt` do `node:crypto` | irrecuperável, sem dependência nativa | `argon2`/`bcrypt` (dependência nova) |
| R4 | Token opaco com hash no banco, não JWT | revogação imediata (FR-009) sem segredo novo | JWT assinado (segredo novo e revogação à parte) |
| R5 | Regra de tentativas pura, atomicidade por trava consultiva por chave | testável sem banco; limite exato com simultaneidade | contador em memória (R1); `UPDATE` com a regra inteira em SQL (ilegível) |
| R6 | HMAC do nome com chave derivada de `APP_DB_PASSWORD` | nome ilegível e chave fora do armazenamento, sem item novo de configuração | SHA-256 puro (adivinhável); segredo novo |
| R7 | Guarda global com negação por padrão | rota nova esquecida fica restrita ao administrador (FR-013) | guarda por controlador, como na 002 |
| R8 | Sem coluna de dono em `notice` | um único dono possível; 004 define o modelo (constitution VI) | `owner_id` com preenchimento posterior |
| R9 | Entrada do comando por terminal sem eco; sem terminal, lê linhas da entrada padrão | verificação automática (FR-005) sem senha em argumento ou variável | opção `--password`; variável de ambiente |
| R10 | Remover `GET /health/live` | só os testes a usam; FR-011 lista apenas `/health/ready` | manter como exceção não prevista |
