// Saúde da evolution: a consulta autenticada exige a API e o banco. `GET /` não serve, porque
// consulta web.whatsapp.com. Nada é impresso: o corpo da resposta traz dados da instância.
try {
  const response = await fetch('http://127.0.0.1:8080/instance/fetchInstances', {
    headers: { apikey: process.env.AUTHENTICATION_API_KEY ?? '' },
    signal: AbortSignal.timeout(4000),
  });
  process.exit(response.status === 200 ? 0 : 1);
} catch {
  process.exit(1);
}
