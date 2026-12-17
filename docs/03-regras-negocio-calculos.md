# 03 — Regras de negócio e cálculos

O Oracle fornece os valores de venda, tributos, bases, IVA e sobra utilizados pela aplicação. A composição vigente é determinada pelo retorno de [POST calcularTributacao](04-integracoes-apis.md#cálculo-de-preços-e-tributos-no-oracle).

## 1. Princípios gerais

- Cálculos consideram apenas registros daquela unidade.
- Totais visuais e avaliação do ERP consideram itens marcados.
- Preço aceita até quatro casas decimais.
- Sobra é exibida com duas casas, mas o preço mantém quatro.
- Funrural é informativo e não reduz a sobra no cálculo atual.
- Frete reduz a sobra depois de rateado por item.

## 2. Edição inversa pela sobra

Ao informar uma sobra desejada `M`, o sistema calcula o preço necessário.

Regras:

- o preço é estimado com os valores do último cálculo Oracle do item e confirmado por novas simulações no Oracle, em até cinco tentativas; sem confirmação, o preço não muda;
- a simulação exige o cálculo definitivo do item;
- preço final é arredondado para quatro casas;
- preço promocional não pode ficar abaixo do mínimo;
- preço de contrato não pode ser alterado.

## 3. Lista de preço

### Promocional

Detectada quando qualquer campo normalizado como `ind_promocao` vale `1`.

Efeito:

- preço original vira `valorMinimoLista`;
- usuário pode aumentar, mas não reduzir;
- se reduzir, o sistema restaura o mínimo e exibe mensagem.

### Contrato

Detectada quando `tip_aplicacao` vale `1`.

Efeito:

- `precoListaBloqueado = true`;
- preço e sobra ficam desabilitados;
- item é ignorado na verificação individual de margem AC/MMT;
- ainda participa da sobra total da unidade.

## 4. Tributação obrigatória

O `calcularTributacao` devolve `semTributacao: true` para o item que não tem tributação na unidade.

O item sem preço na lista escolhida para a unidade (`ORA-20007` da procedure) volta da mesma forma, com `semPreco: true`, `motivoIvaPendente: "SEM_PRECO"` e preço `null`, em vez de derrubar o lote inteiro. O handler está em [`docs/sql/calcular_tributacao_post.sql`](sql/calcular_tributacao_post.sql).

Consequências:

- item recebe destaque visual;
- checkbox é desmarcado;
- checkbox fica desabilitado;
- seleção em massa não o marca;
- integração bloqueia caso algum item sem tributação permaneça selecionado por inconsistência.

## 5. Quantidade múltipla

Se `qtdMultiplo` existe e ambos os valores são positivos:

```text
quantidade % qtdMultiplo deve ser 0
```

Em caso contrário, a quantidade é apagada.

## 6. Rateio de frete

Constante:

```text
FATOR_CUBAGEM = 300 kg/m³
```

Para cada item selecionado:

```text
pesoReal   = pesoBruto × Q
volume     = qtdM3 × Q
pesoCubado = volume × 300
pesoCobranca = máximo(pesoReal, pesoCubado)
```

### Rateio principal

```text
freteItem = pesoCobrancaItem / somaPesosCobranca × freteUnidade
```

### Fallback por quantidade

Se todos os pesos de cobrança forem zero:

```text
freteItem = Q / somaQuantidades × freteUnidade
```

O rateio é arredondado para duas casas por item. Por isso, a soma dos itens pode apresentar pequena diferença centesimal em relação ao frete original.

## 7. Classificação e margem mínima

Mapeamento do retorno `des_geral`:

| Valores técnicos | Segmento exibido | Margem mínima individual |
|---|---|---:|
| `A`, `B` | AC | 4% |
| `I`, `T` | MMT | 6% |
| outros/nulo | Sem regra individual | Não aplicada |

O mínimo total usa `SOBRA_MINIMA_TOTAL_AC` quando todos os itens selecionados da unidade são AC. Nos demais casos, usa `SOBRA_MINIMA_TOTAL_GERAL`. A tabela e a matriz abaixo usam os valores padrão. [Parâmetros da aplicação](12-parametros-aplicacao.md)

Comparações usam percentuais arredondados para duas casas na avaliação final.

## 8. Situação ERP

### Algoritmo

```text
temBloqueioTotal = sobraTotalUnidade < 6
temBloqueioItem  = existe AC < 4 ou MMT < 6
requerAprovacao  = temBloqueioTotal ou temBloqueioItem

se requerAprovacao:
    codSituacao = 70
senão se modalidade = 7:
    codSituacao = 32
senão:
    codSituacao = 6
```

### Matriz completa

| Modalidade | Total ≥ 6% | Todos AC ≥ 4% | Todos MMT ≥ 6% | `numSeqConf` | `codSituacao` |
|---:|:---:|:---:|:---:|---:|---:|
| 2 | Sim | Sim | Sim | 2 | 6 |
| 2 | Não | qualquer | qualquer | 2 | 70 |
| 2 | Sim | Não | qualquer | 2 | 70 |
| 2 | Sim | qualquer | Não | 2 | 70 |
| 7 | Sim | Sim | Sim | 7 | 32 |
| 7 | Não | qualquer | qualquer | 7 | 70 |
| 7 | Sim | Não | qualquer | 7 | 70 |
| 7 | Sim | qualquer | Não | 7 | 70 |

A tela usa esta avaliação para mostrar a confirmação de aprovação. No envio, o backend repete a mesma regra com um novo cálculo do Oracle, a classificação dos itens, as listas de preço e os parâmetros atuais. A situação enviada ao NL é a do backend. [Integrações](04-integracoes-apis.md)

Cada unidade é avaliada de forma independente. Exemplos válidos:

- 201 em situação 6 e 203 em 70;
- 201 em situação 32 e 203 em 70;
- ambas em 70;
- ambas em situação normal conforme modalidade.

## 9. Confirmação de aprovação

Situação 70 não bloqueia envio. Ela exige confirmação explícita.

Se o total estiver abaixo de 6%, a mensagem prioriza a regra total. Se o total estiver adequado, a mensagem lista itens individuais fora da regra.

## 10. Validações por saída

| Regra | Cotação | Proposta | ERP |
|---|:---:|:---:|:---:|
| Cliente | Indireta | Obrigatório | Obrigatório |
| Condição de pagamento | Contexto | Obrigatório | Obrigatório |
| Operação | Contexto tributário | Não obrigatória e não incluída | Obrigatório |
| Item selecionado | Obrigatório | Obrigatório | Obrigatório |
| Quantidade positiva | Obrigatório | Não validada explicitamente no serviço | Obrigatório |
| Tributação encontrada | Usada no contexto | Não bloqueia diretamente | Obrigatório |
| Ordem de compra | Não | Opcional | Obrigatório |
| Margens mínimas | Recalculadas | Não exibidas | Define situação/confirmação |
| Frete cotado | Opcional | Incluído se existir | Afeta sobra, não é campo direto do item ERP |

## 11. Arredondamento e formatos

- Entrada monetária: vírgula ou ponto, até quatro casas.
- Preço no ERP: string com quatro casas e vírgula, por exemplo `"9,3000"`.
- Sobra exibida e avaliada: duas casas.
- Frete rateado: duas casas por item.
- Totais monetários: formatação `pt-BR`.
- Datas do ERP: `dd/MM/yyyy`.

## 12. Pontos de atenção

1. Alterar a quantidade depois da cotação não dispara novo rateio automaticamente; recomenda-se recotar.
2. Alterar cliente ou operação limpa a transportadora selecionada e recalcula itens, mas o valor de frete já rateado nos itens pode permanecer; deve-se recotar antes de confiar na sobra.
3. Itens de contrato são excluídos da regra individual, mas entram na margem total.
4. O complemento não faz parte do payload de endereço; a referência segue em `desReferencia`.
5. A proposta valida seleção, cliente e pagamento, mas não repete todas as validações do ERP.
6. As comparações de margem usam o percentual arredondado para duas casas; valores matematicamente logo abaixo do limite podem ser aceitos após o arredondamento.
7. O rateio arredonda cada parcela separadamente e não compensa o resíduo no último item; pode haver diferença de centavos entre a cotação e a soma rateada.
