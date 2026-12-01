// Tipos de scripts/analisar-skill.mjs (para os testes TypeScript)
export const LIMITES: { nome: number; descricao: number; linhas: number; tokensAtivacao: number };
export function estimarTokens(texto: string): number;
export function custoTokens(fm: Record<string, unknown>, textoCompleto: string): { sempre: number; ativacao: number };
export function validarSkill(s: {
	fm: Record<string, unknown>;
	corpo: string;
	pasta: string;
	existe: (caminho: string) => boolean;
}): { erros: string[]; avisos: string[] };
export function contarAvaliacoes(evalsJson: unknown, ficheiros?: string[], pastasCaso?: string[]): number;
export function modelosTestados(v: unknown): string[];
export function maturidade(s: { ativa: boolean; avaliacoes: number; modelos: string[] }): 0 | 1 | 2 | 3;
