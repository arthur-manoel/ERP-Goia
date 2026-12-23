import assert from "node:assert/strict"
import { test } from "node:test"
import { randomUUID } from "node:crypto"
import { bancoLocal, httpProducao } from "./helpers/integracao-pedidos.mjs"

test("Avisos públicos independem da empresa e não carregam dados da sessão", async (t) => {
  const url = bancoLocal(process.env.AVISOS_TEST_DATABASE_URL)
  process.env.DATABASE_URL = url.href
  process.env.ACCESS_TOKEN_SECRET = randomUUID() + randomUUID()
  const { server, base } = await httpProducao()
  t.after(() => server.kill())

  const login = await (await fetch(base + "/login")).text()
  for (const [rota, titulo] of [
    ["/privacidade", "Aviso de privacidade"],
    ["/termos", "Termos de uso dos funcionários"],
  ]) {
    assert.ok(login.includes('href="' + rota + '"'))
    const resposta = await fetch(base + rota)
    assert.equal(resposta.status, 200)
    assert.equal(resposta.headers.get("set-cookie"), null)
    const html = await resposta.text()
    assert.match(html, /<h1[^>]*>/)
    assert.ok(html.includes(titulo))
    assert.match(html, /<time dateTime="\d{4}-\d{2}-\d{2}"/i)
    assert.ok(html.includes("Imprimir"))
    const outra = await fetch(base + rota, {
      headers: { "X-Empresa-Id": "99", Cookie: "sidebar_state=false" },
    })
    assert.equal(outra.status, 200)
    assert.equal(await outra.text(), html)
    assert.doesNotMatch(
      html,
      /<iframe|https?:\/\/[^"]+\.js"|mailto:|tel:|cpf_cnpj|razao_social/i,
    )
  }
})
