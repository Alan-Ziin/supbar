export function publicBartender(account) {
  return {
    id: account.id,
    login: account.login,
    nome: account.nome,
    sobrenome: account.sobrenome,
    ativo: account.ativo,
    criado_em: account.criado_em,
  }
}

// O POST retorna dados da conta + senha_inicial no mesmo objeto.
// A senha é separada antes de inserir a conta na listagem/estado público.
export function splitCreatedBartender(data) {
  if (typeof data?.senha_inicial !== 'string' || !data.senha_inicial.trim()) {
    throw new Error(
      'A resposta de criação não trouxe a senha inicial. Confira a conta antes de tentar novamente.'
    )
  }
  if (!data.login || !Number.isInteger(data.id)) {
    throw new Error(
      'A resposta de criação não trouxe os dados completos da conta.'
    )
  }
  return {
    bartender: publicBartender(data),
    credencial: { login: data.login, frase_senha: data.senha_inicial },
  }
}
