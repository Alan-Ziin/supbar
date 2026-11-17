# Fotos dos produtos

O dono pode enviar, substituir e remover a foto de cada produto. Os arquivos
ficam no Cloudinary; o banco guarda a URL HTTPS e o identificador do arquivo.
O disco temporário do Render não é usado para conservar as fotos.

## Configuração no Render

No **Web Service da API**, configure as variáveis do mesmo ambiente do Cloudinary:

```dotenv
CLOUDINARY_CLOUD_NAME=seu_cloud_name
CLOUDINARY_API_KEY=sua_api_key
CLOUDINARY_API_SECRET=seu_api_secret
```

Não coloque esses valores no Git, no chat, em variáveis `VITE_` ou na Vercel.
Não é necessário criar um upload preset unsigned. O backend usa upload assinado
com o SDK oficial. O navegador recebe somente URLs públicas das fotos.

O deploy deve instalar o `requirements.txt` atualizado, com `cloudinary`,
`Pillow` e `python-multipart`. As colunas de imagem já existentes são preservadas;
`inicializar_banco()` cria a tabela `imagens_para_excluir`, usada na limpeza.
Não são necessárias alterações manuais no banco.

Se as credenciais não estiverem configuradas, o envio responde `503` com uma
mensagem clara. Cardápio, pedidos, pagamentos e remoção da referência da foto
continuam disponíveis.

## Como usar

1. Entre em `/dono` com a chave do dono.
2. Cadastre o produto normalmente, se ele ainda não existir.
3. Na lista de produtos, clique em **Foto**.
4. Escolha uma imagem, confira a prévia e clique em **Salvar foto**.
5. Para trocar, escolha outro arquivo e salve novamente.
6. Para remover, use **Remover foto → Confirmar remoção**.

Escolher um arquivo não faz upload automaticamente. Fechar a janela descarta
a seleção. Remover a foto não exclui o produto nem altera pedidos anteriores.
O cardápio e o detalhe do produto mostram a foto; sem foto ou quando o arquivo
não carrega, conservam a ilustração genérica de reserva.

## Arquivos aceitos

- JPEG, PNG e WebP estáticos, até 5 MiB (5 × 1024 × 1024 bytes).
- Até 20 milhões de pixels, com lado máximo de 8192 pixels.
- HEIC, GIF, SVG e imagens animadas não são aceitos. Exporte HEIC como JPEG.
- O conteúdo real é decodificado no servidor; extensão e MIME não bastam.
- A orientação EXIF é aplicada, a imagem é reduzida proporcionalmente a no
  máximo 1200 × 1200 e convertida para WebP, preservando transparência.
- O original, seu nome e metadados EXIF, incluindo localização, não são enviados
  ao Cloudinary. Apenas a imagem normalizada é enviada.

O corpo multipart também é limitado antes do parsing (5 MiB + 64 KiB para
campos/cabeçalhos), inclusive quando não há `Content-Length`. A autenticação
do dono acontece antes da leitura do formulário. Não há upload por URL remota.

## Rotas

Todas exigem `X-API-Key` do dono e usam POST, compatível com o CORS atual.
Cliente, bartender e chave do bar não alteram fotos.

| Rota | Corpo |
| --- | --- |
| `/dono/cardapio/{id}/imagem` | Multipart: `arquivo` e `imagem_atual` (URL atual ou string vazia). |
| `/dono/cardapio/{id}/imagem/remover` | JSON: `{"imagem_atual":"URL atual ou string vazia"}`. |
| `/dono/imagens/limpar-pendentes` | Sem corpo. Solicita uma passagem pela fila de limpeza. |

Os dois primeiros retornam o produto com `imagem_url` atual, sem credenciais
nem `imagem_public_id`, e `Cache-Control: no-store`. Upload: 10/minuto;
remoção: 20/minuto; limpeza manual: 5/minuto.

## Falhas, concorrência e limpeza

- A foto atual só é substituída depois de um upload válido e da confirmação
  no banco. Falha do provedor preserva a foto anterior.
- URLs novas usam um identificador UUID próprio, sem sobrescrever o arquivo
  anterior. Isso evita versões antigas em cache e disputas entre abas.
- A linha do produto é travada no PostgreSQL. A URL `imagem_atual` deve conferir
  com o banco: uma aba desatualizada recebe `409`, sem apagar a foto nova.
- O painel confere novamente a lista em caso de conflito ou resposta incerta,
  sem repetir o upload automaticamente. Se a conferência falhar, bloqueia outra
  alteração até consultar o servidor.
- A remoção do arquivo anterior é enfileirada na mesma transação da troca ou
  remoção. Falha de limpeza não desfaz a alteração confirmada.
- Antes de enviar um arquivo, é criada uma reserva de limpeza com carência de
  15 minutos. Se houver timeout no upload ou na confirmação do banco, um eventual
  arquivo órfão pode ser removido posteriormente, sem apagar a imagem referenciada.
- A fila usa `skip_locked`, verifica referências no cardápio e processa apenas
  IDs criados pelo SUPBAR na conta atualmente configurada. Não apaga arquivos
  arbitrários da Media Library. Uma troca de conta não apaga arquivos da conta antiga.
- Cada envio, remoção de foto ou exclusão de produto agenda uma passagem pela
  fila (até três arquivos). Em caso de falha, a tarefa fica no banco e aguarda
  pelo menos cinco minutos antes de uma nova tentativa. A invalidação de cache
  é solicitada ao Cloudinary; sua propagação pode levar algum tempo.
- Não há worker periódico nesta versão: se não houver novas operações, use
  `/dono/imagens/limpar-pendentes` para retomar a limpeza após a carência. A API
  retorna antes da execução da tarefa; `ok` não significa que toda a fila foi limpa.
- Excluir um produto preserva seu registro para pedidos antigos, remove suas
  referências à foto e agenda a limpeza do arquivo. Apenas pausar um item conserva a foto.

## Teste após o deploy

1. Envie uma foto em um produto de teste pela área do dono.
2. Abra o cardápio no celular, confira a foto e abra o detalhe do produto.
3. Recarregue: a foto deve permanecer.
4. Troque por outra imagem; o cardápio deve receber a nova URL.
5. Remova somente a foto; o produto deve continuar no cardápio com a ilustração.
6. Tente enviar um SVG ou arquivo maior que 5 MiB: deve ser recusado.
7. Abra a mesma foto em duas abas. Altere numa e tente remover pela outra:
   a segunda deve atualizar os dados, preservando a alteração mais recente.

## Testes locais

Somente banco local descartável, sem dados reais:

```bash
docker run --rm -d --name supbar-images-test -p 127.0.0.1:55441:5432 \
  -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=imagens-local-only \
  -e POSTGRES_DB=supbar_images_test postgres:17-alpine
IMAGENS_TEST_POSTGRES=1 python -m unittest discover -s tests -p test_imagens.py -v
docker stop supbar-images-test
```

A suíte recria as tabelas desse banco e simula todas as chamadas ao Cloudinary.
Os testes do frontend usam `npm test` e `npm run test:e2e -- product-images.spec.js`;
as chamadas da API e as imagens do provedor são interceptadas. O teste real da
conta Cloudinary depende das credenciais configuradas pelo dono no Render.

Referências oficiais:
- [SDK Python e upload](https://cloudinary.com/documentation/django_image_and_video_upload)
- [Upload e destruição de arquivos](https://cloudinary.com/documentation/image_upload_api_reference)
