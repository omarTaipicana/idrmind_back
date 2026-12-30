const { AsyncLocalStorage } = require("node:async_hooks");
const english = require("./psychometricReportsEnglish.json");
const reportLocale = new AsyncLocalStorage();

function formatLocale() {
  return reportLocale.getStore() === "en" ? "en-US" : "es-EC";
}

function withReportLocale(language, render) {
  return reportLocale.run(language === "en" ? "en" : "es", render);
}

function reportText(value) {
  if (reportLocale.getStore() !== "en" || typeof value !== "string") return value;
  const text = value.trim();
  if (Object.hasOwn(english, text)) return english[text];
  const translated = text
    .replace(/^Página (\d+)$/, "Page $1")
    .replace(/^(\d+) resultados incluidos$/, "$1 results included")
    .replace(/^Consolidado de (\d+) evaluaciones psicométricas completadas\.$/, "Summary of $1 completed psychometric assessments.")
    .replace(/^El informe de (.+?) presenta tendencias consolidadas\. Una sesión de interpretación permite relacionar estos hallazgos con la realidad de la empresa, sus equipos, liderazgo, comunicación, negociación y productividad, y convertirlos en oportunidades de desarrollo\.$/, "The report for $1 presents consolidated trends. A review session can connect these findings to the company's teams, leadership, communication, negotiation and productivity and identify opportunities for development.")
    .replace(/^Informe Proyecto Pensar - /, "Proyecto Pensar report - ")
    .replace(/^Informe empresarial Proyecto Pensar - /, "Proyecto Pensar company report - ")
    .replace(/^La evaluación registra un puntaje de (.+?) sobre 90, con clasificación (.+?)\. Este indicador refleja la forma en que la persona aborda acuerdos, intereses y situaciones de negociación\.$/, "The assessment records a score of $1 out of 90, classified as $2. This indicator reflects how the participant approaches agreements, interests and negotiations.");
  if (translated !== text) return translated;
  const colon = text.indexOf(":");
  if (colon !== -1) {
    const fullLabel = text.slice(0, colon + 1);
    const label = text.slice(0, colon);
    if (Object.hasOwn(english, fullLabel)) return english[fullLabel] + text.slice(colon + 1);
    if (Object.hasOwn(english, label)) return english[label] + text.slice(colon);
  }
  return value;
}

module.exports = { withReportLocale, reportText, formatLocale };
