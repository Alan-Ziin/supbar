# Redesign do cardápio

Implementação baseada no `supbar-front-aplicar.md` e no `supbar-redesign.patch` fornecidos pelo usuário. O patch foi aplicado sem conflitos sobre a main `e4a3fea`. O guia inicial de redesign foi substituído por esses dois arquivos.

## Visual e interação

- Preto, off-white e o rosa `#f9499c`, com texto preto nas ações rosas.
- Anton nos títulos e preços, Inter no corpo e Space Mono nas etiquetas. As fontes usam o link do Google Fonts especificado no patch; há fontes locais do sistema como fallback.
- Marquee rosa, header preto e sticky com a logo cromada.
- Título em três linhas, subtítulo e CTA dentro do hero; imagem WebP responsiva existente preservada.
- Um único **Como pedir**, ao lado de **FAÇA SEU PEDIDO.**, sem reintroduzir os blocos redundantes removidos anteriormente.
- Botão **Adicionar** com a mesma identificação acessível e os mesmos limites de quantidade; após adicionar, aparece o seletor `− quantidade +`.
- Carrinho com borda e sombra, total em Anton e **Criar pedido** rosa quando habilitado; no celular, abre como bottom sheet.
- Rodapé escuro com a frase em contorno e sem a duplicação do copyright.

## Ajustes encontrados na validação do patch

- Dimensionamento do hero e máscara do título ajustados para manter as três linhas legíveis, incluindo acentos e cedilha, com fontes carregadas ou indisponíveis.
- Margem do hero alinhada ao padding de 14 px do layout abaixo de 370 px. Isso elimina os 2 px de transbordamento lateral observados em 320 px.
- Regras da nova camada limitadas a `.supbar-app` e `.customer-dialog`; variáveis visuais também disponíveis nos diálogos renderizados em portal. Isso mantém a cor rosa do checkout no bottom sheet e preserva os estilos de dono e bar.
- Efeitos de hover novos restritos a mouse. O checkout mantém fundo rosa e texto preto também após toque no celular, sem herdar o hover escuro da folha anterior.
- Área de toque de 48 px nos controles de quantidade e fechamento dos diálogos do cliente; notas do carrinho e rodapé com 12 px.
- Botão discreto na faixa superior pausa e retoma marquee e selo. Ao pausar, cards e textos continuam visíveis. A preferência por movimento reduzido desativa as animações.
- Capturas aceleram animações finitas até o estado final, evitando registrar textos ou bottom sheet no meio da entrada.

O código do backend, a autenticação, a criação do pedido, a integração com Mercado Pago e a liberação do QR não foram alterados. Não foram incluídas bibliotecas novas, fotos simulando produtos reais, novas categorias ou dados demonstrativos na aplicação.

## Verificação

```sh
npm test
npm run lint
npm run build
npm run test:e2e
```

`e2e/redesign.spec.js` usa respostas interceptadas da API para verificar o novo visual, barra de carrinho, bottom sheet, checkout, QR ampliável, pausa de animações e indisponibilidade do Google Fonts. As larguras verificadas incluem 320, 360, 650, 651, 768, 1024 e 1440 px; o restante da suíte cobre as áreas operacionais. Nenhum pagamento ou pedido real é feito pelos testes.

As capturas abaixo usam fixtures identificadas de teste, em Chromium desktop e celular. Elas não substituem uma conferência em Safari/iPhone físico.

| Tela           | Desktop                                            | Celular                                               |
| -------------- | -------------------------------------------------- | ----------------------------------------------------- |
| Início         | [Hero](capturas/redesign-inicio-desktop.png)       | [Hero](capturas/redesign-inicio-mobile.png)           |
| Produtos       | [Cardápio](capturas/redesign-cardapio-desktop.png) | [Cardápio](capturas/redesign-cardapio-mobile.png)     |
| Carrinho       | [Diálogo](capturas/redesign-carrinho-desktop.png)  | [Bottom sheet](capturas/redesign-carrinho-mobile.png) |
| Rodapé         | [Desktop](capturas/redesign-rodape-desktop.png)    | [Celular](capturas/redesign-rodape-mobile.png)        |
| QR de retirada | [Desktop](capturas/redesign-qr-desktop.png)        | [Celular](capturas/redesign-qr-mobile.png)            |

As operações reais continuam utilizando `VITE_API_URL`, com o Render como padrão de produção. O `og:image` segue o domínio informado no patch, `https://supbar-blush.vercel.app/assets/supbarHero-960.jpg`; ele deve acompanhar uma eventual troca de domínio.

Para reverter completamente o redesign, reverta o commit: remover apenas o import de `redesign.css` não desfaz a nova marcação do hero e do rodapé.
