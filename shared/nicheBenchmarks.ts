/**
 * Benchmarks por nicho (fonte unica, servidor e cliente). Faixas [min, max].
 * Fontes originais: Meta Business Insights, WordStream, Google Ads BR 2025.
 * Sao premissas de mercado, NAO resultado garantido: a tela deve rotulá-las assim.
 */
export interface NicheBenchmarkEntry {
  cpc:   [number, number];
  cpl:   [number, number];
  cpa:   [number, number];
  cpm:   [number, number];
  ctr:   [number, number];
  roas:  [number, number];
  label: string;
}
export const MARKET_NICHE_BENCHMARKS: Record<string, NicheBenchmarkEntry> = {
  // Imóveis / Real Estate
  "imoveis":        { cpc:[3.50,8.00],  cpl:[45,150],   cpa:[800,3000],  cpm:[18,40],  ctr:[0.8,2.2],  roas:[3,8],   label:"Imóveis" },
  "imobiliaria":    { cpc:[3.50,8.00],  cpl:[45,150],   cpa:[800,3000],  cpm:[18,40],  ctr:[0.8,2.2],  roas:[3,8],   label:"Imóveis" },
  "alto padrao":    { cpc:[5.00,12.00], cpl:[80,250],   cpa:[1500,5000], cpm:[25,60],  ctr:[0.6,1.8],  roas:[4,10],  label:"Imóveis Alto Padrão" },
  // Educação / Cursos
  "educacao":       { cpc:[1.20,3.50],  cpl:[12,45],    cpa:[80,300],    cpm:[8,20],   ctr:[1.5,4.0],  roas:[5,15],  label:"Educação" },
  "curso":          { cpc:[1.20,3.50],  cpl:[12,45],    cpa:[80,300],    cpm:[8,20],   ctr:[1.5,4.0],  roas:[5,15],  label:"Cursos Online" },
  "infoproduto":    { cpc:[0.80,2.50],  cpl:[8,30],     cpa:[40,180],    cpm:[6,15],   ctr:[2.0,5.0],  roas:[6,20],  label:"Infoproduto" },
  // Saúde / Beleza
  "saude":          { cpc:[1.50,4.00],  cpl:[15,50],    cpa:[100,400],   cpm:[10,25],  ctr:[1.2,3.5],  roas:[4,12],  label:"Saúde" },
  "estetica":       { cpc:[1.00,3.00],  cpl:[10,35],    cpa:[60,200],    cpm:[8,18],   ctr:[1.8,4.5],  roas:[5,14],  label:"Estética" },
  "clinica":        { cpc:[2.00,5.00],  cpl:[20,70],    cpa:[150,500],   cpm:[12,30],  ctr:[1.0,2.8],  roas:[3,9],   label:"Clínica" },
  // E-commerce / Varejo
  "ecommerce":      { cpc:[0.60,2.00],  cpl:[5,20],     cpa:[25,120],    cpm:[5,14],   ctr:[2.5,6.0],  roas:[4,15],  label:"E-commerce" },
  "moda":           { cpc:[0.50,1.80],  cpl:[4,15],     cpa:[20,80],     cpm:[4,12],   ctr:[2.0,5.5],  roas:[3,10],  label:"Moda" },
  "varejo":         { cpc:[0.50,1.80],  cpl:[4,15],     cpa:[20,80],     cpm:[4,12],   ctr:[2.0,5.5],  roas:[3,10],  label:"Varejo" },
  // Serviços B2B
  "b2b":            { cpc:[4.00,10.00], cpl:[60,200],   cpa:[500,2000],  cpm:[20,50],  ctr:[0.5,1.5],  roas:[3,8],   label:"B2B" },
  "tecnologia":     { cpc:[3.00,8.00],  cpl:[40,150],   cpa:[300,1200],  cpm:[15,40],  ctr:[0.8,2.0],  roas:[4,10],  label:"Tecnologia" },
  "saas":           { cpc:[3.50,9.00],  cpl:[50,180],   cpa:[400,1500],  cpm:[18,45],  ctr:[0.6,1.8],  roas:[3,8],   label:"SaaS" },
  // Financeiro / Seguros
  "financeiro":     { cpc:[5.00,15.00], cpl:[80,300],   cpa:[600,2500],  cpm:[25,65],  ctr:[0.5,1.5],  roas:[3,7],   label:"Financeiro" },
  "seguro":         { cpc:[4.00,12.00], cpl:[60,220],   cpa:[400,1800],  cpm:[20,55],  ctr:[0.6,1.8],  roas:[3,8],   label:"Seguros" },
  // Alimentação
  "restaurante":    { cpc:[0.80,2.50],  cpl:[8,25],     cpa:[15,60],     cpm:[6,16],   ctr:[2.0,5.0],  roas:[3,8],   label:"Restaurante" },
  "alimentacao":    { cpc:[0.70,2.20],  cpl:[6,22],     cpa:[12,50],     cpm:[5,14],   ctr:[2.2,5.5],  roas:[3,9],   label:"Alimentação" },
  // Fitness / Academia
  "academia":       { cpc:[1.00,3.00],  cpl:[10,35],    cpa:[50,180],    cpm:[7,18],   ctr:[1.5,4.0],  roas:[4,11],  label:"Academia/Fitness" },
  "fitness":        { cpc:[1.00,3.00],  cpl:[10,35],    cpa:[50,180],    cpm:[7,18],   ctr:[1.5,4.0],  roas:[4,11],  label:"Fitness" },
  // Default genérico
  "default":        { cpc:[1.50,4.00],  cpl:[15,50],    cpa:[100,400],   cpm:[10,25],  ctr:[1.2,3.5],  roas:[4,10],  label:"Geral" },
};

