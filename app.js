import { evaluateDeal, buildShareSummary, formatMoney, DEFAULTS_LOCKED } from './engine.js';

const $ = (id) => document.getElementById(id);

const els = {
  partnerModeToggle: $('partnerModeToggle'),
  purchasePrice: $('purchasePrice'),
  arv: $('arv'),
  holdingMonths: $('holdingMonths'),
  sqft: $('sqft'),
  arvConfidence: $('arvConfidence'),
  refreshLevel: $('refreshLevel'),
  renoScopeAdditional: $('renoScopeAdditional'),
  notes: $('notes'),

  advancedSettings: $('advancedSettings'),
  frictionPercent: $('frictionPercent'),
  interestRateAnnual: $('interestRateAnnual'),
  pointsPercent: $('pointsPercent'),
  ltvPurchase: $('ltvPurchase'),
  closingCosts: $('closingCosts'),
  carryOtherMonthly: $('carryOtherMonthly'),
  tableStakesFlat: $('tableStakesFlat'),
  baseTableStakes: $('baseTableStakes'),
  refreshRatePerSqft: $('refreshRatePerSqft'),
  renoScopeAdditionalAdmin: $('renoScopeAdditionalAdmin'),

  runBtn: $('runBtn'),
  saveBtn: $('saveBtn'),
  formError: $('formError'),

  resultsCard: $('resultsCard'),
  modeBadge: $('modeBadge'),
  finalDecision: $('finalDecision'),
  calcGrid: $('calcGrid'),
  gates: $('gates'),
  copySummaryBtn: $('copySummaryBtn'),

  overrideCard: $('overrideCard'),
  overrideDecision: $('overrideDecision'),
  overrideReason: $('overrideReason'),
  applyOverrideBtn: $('applyOverrideBtn'),
  overrideError: $('overrideError'),

  filterDecision: $('filterDecision'),
  savedList: $('savedList'),
  clearAllBtn: $('clearAllBtn'),
};

const LS_KEY = 'dealGates.savedDeals.v1';

let lastRun = null; // { inputs, result, finalDecisionDisplayed, override? }

function parseNum(v) {
  if (v == null) return NaN;
  const s = String(v).trim().replace(/[$,\s]/g, '');
  if (!s) return NaN;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function setPartnerModeUI(on) {
  els.modeBadge.textContent = on ? 'Partner Mode: assumptions locked' : 'Admin Mode: assumptions editable';
  els.advancedSettings.hidden = on;
  els.overrideCard.hidden = on;

  // In Partner Mode, we still show notes but limit already.
  // Ensure advanced fields are populated when switching to admin.
  if (!on) {
    els.frictionPercent.value ||= String(DEFAULTS_LOCKED.frictionPercent);
    els.interestRateAnnual.value ||= String(DEFAULTS_LOCKED.interestRateAnnual);
    els.pointsPercent.value ||= String(DEFAULTS_LOCKED.pointsPercent);
    els.ltvPurchase.value ||= String(DEFAULTS_LOCKED.ltvPurchase);
    els.closingCosts.value ||= String(DEFAULTS_LOCKED.closingCosts);
    els.carryOtherMonthly.value ||= String(DEFAULTS_LOCKED.carryOtherMonthly);
    els.tableStakesFlat.value ||= String(DEFAULTS_LOCKED.tableStakesFlat);
    els.baseTableStakes.value ||= String(DEFAULTS_LOCKED.baseTableStakes);
    els.refreshRatePerSqft.value ||= String(DEFAULTS_LOCKED.refreshRatePerSqft);
    els.renoScopeAdditionalAdmin.value ||= String(DEFAULTS_LOCKED.renoScopeAdditional);
  }

  // If switching to Partner Mode, clear any override UI state
  if (on) {
    els.overrideDecision.value = '';
    els.overrideReason.value = '';
    els.overrideError.textContent = '';
  }
}

function getRefreshRateFromLevel(level) {
  if (level === 'entry') return 25;
  if (level === 'high') return 45;
  return 35; // mid
}

function readGateInputs() {
  // Gate 3 risks
  const riskClasses = {
    foundation: $('risk_foundation').value,
    waterDrainage: $('risk_waterDrainage').value,
    roof: $('risk_roof').value,
    electrical: $('risk_electrical').value,
    hvac: $('risk_hvac').value,
    sewerPlumbing: $('risk_sewerPlumbing').value,
    unpermittedStructural: $('risk_unpermittedStructural').value,
  };

  // Gate 4 levers
  const levers = {
    bedBathChange: $('lever_bedBathChange').checked,
    layoutNormalization: $('lever_layoutNormalization').checked,
    addLegalSqft: $('lever_addLegalSqft').checked,
    unitReconfiguration: $('lever_unitReconfiguration').checked,
    aduJadu: $('lever_aduJadu').checked,
    lotOptionality: $('lever_lotOptionality').checked,
  };

  // Gate 5
  const regulatory = {
    zoningUse: $('reg_zoningUse').value,
    permits: $('reg_permits').value,
    disclosures: $('reg_disclosures').value,
    reports: $('reg_reports').value,
    floodFireHoa: $('reg_floodFireHoa').value,
  };

  // Gate 6
  const complexity = {
    tradeCount: $('cx_tradeCount').value,
    sequencing: $('cx_sequencing').value,
    cityInteraction: $('cx_cityInteraction').value,
    timelineSensitivity: $('cx_timelineSensitivity').value,
  };

  // Gate 7
  const capital = {
    vsOtherDeals: $('cap_vsOtherDeals').value,
    vsSmallerFaster: $('cap_vsSmallerFaster').value,
    vsWaiting: $('cap_vsWaiting').value,
  };

  return { riskClasses, levers, regulatory, complexity, capital };
}

function validateInputs(inputs) {
  const errs = [];
  if (!Number.isFinite(inputs.purchasePrice) || inputs.purchasePrice <= 0) errs.push('Enter a valid Purchase Price.');
  if (!Number.isFinite(inputs.arv) || inputs.arv <= 0) errs.push('Enter a valid ARV.');
  if (Number.isFinite(inputs.purchasePrice) && Number.isFinite(inputs.arv) && inputs.arv <= inputs.purchasePrice) {
    errs.push('ARV must be greater than Purchase Price.');
  }

  if (inputs.partnerMode) {
    // Require all gate selections (they have defaults; this is mainly to guard against DOM issues)
    const { riskClasses, regulatory, complexity, capital } = inputs;
    const requiredMaps = [riskClasses, regulatory, complexity, capital];
    for (const m of requiredMaps) {
      for (const [k, v] of Object.entries(m)) {
        if (!v) errs.push(`Missing selection: ${k}`);
      }
    }
    if (!inputs.arvConfidence) errs.push('Select Gate 1 ARV confidence.');
    if (!Number.isFinite(inputs.holdingMonths) || inputs.holdingMonths <= 0) errs.push('Select holding months.');
  }

  return errs;
}

function renderCalculations(calcs) {
  const items = [
    ['Est. Profit (estimate)', formatMoney(calcs.estimatedProfit)],
    ['Decision Space', formatMoney(calcs.decisionSpace)],
    ['Gross Spread', formatMoney(calcs.grossSpread)],
    [`Friction (${Math.round(calcs.frictionPercent * 100)}%)`, formatMoney(calcs.frictionCost)],
    ['Table Stakes', formatMoney(calcs.tableStakes)],
    ['Total Reno (TS + scope)', formatMoney(calcs.totalRenoCost)],
    ['Loan Amount', formatMoney(calcs.loanAmount)],
    ['Down Payment', formatMoney(calcs.downPayment)],
    ['Points Cost', formatMoney(calcs.pointsCost)],
    ['Interest Cost', formatMoney(calcs.interestCost)],
    ['Other Carry', formatMoney(calcs.carryOtherCost)],
    ['Total Carry', formatMoney(calcs.totalCarryCost)],
    ['Closing Costs', formatMoney(calcs.closingCosts)],
    ['Used Scaled Table Stakes', calcs.usedScaledTableStakes ? 'Yes' : 'No'],
  ];

  els.calcGrid.innerHTML = items.map(([k, v]) => `
    <div class="kv">
      <div class="k">${k}</div>
      <div class="v">${v}</div>
    </div>
  `).join('');
}

function pillClass(status) {
  if (status === 'PASS') return 'pass';
  if (status === 'CONDITIONAL') return 'cond';
  return 'fail';
}

function renderGates(gates) {
  els.gates.innerHTML = gates.map(g => {
    const bullets = (g.bullets || []).map(b => `<li>${escapeHtml(b)}</li>`).join('');
    return `
      <details class="gate" open>
        <summary>
          <div>
            <div class="title">${g.id} — ${escapeHtml(g.name)}</div>
            <div class="meta">${escapeHtml(g.question)}</div>
          </div>
          <span class="pill ${pillClass(g.status)}">${g.status}</span>
        </summary>
        <div class="body">
          <div><strong>${escapeHtml(g.headline || '')}</strong></div>
          <ul>${bullets}</ul>
          <div class="next">Next: ${escapeHtml(g.nextAction || '')}</div>
        </div>
      </details>
    `;
  }).join('');
}

function renderFinalDecision(finalDecision, calcs) {
  let title = '';
  let detail = '';
  if (finalDecision === 'KILL') {
    title = 'KILL';
    detail = `Failing gates or thin decision space. Est. profit: ${formatMoney(calcs.estimatedProfit)}.`;
  } else if (finalDecision === 'PASS') {
    title = 'PASS (needs more work)';
    detail = `No hard failures, but too many conditionals. Est. profit: ${formatMoney(calcs.estimatedProfit)}.`;
  } else {
    title = 'ADVANCE TO UNDERWRITING';
    detail = `No failures and conditionals are manageable. Est. profit: ${formatMoney(calcs.estimatedProfit)}.`;
  }

  els.finalDecision.innerHTML = `
    <p class="big">${title}</p>
    <p class="small">${escapeHtml(detail)}</p>
  `;
}

function escapeHtml(s) {
  return String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function loadSavedDeals() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveDeals(list) {
  localStorage.setItem(LS_KEY, JSON.stringify(list));
}

function renderSavedList() {
  const deals = loadSavedDeals();
  const filter = els.filterDecision.value;
  const filtered = filter === 'ALL' ? deals : deals.filter(d => (d.finalDecisionDisplayed || d.finalDecision) === filter);

  if (!filtered.length) {
    els.savedList.innerHTML = `<div class="meta">No saved deals.</div>`;
    return;
  }

  els.savedList.innerHTML = filtered
    .sort((a,b) => (b.savedAt || 0) - (a.savedAt || 0))
    .map(d => {
      const decision = d.finalDecisionDisplayed || d.finalDecision;
      const profit = d.result?.calculations?.estimatedProfit;
      return `
        <div class="saved-item">
          <div class="row">
            <div>
              <div><strong>${decision}</strong> — Purchase ${formatMoney(d.inputs.purchasePrice)} | ARV ${formatMoney(d.inputs.arv)}</div>
              <div class="meta">Profit est: ${formatMoney(profit)} · Saved ${new Date(d.savedAt).toLocaleString()} · ${d.inputs.partnerMode ? 'Partner' : 'Admin'} Mode${d.overridden ? ' · Overridden' : ''}</div>
            </div>
          </div>
          <div class="btnrow">
            <button data-action="load" data-id="${d.id}">Load</button>
            <button data-action="delete" data-id="${d.id}" class="danger">Delete</button>
          </div>
        </div>
      `;
    }).join('');

  els.savedList.querySelectorAll('button[data-action]')
    .forEach(btn => btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-id');
      const action = btn.getAttribute('data-action');
      if (action === 'load') loadDeal(id);
      if (action === 'delete') deleteDeal(id);
    }));
}

function uid() {
  return Math.random().toString(16).slice(2) + Date.now().toString(16);
}

function loadDeal(id) {
  const deals = loadSavedDeals();
  const d = deals.find(x => x.id === id);
  if (!d) return;

  // Load form fields
  els.partnerModeToggle.checked = !!d.inputs.partnerMode;
  setPartnerModeUI(!!d.inputs.partnerMode);

  els.purchasePrice.value = String(d.inputs.purchasePrice);
  els.arv.value = String(d.inputs.arv);
  els.holdingMonths.value = String(d.inputs.holdingMonths);
  els.sqft.value = d.inputs.sqft ? String(d.inputs.sqft) : '';
  els.arvConfidence.value = d.inputs.arvConfidence || 'high';

  // Refresh level is not persisted; infer from refreshRate if present
  if (d.inputs.refreshRatePerSqft === 25) els.refreshLevel.value = 'entry';
  else if (d.inputs.refreshRatePerSqft === 45) els.refreshLevel.value = 'high';
  else els.refreshLevel.value = 'mid';

  els.renoScopeAdditional.value = String(d.inputs.renoScopeAdditional || DEFAULTS_LOCKED.renoScopeAdditional);
  els.notes.value = d.inputs.notes || '';

  // Gates
  const g = d.inputs;
  $('risk_foundation').value = g.riskClasses?.foundation || 'A';
  $('risk_waterDrainage').value = g.riskClasses?.waterDrainage || 'A';
  $('risk_roof').value = g.riskClasses?.roof || 'A';
  $('risk_electrical').value = g.riskClasses?.electrical || 'A';
  $('risk_hvac').value = g.riskClasses?.hvac || 'A';
  $('risk_sewerPlumbing').value = g.riskClasses?.sewerPlumbing || 'A';
  $('risk_unpermittedStructural').value = g.riskClasses?.unpermittedStructural || 'A';

  $('lever_bedBathChange').checked = !!g.levers?.bedBathChange;
  $('lever_layoutNormalization').checked = !!g.levers?.layoutNormalization;
  $('lever_addLegalSqft').checked = !!g.levers?.addLegalSqft;
  $('lever_unitReconfiguration').checked = !!g.levers?.unitReconfiguration;
  $('lever_aduJadu').checked = !!g.levers?.aduJadu;
  $('lever_lotOptionality').checked = !!g.levers?.lotOptionality;

  $('reg_zoningUse').value = g.regulatory?.zoningUse || 'Clean';
  $('reg_permits').value = g.regulatory?.permits || 'Clean';
  $('reg_disclosures').value = g.regulatory?.disclosures || 'Clean';
  $('reg_reports').value = g.regulatory?.reports || 'Clean';
  $('reg_floodFireHoa').value = g.regulatory?.floodFireHoa || 'Clean';

  $('cx_tradeCount').value = g.complexity?.tradeCount || 'Low';
  $('cx_sequencing').value = g.complexity?.sequencing || 'Low';
  $('cx_cityInteraction').value = g.complexity?.cityInteraction || 'Low';
  $('cx_timelineSensitivity').value = g.complexity?.timelineSensitivity || 'Low';

  $('cap_vsOtherDeals').value = g.capital?.vsOtherDeals || 'Unknown';
  $('cap_vsSmallerFaster').value = g.capital?.vsSmallerFaster || 'Unknown';
  $('cap_vsWaiting').value = g.capital?.vsWaiting || 'Unknown';

  // Admin overrides
  if (!d.inputs.partnerMode) {
    els.frictionPercent.value = String(d.inputs.frictionPercent ?? DEFAULTS_LOCKED.frictionPercent);
    els.interestRateAnnual.value = String(d.inputs.interestRateAnnual ?? DEFAULTS_LOCKED.interestRateAnnual);
    els.pointsPercent.value = String(d.inputs.pointsPercent ?? DEFAULTS_LOCKED.pointsPercent);
    els.ltvPurchase.value = String(d.inputs.ltvPurchase ?? DEFAULTS_LOCKED.ltvPurchase);
    els.closingCosts.value = String(d.inputs.closingCosts ?? DEFAULTS_LOCKED.closingCosts);
    els.carryOtherMonthly.value = String(d.inputs.carryOtherMonthly ?? DEFAULTS_LOCKED.carryOtherMonthly);
    els.tableStakesFlat.value = String(d.inputs.tableStakesFlat ?? DEFAULTS_LOCKED.tableStakesFlat);
    els.baseTableStakes.value = String(d.inputs.baseTableStakes ?? DEFAULTS_LOCKED.baseTableStakes);
    els.refreshRatePerSqft.value = String(d.inputs.refreshRatePerSqft ?? DEFAULTS_LOCKED.refreshRatePerSqft);
    els.renoScopeAdditionalAdmin.value = String(d.inputs.renoScopeAdditional ?? DEFAULTS_LOCKED.renoScopeAdditional);
  }

  // Render last result
  lastRun = { inputs: d.inputs, result: d.result, finalDecisionDisplayed: d.finalDecisionDisplayed || d.finalDecision, overridden: !!d.overridden, override: d.override };
  showResults(lastRun);
}

function deleteDeal(id) {
  const deals = loadSavedDeals();
  const next = deals.filter(d => d.id !== id);
  saveDeals(next);
  renderSavedList();
}

function collectInputs() {
  const partnerMode = els.partnerModeToggle.checked;

  const purchasePrice = parseNum(els.purchasePrice.value);
  const arv = parseNum(els.arv.value);
  const holdingMonths = parseNum(els.holdingMonths.value);
  const sqft = parseNum(els.sqft.value);

  const arvConfidence = els.arvConfidence.value;
  const refreshRatePerSqft = getRefreshRateFromLevel(els.refreshLevel.value);

  const renoScopeAdditional = partnerMode
    ? parseNum(els.renoScopeAdditional.value)
    : parseNum(els.renoScopeAdditionalAdmin.value || els.renoScopeAdditional.value);

  const notes = (els.notes.value || '').trim();

  const { riskClasses, levers, regulatory, complexity, capital } = readGateInputs();

  // Admin settings
  const admin = {
    frictionPercent: parseNum(els.frictionPercent.value),
    interestRateAnnual: parseNum(els.interestRateAnnual.value),
    pointsPercent: parseNum(els.pointsPercent.value),
    ltvPurchase: parseNum(els.ltvPurchase.value),
    closingCosts: parseNum(els.closingCosts.value),
    carryOtherMonthly: parseNum(els.carryOtherMonthly.value),
    tableStakesFlat: parseNum(els.tableStakesFlat.value),
    baseTableStakes: parseNum(els.baseTableStakes.value),
    refreshRatePerSqft: parseNum(els.refreshRatePerSqft.value),
  };

  return {
    purchasePrice,
    arv,
    holdingMonths,
    sqft: Number.isFinite(sqft) ? sqft : null,
    partnerMode,
    arvConfidence,
    notes,

    refreshRatePerSqft: partnerMode ? refreshRatePerSqft : (Number.isFinite(admin.refreshRatePerSqft) ? admin.refreshRatePerSqft : refreshRatePerSqft),
    baseTableStakes: Number.isFinite(admin.baseTableStakes) ? admin.baseTableStakes : DEFAULTS_LOCKED.baseTableStakes,
    tableStakesFlat: Number.isFinite(admin.tableStakesFlat) ? admin.tableStakesFlat : DEFAULTS_LOCKED.tableStakesFlat,
    renoScopeAdditional,

    ...admin,

    riskClasses,
    levers,
    regulatory,
    complexity,
    capital,
  };
}

function showResults(run) {
  els.resultsCard.hidden = false;
  renderFinalDecision(run.finalDecisionDisplayed || run.result.finalDecision, run.result.calculations);
  renderCalculations(run.result.calculations);
  renderGates(run.result.gates);
  els.saveBtn.disabled = false;
}

function runEvaluation() {
  els.formError.textContent = '';

  const inputs = collectInputs();
  const errs = validateInputs(inputs);
  if (errs.length) {
    els.formError.textContent = errs.join(' ');
    els.saveBtn.disabled = true;
    return;
  }

  const result = evaluateDeal(inputs);
  lastRun = { inputs, result, finalDecisionDisplayed: result.finalDecision, overridden: false, override: null };
  showResults(lastRun);
}

function saveLastRun() {
  if (!lastRun) return;
  const deals = loadSavedDeals();
  const item = {
    id: uid(),
    savedAt: Date.now(),
    inputs: lastRun.inputs,
    result: lastRun.result,
    finalDecision: lastRun.result.finalDecision,
    finalDecisionDisplayed: lastRun.finalDecisionDisplayed,
    overridden: !!lastRun.overridden,
    override: lastRun.override || null,
  };
  deals.push(item);
  saveDeals(deals);
  renderSavedList();
}

function applyOverride() {
  els.overrideError.textContent = '';
  if (!lastRun) return;
  if (lastRun.inputs.partnerMode) return;

  const od = els.overrideDecision.value;
  const reason = (els.overrideReason.value || '').trim();

  if (!od) {
    lastRun.finalDecisionDisplayed = lastRun.result.finalDecision;
    lastRun.overridden = false;
    lastRun.override = null;
    showResults(lastRun);
    return;
  }

  if (!reason) {
    els.overrideError.textContent = 'Override reason is required.';
    return;
  }

  lastRun.finalDecisionDisplayed = od;
  lastRun.overridden = true;
  lastRun.override = { decision: od, reason };
  showResults(lastRun);
}

async function copySummary() {
  if (!lastRun) return;
  const text = buildShareSummary({ inputs: lastRun.inputs, result: { ...lastRun.result, finalDecision: lastRun.finalDecisionDisplayed } });
  await navigator.clipboard.writeText(text);
  els.copySummaryBtn.textContent = 'Copied';
  setTimeout(() => (els.copySummaryBtn.textContent = 'Copy Summary'), 1200);
}

function init() {
  setPartnerModeUI(true);

  // Default admin values to blank; applied when switching
  els.partnerModeToggle.addEventListener('change', () => {
    const on = els.partnerModeToggle.checked;
    setPartnerModeUI(on);
  });

  els.runBtn.addEventListener('click', runEvaluation);
  els.saveBtn.addEventListener('click', saveLastRun);
  els.copySummaryBtn.addEventListener('click', copySummary);
  els.applyOverrideBtn.addEventListener('click', applyOverride);

  els.filterDecision.addEventListener('change', renderSavedList);
  els.clearAllBtn.addEventListener('click', () => {
    localStorage.removeItem(LS_KEY);
    renderSavedList();
  });

  renderSavedList();
}

init();
