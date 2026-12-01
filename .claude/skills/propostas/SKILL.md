---
name: propostas
description: Cria propostas comerciais de consultoria em português de Portugal, entregues em Word (.docx), com contexto e desafio, objetivos, abordagem por fases, âmbito (incluído e não incluído), entregáveis, calendário e investimento sem IVA com o IVA de 23% à parte, mais condições. Usar sempre que o utilizador pedir uma proposta, orçamento, cotação ou "proposal" para um cliente, quiser transformar notas de uma reunião ou um pedido de cliente numa proposta, ou precisar de definir o valor e as condições de um projeto de consultoria, mesmo que não use a palavra "proposta".
metadata:
  titulo: Propostas
  dominio: vendas
  entradas: Necessidades do cliente
  saidas: Proposta comercial (.docx)
  testada_com: "haiku, sonnet, opus"
---

# Propostas de consultoria

Transforma o que se sabe de um cliente (notas de reunião, email, pedido curto) numa proposta de consultoria pronta a enviar: clara para quem decide, com âmbito bem delimitado e contas certas.

Uma boa proposta vende **o resultado para o cliente**, não as horas de trabalho. Por isso o texto começa no problema dele e só depois fala de metodologia e preço. E porque uma proposta aceite é um compromisso, o âmbito "não incluído" e os pressupostos protegem os dois lados tanto como o preço.

## 1. Reunir a informação

Lê, se existirem:
- o pedido do cliente e quaisquer notas ou ficheiros que o utilizador indicar;
- `references/empresa.md`: os dados de quem propõe (nome, contactos, taxa diária habitual, condições por omissão).

Para escrever bem precisas de: **cliente**, **problema/necessidade**, **objetivo**, **âmbito aproximado**, **prazo** e alguma pista de **orçamento ou dimensão**.

- Se faltar o cliente ou o problema, pergunta antes de escrever (no máximo 5 perguntas, todas de uma vez).
- Se faltar o resto, não bloqueies: decide com bom senso e escreve cada decisão na secção **Pressupostos**, para o utilizador as rever.
- Nunca inventes dados verificáveis do cliente ou da empresa (NIF, moradas, nomes de pessoas, números de clientes). Usa `[preencher: …]` e lista-os no resumo final.
- **O preço é diferente:** uma proposta sem valores não serve para discutir com o cliente. Se não houver taxa diária (nem no pedido nem em `empresa.md`), calcula com a **taxa de trabalho por omissão** de `references/precos.md` e marca-a como estimativa em três sítios: na nota por baixo da tabela de investimento, nos Pressupostos e no resumo final, como primeira coisa a confirmar.

## 2. Estruturar a proposta

Segue a estrutura de `references/estrutura.md`, que tem o objetivo de cada secção e exemplos de frases. Em resumo:

1. Capa: título orientado ao resultado, cliente, data, validade
2. Contexto e desafio
3. Objetivos (mensuráveis sempre que possível)
4. Abordagem e metodologia, por fases
5. Âmbito: incluído / **não incluído**
6. Entregáveis
7. Calendário
8. Investimento e condições de pagamento
9. Pressupostos e condições gerais
10. Próximos passos

## 3. Calcular o investimento

Os valores apresentam-se **sem IVA**, com o **IVA à taxa normal de 23%** numa linha à parte e o total com IVA no fim. É o habitual em propostas entre empresas em Portugal continental. Os modelos de preço (dias de consultoria, preço fechado por fase, avença mensal) e as condições habituais estão em `references/precos.md`.

Para que as contas batam sempre certo, calcula-as com o script `scripts/calcular_investimento.py` desta skill (o caminho é relativo à pasta da skill) em vez de as fazer de cabeça:

```bash
python3 <pasta-da-skill>/scripts/calcular_investimento.py <<'EOF'
{"linhas": [{"descricao": "Fase 1: Diagnóstico", "quantidade": 3, "unidade": "dia", "preco_unitario": 650}],
 "opcionais": [{"descricao": "Acompanhamento mensal", "quantidade": 6, "unidade": "mês", "preco_unitario": 400}],
 "taxa_iva": 23}
EOF
```

O script devolve a tabela já formatada à portuguesa (`7 800,00 €`), com subtotal, IVA e total. Os **opcionais** aparecem à parte e **não** entram no total, para o cliente ver o valor base sem surpresas. Usa esses valores tal como saem.

## 4. Gerar o Word

Usa a skill `docx` para criar o ficheiro. Notas para este documento:
- Nome do ficheiro: `Proposta_<Cliente>_<AAAA-MM-DD>.docx` (cliente sem espaços nem acentos).
- A4, margens confortáveis, títulos numerados, tabela de investimento com o total em destaque.
- Sem cores berrantes: um tom de destaque discreto chega. Se `references/empresa.md` indicar cores ou logótipo, usa-os.

## 5. Verificar antes de entregar

Confirma, um a um:
- [ ] Total = subtotal + IVA, e os valores do texto coincidem com a tabela.
- [ ] A secção "Não incluído" existe e tem pelo menos 3 pontos concretos.
- [ ] A validade da proposta está indicada (por omissão, 30 dias).
- [ ] Português de Portugal: "equipa", "facto", "utilizador", "ficheiro", "contacto", "receção", tratamento formal na 3.ª pessoa ("a [Cliente]"), nunca "você", "equipe", "arquivo" ou "usuário".
- [ ] Nenhum dado verificável inventado; tudo o que falta está como `[preencher: …]`.

## 6. Resumo na conversa

No fim, em poucas linhas: caminho do ficheiro, valor total (sem e com IVA), duração, os pressupostos principais e os campos `[preencher]` que o utilizador tem de completar antes de enviar.
