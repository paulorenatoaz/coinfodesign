"use strict";

const get = id => document.getElementById(id);
const nSelect = get("n-select");
const tauSelect = get("tau-select");
const sliders = [...document.querySelectorAll("#individual-controls input")];
const nValues = [...nSelect.options].map(option => Number(option.value));
const taus = [...tauSelect.options].map(option => option.value);
const table = get("panorama-table");
const defaultPercents = sliders.map(input => Number(input.defaultValue));
const state = {
  n: Number(nSelect.value),
  tau: tauSelect.value,
  percents: defaultPercents,
  mode: "uni",
  shared: Number(get("shared-p").defaultValue),
  individual: null,
};
const keyFor = (n, tau) => `n${n}-tau${tau}`;
const sensor = i => `S<sub>${i}</sub>`;
const atom = html => `<span class="atom">${html}</span>`;
const sum = terms => terms.map(atom).join(" + ");
const caseLabel = c => `n = ${c.n_per_class} · τ = ${c.tau.replace(".", ",")}`;
let cases;
let weights;

function structuredBreaks(html) {
  return html.replace(/(<\/sub>|<\/sup>|[)\]])(?=[x(\[])/g, "$1<wbr>");
}

function power(factor, exponent) {
  return exponent === 1 ? factor : `${factor}<sup>${exponent}</sup>`;
}

// Division-free sum scaled by 100^5. Integer slider values give exact products.
function computeRNumerator(canonicalPairs, percents) {
  let total = 0;
  for (const [subset, coeff] of canonicalPairs) {
    let term = coeff;
    for (let i = 1; i <= percents.length; i++) {
      term *= subset.includes(i) ? percents[i - 1] : 100 - percents[i - 1];
    }
    total += term;
  }
  return total;
}

function formatPercentBR(numerator) {
  const thousandths = Math.round(numerator / 1e5);
  const integer = Math.floor(thousandths / 1000);
  const fraction = String(thousandths % 1000).padStart(3, "0");
  return fraction === "000" ? `${integer}%` : `${integer},${fraction}%`;
}

function renderPlate(c) {
  get("plate-case").textContent = caseLabel(c);
  get("plate-count").textContent = `${c.states} dos 32 estados`;
  const plot = get("dots");
  const description = [...plot.querySelectorAll("[data-k]")].map(column => {
    const k = Number(column.dataset.k);
    const marks = column.querySelectorAll(".dot");
    marks.forEach((mark, i) => { mark.dataset.success = String(i < c.counts[k]); });
    return `${k} sensores disponíveis: ${c.counts[k]} de ${marks.length} estados com sucesso`;
  });
  plot.setAttribute("aria-label", `Contagem dos 32 estados por cardinalidade. ${description.join(". ")}.`);
}

function renderChart(c, probabilitiesChanged) {
  const chart = get("chart-container");
  const markerFor = key => chart.querySelector(`[data-case="${key}"]`);
  if (probabilitiesChanged) {
    for (const path of chart.querySelectorAll("path[data-tau]")) {
      const coords = nValues.map(n => {
        const key = keyFor(n, path.dataset.tau);
        const mark = markerFor(key);
        const y = ((1e10 - weights.get(key).numerator) / 1e8).toFixed(8);
        mark.setAttribute("y", `${y}%`);
        return `${parseFloat(mark.getAttribute("x"))},${y}`;
      });
      path.setAttribute("d", `M ${coords.join(" L ")}`);
    }
  }
  const selected = markerFor(c.case_key);
  const x = selected.getAttribute("x");
  const y = selected.getAttribute("y");
  get("chart-selected").setAttribute("cx", x);
  get("chart-selected").setAttribute("cy", y);
  get("chart-guide").setAttribute("x1", x);
  get("chart-guide").setAttribute("x2", x);
  get("chart-guide").setAttribute("y1", y);
  const label = `${caseLabel(c)} · R = ${weights.get(c.case_key).percent}`;
  get("chart-case").textContent = label;
  chart.setAttribute("aria-label", `Quatro séries de confiabilidade por tamanho de treino. Ponto selecionado: ${label}. Consulte a tabela para os valores.`);
}

const shared = get("shared-p");
const modes = [...document.querySelectorAll('[name="lab-mode"]')];
const sensorIds = sliders.map((_, index) => index + 1);
const equalPercents = value => sliders.map(() => value);
const withValue = (values, i, value) => values.map((p, j) => i === j ? value : p);
const digits = new Intl.NumberFormat("pt-BR", {minimumFractionDigits: 3, maximumFractionDigits: 3});
const percent = numerator => digits.format(numerator / 1e8) + "%";
let frame;
let plotCache;
let plottedGeometry;
let renderedProbabilities;
let plateScenario;
let mathKey;
let logic;

function logicTree(groups) {
  const gate = (op, inputs) => inputs.length === 1 ? inputs[0] : {op, inputs};
  if (!groups.length) return false;
  if (groups.some(g => !g.length)) return true;
  if (groups.length === 1) return gate("and", groups[0]);
  const common = groups[0].filter(i => groups.every(g => g.includes(i)));
  if (common.length) return gate("and", [...common, logicTree(groups.map(g => g.filter(i => !common.includes(i))))]);
  const singles = groups.filter(g => g.length === 1);
  if (singles.length && singles.length !== groups.length) {
    return gate("or", [...singles.flat(), logicTree(groups.filter(g => g.length > 1))]);
  }
  return gate("or", groups.map(g => gate("and", g)));
}

function accepts(node, available) {
  if (typeof node === "boolean") return node;
  if (typeof node === "number") return available.includes(node);
  const values = node.inputs.map(input => accepts(input, available));
  return node.op === "and" ? values.every(Boolean) : values.some(Boolean);
}

function exactLogic(c) {
  const tree = logicTree(c.minimal_sets);
  const successKeys = new Set(c.canonical.map(([subset]) => subset.join(",")));
  const exact = Array.from({length: 2 ** sensorIds.length}, (_, mask) =>
    sensorIds.filter((_, i) => mask & (1 << i))
  ).every(available => accepts(tree, available) === successKeys.has(available.join(",")));
  return exact ? tree : null;
}

function condition(node, c) {
  if (node === null) {
    // Every term fixes every sensor, including absent sensors in nonmonotone families.
    return c.canonical.map(([available]) => "(" + sensorIds.map(i =>
      (available.includes(i) ? "" : "¬") + sensor(i)
    ).join(" ∧ ") + ")").join(" ∨ ");
  }
  if (typeof node === "boolean") return node ? "verdadeiro" : "falso";
  if (typeof node === "number") return sensor(node);
  return node.inputs.map(child => typeof child === "object" ? "(" + condition(child, c) + ")" : condition(child, c))
    .join(node.op === "and" ? " ∧ " : " ∨ ");
}

function factoredProbability(node) {
  if (node === null) return null;
  if (typeof node === "boolean") return {text: node ? "1" : "0", sensors: []};
  if (typeof node === "number") return {text: "p<sub>" + node + "</sub>", sensors: [node]};
  const terms = node.inputs.map(factoredProbability);
  if (terms.some(term => !term)) return null;
  const sensors = terms.flatMap(term => term.sensors);
  if (sensors.length !== new Set(sensors).size) return null;
  const group = text => /[+−]/.test(text) ? "[" + text + "]" : text;
  const [first, second] = terms;
  if (node.op === "and") return {text: terms.map(term => group(term.text)).join(""), sensors};
  if (terms.length === 2 && typeof node.inputs[0] === "number") {
    return {text: first.text + " + (1−" + first.text + ")" + group(second.text), sensors};
  }
  return {text: "1 − " + terms.map(term => "(1−" + group(term.text) + ")").join(""), sensors};
}

function drawLogic(node, percents) {
  if (node === null) return "<p>Na expressão, ¬ indica um sensor indisponível.</p>";
  if (typeof node === "boolean") return "";
  const wires = [], boxes = [];
  let leaf = 0;
  function place(part) {
    if (typeof part === "number") {
      const y = 16 + 27 * leaf++;
      const p = percents[part - 1];
      boxes.push('<text x="0" y="' + (y + 4) + '" class="' + (p === 0 ? "logic-zero" : "") + '">S' + part + ' · ' + p + '%</text>');
      return {x: 63, y};
    }
    const children = part.inputs.map(place);
    const x = Math.max(...children.map(child => child.x)) + 59;
    const y = (children[0].y + children.at(-1).y) / 2;
    for (const child of children) {
      wires.push('<path d="M' + child.x + ',' + child.y + ' H' + (x - 30) + ' V' + y + ' H' + (x - 19) + '"/>');
    }
    boxes.push('<rect x="' + (x - 19) + '" y="' + (y - 11) + '" width="38" height="22" rx="4"/>'
      + '<text x="' + x + '" y="' + (y + 4) + '" text-anchor="middle">' + (part.op === "and" ? "E" : "OU") + '</text>');
    return {x: x + 19, y};
  }
  const end = place(node);
  wires.push('<path d="M' + end.x + ',' + end.y + ' h14"/>');
  boxes.push('<text x="' + (end.x + 19) + '" y="' + (end.y + 4) + '">Sucesso</text>');
  return '<svg viewBox="0 0 ' + (end.x + 68) + ' ' + (leaf * 27 + 4) + '" aria-hidden="true">' + wires.join("") + boxes.join("") + '</svg>';
}

function renderMath(c, multi, numerator) {
  const key = c.case_key + ":" + multi;
  if (mathKey !== key) {
    mathKey = key;
    logic = multi ? exactLogic(c) : null;
    const factored = multi ? factoredProbability(logic) : null;
    get("general-h").innerHTML = multi
      ? "H(<b>x</b>) = ∑<sub>A ∈ Ω</sub> ∏<sub>i ∈ A</sub> x<sub>i</sub>"
      : "H(x) = ∑<sub>k=0 a 5</sub> a<sub>k</sub>x<sup>k</sup>";
    get("scenario-h").innerHTML = multi
      ? "H(<b>x</b>) = " + structuredBreaks(c.h_structured_html)
      : "H(x) = " + sum(c.h_univariate_html.split(" + "));
    get("substitution").innerHTML = multi ? "x<sub>i</sub> ↦ p<sub>i</sub>/(1−p<sub>i</sub>)" : "x ↦ p/(1−p)";
    get("general-r").innerHTML = multi
      ? "R(<b>p</b>) = ∏<sub>j</sub>(1−p<sub>j</sub>) <wbr>H(p<sub>1</sub>/(1−p<sub>1</sub>), …, p<sub>5</sub>/(1−p<sub>5</sub>))"
      : "R(p) = (1−p)<sup>5</sup> H(p/(1−p))";
    const terms = c.counts.map((count, k) => {
      if (!count) return "";
      return (count === 1 ? "" : count) + (k ? power("p", k) : "")
        + (k < sensorIds.length ? power("(1−p)", sensorIds.length - k) : "");
    }).filter(Boolean);
    get("scenario-r").innerHTML = multi
      ? "R(<b>p</b>) = " + (factored ? factored.text.replace(/(<\/sub>|[)\]])(?=[p(\[])/g, "$1<wbr>")
        : "∑<sub>A ∈ Ω</sub> ∏<sub>i ∈ A</sub>p<sub>i</sub> <wbr>∏<sub>i ∉ A</sub>(1−p<sub>i</sub>)")
      : "R(p) = " + (sum(terms) || "0");
    if (multi) get("lab-condition").innerHTML = condition(logic, c);
  }
  get("math-eval").textContent = "Avaliação atual: " + percent(numerator);
  if (multi) get("logic-diagram").innerHTML = drawLogic(logic, state.percents);
  if (multi) get("logic-diagram").setAttribute("aria-label", state.percents.map((p, i) => "S" + (i+1) + ": " + p + "%").join(", "));
}

function curveFor(c, multi) {
  const key = multi ? [c.case_key, ...state.percents].join(":") : c.case_key;
  if (plotCache?.key === key) return plotCache;
  const points = Array.from({length: 101}, (_, position) => {
    // Two straight segments in availability space: 0 → current vector → 100.
    const availability = multi ? state.percents.map(current =>
      position <= 50 ? current * (position / 50) : current + (100 - current) * ((position - 50) / 50)
    ) : equalPercents(position);
    return [position, computeRNumerator(c.canonical, availability)];
  });
  plotCache = {key, points};
  return plotCache;
}

function renderCurve(c, multi, numerator) {
  const svg = get("lab-plot");
  const width = Math.round(svg.getBoundingClientRect().width);
  if (!width) return;
  const height = width < 450 ? 214 : 250;
  const left = 43, right = width - 19, top = 17, bottom = height - 42;
  const x = position => left + (right - left) * position / 100;
  const y = r => bottom - (bottom - top) * r / 1e10;
  const {key, points} = curveFor(c, multi);
  const position = multi ? 50 : state.shared;
  const geometry = key + ":" + width;
  if (geometry !== plottedGeometry) {
    plottedGeometry = geometry;
    const ticks = [0,25,50,75,100];
    const grid = ticks.map(value =>
      '<line class="lab-chart-grid" x1="' + left + '" x2="' + right + '" y1="' + y(value * 1e8) + '" y2="' + y(value * 1e8) + '"/>'
      + '<text x="' + (left - 6) + '" y="' + (y(value * 1e8) + 4) + '" text-anchor="end">' + value + '%</text>'
    ).join("");
    const xTicks = multi
      ? [[0, "Todos a 0%", "start"], [50, "Atual", "middle"], [100, "Todos a 100%", "end"]]
      : ticks.map(value => [value, value + "%", "middle"]);
    const labels = xTicks.map(([value, label, align]) =>
      '<text x="' + x(value) + '" y="' + (bottom + 18) + '" text-anchor="' + align + '">' + label + '</text>'
    ).join("");
    const path = points.map(([position, result]) => [x(position).toFixed(2), y(result).toFixed(2)].join(",")).join(" L ");
    const axisLabel = multi ? "Configuração dos sensores" : "Disponibilidade comum dos sensores";
    svg.setAttribute("viewBox", "0 0 " + width + " " + height);
    svg.innerHTML = grid + labels + '<path id="reliability-path" class="lab-chart-path" d="M ' + path + '"/>'
      + '<line id="lab-guide" class="lab-chart-guide"/>'
      + '<circle id="lab-marker" class="lab-chart-point" r="5"/>'
      + '<text x="' + (left + right) / 2 + '" y="' + (height - 4) + '" text-anchor="middle">' + axisLabel + '</text>';
  }
  const guide = get("lab-guide");
  const marker = get("lab-marker");
  guide.setAttribute("x1", x(position));
  guide.setAttribute("x2", x(position));
  guide.setAttribute("y1", y(numerator));
  guide.setAttribute("y2", bottom);
  marker.setAttribute("cx", x(position));
  marker.setAttribute("cy", y(numerator));
  get("plot-summary").textContent = multi
    ? "A curva varia as cinco disponibilidades em conjunto: parte de todas a 0%, passa pelos valores dos controles e segue até todas a 100%. Configuração atual: " + percent(numerator) + " de confiabilidade."
    : "O controle desloca o ponto sobre a curva deste cenário. Ponto atual: " + position + "% → " + percent(numerator) + ".";
}

function renderImpact(c, numerator) {
  const impacts = state.percents.map((_, i) => numerator - computeRNumerator(c.canonical, withValue(state.percents, i, 0)));
  const axis = impacts.some(value => value < 0) ? 50 : 0;
  const max = Math.max(1e8, ...impacts.map(Math.abs));
  get("impact-chart").innerHTML = impacts.map((value, i) => {
    const width = Math.abs(value) / max * (100 - axis);
    const start = axis - (value < 0 ? width : 0);
    const label = (value < 0 ? "−" : value > 0 ? "+" : "") + digits.format(Math.abs(value) / 1e8);
    return '<li><b>' + sensor(i + 1) + '</b><span class="impact-track" aria-hidden="true" style="--axis:' + axis
      + '%"><i class="impact-bar ' + (value < 0 ? "negative" : "") + '" style="left:' + start + '%;width:' + width
      + '%"></i></span><span class="impact-value">' + label + '<span class="sr"> pontos percentuais</span></span></li>';
  }).join("");
  get("impact-scale").textContent = "Diferença em pontos percentuais (p.p.)";
}

function renderLaboratory(c) {
  const multi = state.mode === "multi";
  const numerator = weights.get(c.case_key).numerator;
  get("lab-r-value").textContent = percent(numerator);
  get("success-count").textContent = c.states + " de " + (2 ** sensorIds.length) + " configurações satisfatórias";
  get("plot-title").textContent = multi ? "Curva de confiabilidade do sistema" : "Curva de confiabilidade R(p)";
  for (const id of ["individual-controls", "insights", "preset-shared"]) get(id).hidden = !multi;
  get("shared-control").hidden = multi;
  renderCurve(c, multi, numerator);
  renderMath(c, multi, numerator);
  if (multi) renderImpact(c, numerator);
}

function updateSlider(input, value) {
  input.value = value;
  input.setAttribute("aria-valuetext", value + "%");
  get(input.id + "-out").textContent = value + "%";
}

function setMode(mode) {
  state.mode = mode;
  if (mode === "multi" && state.individual === null) state.individual = equalPercents(state.shared);
  state.percents = mode === "multi" ? state.individual : equalPercents(state.shared);
  updateSlider(shared, state.shared);
  if (state.individual) sliders.forEach((input, i) => updateSlider(input, state.individual[i]));
  renderAll();
}

function queueRender() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = undefined;
    renderAll();
  });
}

function renderTable(c, probabilitiesChanged) {
  if (probabilitiesChanged) {
    for (const [key, value] of weights) get(`r-cell-${key}`).textContent = value.percent;
  }
  const previous = table.querySelector(".selected");
  const selected = get(`row-${c.case_key}`);
  previous?.classList.remove("selected");
  previous?.querySelector(".choose").setAttribute("aria-pressed", "false");
  selected.classList.add("selected");
  selected.querySelector(".choose").setAttribute("aria-pressed", "true");
  get("table-current").textContent = `Seleção atual · ${caseLabel(c)}`;
}

function renderAll() {
  const probabilities = state.percents.join(",");
  const probabilitiesChanged = probabilities !== renderedProbabilities;
  if (probabilitiesChanged) {
    renderedProbabilities = probabilities;
    weights = new Map([...cases].map(([key, c]) => {
      const numerator = computeRNumerator(c.canonical, state.percents);
      return [key, {numerator, percent: formatPercentBR(numerator)}];
    }));
  }
  const selected = cases.get(keyFor(state.n, state.tau));
  if (plateScenario !== selected.case_key) {
    plateScenario = selected.case_key;
    renderPlate(selected);
  }
  renderLaboratory(selected);
  renderChart(selected, probabilitiesChanged);
  renderTable(selected, probabilitiesChanged);
}

function selectScenario(n, tau) {
  state.n = n;
  state.tau = tau;
  nSelect.value = String(n);
  tauSelect.value = tau;
  renderAll();
  get("announce").textContent = `Caso selecionado, ${caseLabel(cases.get(keyFor(n, tau)))}.`;
}

function setDetail(button, open) {
  get(button.getAttribute("aria-controls")).hidden = !open;
  button.setAttribute("aria-expanded", String(open));
  button.firstElementChild.textContent = open ? "−" : "+";
}

function wireDisclosure() {
  table.addEventListener("click", event => {
    const button = event.target.closest(".details-btn");
    if (button) setDetail(button, button.getAttribute("aria-expanded") === "false");
  });
  function openLinkedSection() {
    const target = get(location.hash.slice(1));
    const panel = target?.querySelector("details");
    if (panel) panel.open = true;
  }
  window.addEventListener("hashchange", openLinkedSection);
  openLinkedSection();
}

function wireControls() {
  for (const select of [nSelect, tauSelect]) {
    select.addEventListener("change", () => selectScenario(Number(nSelect.value), tauSelect.value));
  }
  for (const radio of modes) radio.addEventListener("change", () => setMode(radio.value));
  shared.addEventListener("input", () => {
    state.shared = Number(shared.value);
    state.percents = equalPercents(state.shared);
    updateSlider(shared, state.shared);
    queueRender();
  });
  sliders.forEach((input, i) => input.addEventListener("input", () => {
    state.individual[i] = Number(input.value);
    updateSlider(input, state.individual[i]);
    queueRender();
  }));
  for (const input of [shared, ...sliders]) input.addEventListener("change", () => {
    const c = cases.get(keyFor(state.n, state.tau));
    get("announce").textContent = "Confiabilidade do sistema: " + percent(computeRNumerator(c.canonical, state.percents)) + ".";
  });
  get("preset-reset").addEventListener("click", () => {
    if (state.mode === "multi") state.individual = [...defaultPercents];
    else state.shared = Number(shared.defaultValue);
    setMode(state.mode);
  });
  get("preset-shared").addEventListener("click", () => {
    state.individual = equalPercents(state.shared);
    setMode("multi");
  });
  new ResizeObserver(() => {
    const c = cases.get(keyFor(state.n, state.tau));
    renderCurve(c, state.mode === "multi", weights.get(c.case_key).numerator);
  }).observe(get("lab-plot"));
  table.addEventListener("click", event => {
    const button = event.target.closest(".choose");
    if (button) {
      const {n, tau} = button.closest("tr").dataset;
      selectScenario(Number(n), tau);
    }
  });
  for (const control of [nSelect, tauSelect, shared, ...sliders, ...modes, get("preset-reset"), ...table.querySelectorAll(".choose")]) {
    control.disabled = false;
  }
}

async function main() {
  wireDisclosure();
  try {
    const response = await fetch("data/cases.json");
    if (!response.ok) throw new Error();
    const data = await response.json();
    cases = new Map(data.cases.map(c => [c.case_key, c]));
    if (data.cases.length !== nValues.length * taus.length ||
        nValues.some(n => taus.some(tau => !cases.has(keyFor(n, tau))))) {
      throw new Error();
    }
    setMode("uni");
    wireControls();
  } catch {
    const message = get("lab-error");
    message.textContent = "Não foi possível carregar os dados dos cenários. Recarregue a página. O cenário inicial e a tabela continuam disponíveis para leitura.";
    message.hidden = false;
  }
}

main();
