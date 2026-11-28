import { moeda } from "../cart";

export const estados = {
  agendada: "Agendada",
  em_andamento: "Em andamento",
  encerrada: "Encerrada",
  cancelada: "Cancelada",
};

export const meios = {
  pix: "Pix",
  cartao: "Cartão",
  apple_pay: "Apple Pay",
  nao_informado: "Não informado / legado",
};

export const dataHora = (value) =>
  new Date(value).toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  });

export const dataCurta = (value) =>
  new Date(value).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

export const hora = (value) =>
  new Date(value).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });

export { moeda };

// Valor inteiro para os rótulos do eixo do gráfico (ex.: "R$ 1.200").
export const moedaCurta = (valor, casas = 0) =>
  `R$ ${Number(valor).toLocaleString("pt-BR", {
    minimumFractionDigits: casas,
    maximumFractionDigits: casas,
  })}`;

export const decimal = (valor) =>
  Number(valor).toLocaleString("pt-BR", { maximumFractionDigits: 1 });

export function percentual(parte, total) {
  const base = Number(total);
  if (!(base > 0)) return 0;
  return Math.max(0, Math.min(100, Math.round((Number(parte) / base) * 100)));
}

// "3h 05min", "45min". Recebe datas ISO.
export function duracao(inicio, fim) {
  const minutos = Math.max(
    0,
    Math.floor((new Date(fim) - new Date(inicio)) / 60000),
  );
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  if (!h) return `${m}min`;
  return m ? `${h}h ${String(m).padStart(2, "0")}min` : `${h}h`;
}

// Menor passo "redondo" (1, 2, 2,5, 5 × 10^n) que seja >= bruto.
export function passoLimpo(bruto) {
  const base = 10 ** Math.floor(Math.log10(bruto));
  const fator = bruto / base;
  const escolhido = [1, 2, 2.5, 5, 10].find((f) => f >= fator - 1e-9);
  return escolhido * base;
}
