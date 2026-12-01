#!/usr/bin/env python3
"""Calcula o investimento de uma proposta: subtotal, IVA e total, formatados à portuguesa.

Lê JSON do stdin:
  {"linhas": [{"descricao": str, "quantidade": num, "unidade": str, "preco_unitario": num}, ...],
   "opcionais": [... mesmo formato, opcional ...],
   "taxa_iva": 23}

Escreve uma tabela Markdown e, no fim, uma linha JSON com os totais (para reutilizar).
Usa Decimal para não haver erros de arredondamento; os opcionais nunca entram no total.
"""
import json
import sys
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

CENT = Decimal("0.01")


def euros(v: Decimal) -> str:
    """12500.5 -> '12 500,50 €' (espaço nos milhares, vírgula nas décimas)."""
    inteiro, dec = f"{v.quantize(CENT, ROUND_HALF_UP):.2f}".split(".")
    sinal = "-" if inteiro.startswith("-") else ""
    inteiro = inteiro.lstrip("-")
    grupos = []
    while inteiro:
        grupos.insert(0, inteiro[-3:])
        inteiro = inteiro[:-3]
    return f"{sinal}{' '.join(grupos)},{dec} €"


def num(v, campo: str) -> Decimal:
    try:
        d = Decimal(str(v))
    except (InvalidOperation, ValueError):
        sys.exit(f"Erro: '{campo}' tem de ser um número (recebido: {v!r})")
    if d < 0:
        sys.exit(f"Erro: '{campo}' não pode ser negativo")
    return d


def qtd(d: Decimal) -> str:
    return f"{d.normalize():f}".replace(".", ",")


def tabela(linhas, titulo):
    out, soma = [f"| {titulo} | Quantidade | Preço unitário | Valor |", "|---|---:|---:|---:|"], Decimal(0)
    for i, l in enumerate(linhas, 1):
        q = num(l.get("quantidade"), f"linha {i}: quantidade")
        p = num(l.get("preco_unitario"), f"linha {i}: preco_unitario")
        valor = (q * p).quantize(CENT, ROUND_HALF_UP)
        soma += valor
        unidade = l.get("unidade", "")
        out.append(f"| {l.get('descricao', f'Linha {i}')} | {qtd(q)} {unidade} | {euros(p)} | {euros(valor)} |")
    return out, soma


def main():
    try:
        dados = json.load(sys.stdin)
    except json.JSONDecodeError as e:
        sys.exit(f"Erro: JSON inválido ({e})")
    linhas = dados.get("linhas") or []
    if not linhas:
        sys.exit("Erro: indica pelo menos uma linha em 'linhas'")
    taxa = num(dados.get("taxa_iva", 23), "taxa_iva")

    out, subtotal = tabela(linhas, "Descrição")
    iva = (subtotal * taxa / 100).quantize(CENT, ROUND_HALF_UP)
    total = subtotal + iva
    out += [
        f"| **Subtotal (sem IVA)** | | | **{euros(subtotal)}** |",
        f"| IVA ({qtd(taxa)}%) | | | {euros(iva)} |",
        f"| **Total (com IVA)** | | | **{euros(total)}** |",
    ]
    resultado = {"subtotal": str(subtotal), "iva": str(iva), "total": str(total), "taxa_iva": str(taxa)}

    opcionais = dados.get("opcionais") or []
    if opcionais:
        o, soma_o = tabela(opcionais, "Opcional (não incluído no total)")
        out += ["", *o, f"| **Total dos opcionais (sem IVA)** | | | **{euros(soma_o)}** |"]
        resultado["opcionais_sem_iva"] = str(soma_o)

    print("\n".join(out))
    print()
    print(json.dumps(resultado, ensure_ascii=False))


if __name__ == "__main__":
    main()
