// Decision engine (pure functions)

export const DEFAULTS_LOCKED = Object.freeze({
  frictionPercent: 0.10,
  interestRateAnnual: 0.11,
  pointsPercent: 0.02,
  ltvPurchase: 0.80,
  closingCosts: 25000,
  carryOtherMonthly: 5000,
  tableStakesFlat: 100000,
  baseTableStakes: 50000,
  refreshRatePerSqft: 35,
  renoScopeAdditional: 200000,
});

export function formatMoney(n) {
  if (!isFinite(n)) return '—';
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  return sign + '$' + abs.toLocaleString(undefined, { maximumFractionDigits: 0 });
}

export function clamp(n, min, max) {
  if (!isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function arvTierMultiplier(arv) {
  if (arv < 900000) return 1.0;
  if (arv < 1500000) return 1.1;
  if (arv <= 2500000) return 1.25;
  return 1.4;
}

export function computeTableStakes({ sqft, baseTableStakes, refreshRatePerSqft, arv }) {
  if (!sqft || !isFinite(sqft) || sqft <= 0) return null;
  const mult = arvTierMultiplier(arv);
  return (baseTableStakes + (sqft * refreshRatePerSqft)) * mult;
}

export function evaluateDeal(inputs) {
  const {
    purchasePrice,
    arv,
    holdingMonths,
    partnerMode,
    arvConfidence,

    // Admin/optional overrides
    frictionPercent,
    interestRateAnnual,
    pointsPercent,
    ltvPurchase,
    closingCosts,
    carryOtherMonthly,

    // Renovation model
    sqft,
    baseTableStakes,
    refreshRatePerSqft,
    tableStakesFlat,
    renoScopeAdditional,

    // Gate inputs
    riskClasses,
    levers,
    regulatory,
    complexity,
    capital,
  } = inputs;

  // Apply locked defaults in Partner Mode
  const d = DEFAULTS_LOCKED;
  const fp = partnerMode ? d.frictionPercent : (isFinite(frictionPercent) ? frictionPercent : d.frictionPercent);
  const ira = partnerMode ? d.interestRateAnnual : (isFinite(interestRateAnnual) ? interestRateAnnual : d.interestRateAnnual);
  const ppct = partnerMode ? d.pointsPercent : (isFinite(pointsPercent) ? pointsPercent : d.pointsPercent);
  const ltv = partnerMode ? d.ltvPurchase : (isFinite(ltvPurchase) ? ltvPurchase : d.ltvPurchase);
  const ccost = partnerMode ? d.closingCosts : (isFinite(closingCosts) ? closingCosts : d.closingCosts);
  const carryMo = partnerMode ? d.carryOtherMonthly : (isFinite(carryOtherMonthly) ? carryOtherMonthly : d.carryOtherMonthly);

  const hm = isFinite(holdingMonths) ? holdingMonths : 7;

  // Table stakes selection
  const baseTS = partnerMode ? d.baseTableStakes : (isFinite(baseTableStakes) ? baseTableStakes : d.baseTableStakes);
  const rr = partnerMode ? d.refreshRatePerSqft : (isFinite(refreshRatePerSqft) ? refreshRatePerSqft : d.refreshRatePerSqft);
  const tsFlat = partnerMode ? d.tableStakesFlat : (isFinite(tableStakesFlat) ? tableStakesFlat : d.tableStakesFlat);
  const addReno = partnerMode ? (isFinite(renoScopeAdditional) ? renoScopeAdditional : d.renoScopeAdditional)
                             : (isFinite(renoScopeAdditional) ? renoScopeAdditional : d.renoScopeAdditional);

  const scaledTS = computeTableStakes({ sqft, baseTableStakes: baseTS, refreshRatePerSqft: rr, arv });
  const tableStakes = (scaledTS != null) ? scaledTS : tsFlat;
  const totalRenoCost = tableStakes + addReno;

  // Core calcs
  const frictionCost = arv * fp;
  const grossSpread = arv - frictionCost - purchasePrice;
  const decisionSpace = grossSpread - tableStakes;

  const loanAmount = purchasePrice * ltv;
  const downPayment = purchasePrice - loanAmount;
  const pointsCost = loanAmount * ppct;
  const interestCost = loanAmount * ira * (hm / 12);
  const carryOtherCost = carryMo * hm;
  const totalCarryCost = interestCost + carryOtherCost;

  const estimatedProfit = (arv - frictionCost) - loanAmount - totalRenoCost - pointsCost - ccost - totalCarryCost;

  const calculations = {
    frictionPercent: fp,
    frictionCost,
    grossSpread,
    tableStakes,
    decisionSpace,
    loanAmount,
    downPayment,
    pointsCost,
    interestCost,
    carryOtherCost,
    totalCarryCost,
    totalRenoCost,
    closingCosts: ccost,
    estimatedProfit,
    arvTierMultiplier: arvTierMultiplier(arv),
    usedScaledTableStakes: scaledTS != null,
  };

  const gates = [];

  // Gate 1
  let g1Status = 'FAIL';
  if (arvConfidence === 'high') g1Status = 'PASS';
  else if (arvConfidence === 'medium') g1Status = 'CONDITIONAL';
  else g1Status = 'FAIL';
  gates.push({
    id: 'G1',
    name: 'ARV Ceiling Exists',
    question: 'Does the micro-market support a believable ARV ceiling high enough to justify the deal?',
    status: g1Status,
    headline: `ARV confidence: ${arvConfidence || 'unknown'}`,
    bullets: [
      `You set ARV confidence to: ${arvConfidence || 'unknown'}.`,
      `ARV input: ${formatMoney(arv)} (app does not fetch comps).`,
      `If comps are weak, downstream math is meaningless.`
    ],
    nextAction: g1Status === 'FAIL'
      ? 'Pull comps and reset ARV, or kill the deal.'
      : 'Proceed to margin check (Gate 2).'
  });

  // Gate 2
  let g2Status = 'FAIL';
  if (decisionSpace >= 250000) g2Status = 'PASS';
  else if (decisionSpace >= 200000) g2Status = 'CONDITIONAL';
  else g2Status = 'FAIL';

  gates.push({
    id: 'G2',
    name: 'Margin for Error',
    question: 'After friction and table stakes, is there enough room to be wrong and still win?',
    status: g2Status,
    headline: `Decision space: ${formatMoney(decisionSpace)}`,
    bullets: [
      `Friction (${Math.round(fp*100)}%): ${formatMoney(frictionCost)}.`,
      `Gross spread: ARV - friction - purchase = ${formatMoney(grossSpread)}.`,
      `Table stakes (make-ready): ${formatMoney(tableStakes)}${scaledTS!=null ? ' (scaled)' : ' (flat)'}.`,
      `Decision space = gross spread - table stakes = ${formatMoney(decisionSpace)}.`,
      `Gate thresholds: PASS ≥ $250k, CONDITIONAL $200–$250k, FAIL < $200k.`
    ],
    nextAction: g2Status === 'FAIL'
      ? 'Reprice purchase or increase ARV (with comps) before spending more time.'
      : 'Proceed to risk classification (Gate 3).'
  });

  // Gate 3
  const rc = riskClasses || {};
  const vals = Object.values(rc);
  const anyC = vals.includes('C');
  const countB = vals.filter(v => v === 'B').length;
  let g3Status = 'PASS';
  if (anyC) g3Status = 'FAIL';
  else if (countB >= 2) g3Status = 'CONDITIONAL';

  const cItems = Object.entries(rc).filter(([,v])=>v==='C').map(([k])=>k);
  const bItems = Object.entries(rc).filter(([,v])=>v==='B').map(([k])=>k);

  gates.push({
    id: 'G3',
    name: 'Structural & Systems Risk',
    question: 'Could hidden physical issues destroy the margin?',
    status: g3Status,
    headline: anyC ? `Class C present (${cItems.length})` : (countB>=2 ? `Multiple Class B (${countB})` : 'No fatal system flags'),
    bullets: [
      `Class C items: ${cItems.length ? cItems.join(', ') : 'none'}.`,
      `Class B items: ${bItems.length ? bItems.join(', ') : 'none'}.`,
      `Rule: any C = FAIL; 2+ B = CONDITIONAL; else PASS.`
    ],
    nextAction: g3Status === 'FAIL'
      ? 'Kill or reprice dramatically. Class C risk can blow up scope and timeline.'
      : (g3Status === 'CONDITIONAL' ? 'Get contractor input and re-run Gate 2 with higher scope assumptions.' : 'Proceed to value levers (Gate 4).')
  });

  // Gate 4
  const lv = levers || {};
  const leverCount = Object.values(lv).filter(Boolean).length;
  let g4Status = 'FAIL';
  if (leverCount >= 1) g4Status = 'PASS';
  else if (decisionSpace >= 300000) g4Status = 'CONDITIONAL';
  else g4Status = 'FAIL';

  gates.push({
    id: 'G4',
    name: 'Value Creation Lever',
    question: 'Can you change how the market prices the home (not just make it nicer)?',
    status: g4Status,
    headline: leverCount ? `${leverCount} lever(s) identified` : 'No lever identified',
    bullets: [
      `Levers checked: ${leverCount}.`,
      leverCount ? `This can shift comp set / buyer pool (lever-driven upside).` : `Upside is margin-driven. Without levers, you need extra decision space.`,
      `Rule: 1+ lever = PASS; none + decision space ≥ $300k = CONDITIONAL; else FAIL.`
    ],
    nextAction: g4Status === 'FAIL'
      ? 'Unless you can reprice or find a real lever, kill the deal.'
      : 'Proceed to regulatory/report risk (Gate 5).'
  });

  // Gate 5
  const reg = regulatory || {};
  const regVals = Object.values(reg);
  const anyToxic = regVals.includes('Toxic');
  const anyManageable = regVals.includes('Manageable');
  let g5Status = 'PASS';
  if (anyToxic) g5Status = 'FAIL';
  else if (anyManageable) g5Status = 'CONDITIONAL';

  const tox = Object.entries(reg).filter(([,v])=>v==='Toxic').map(([k])=>k);
  const man = Object.entries(reg).filter(([,v])=>v==='Manageable').map(([k])=>k);

  gates.push({
    id: 'G5',
    name: 'Regulatory & Report Risk',
    question: 'Could legal/permit/disclosure/report issues delay or cap value?',
    status: g5Status,
    headline: anyToxic ? `Toxic flags (${tox.length})` : (anyManageable ? `Manageable flags (${man.length})` : 'Clean'),
    bullets: [
      `Toxic: ${tox.length ? tox.join(', ') : 'none'}.`,
      `Manageable: ${man.length ? man.join(', ') : 'none'}.`,
      `Rule: any Toxic = FAIL; any Manageable = CONDITIONAL; else PASS.`
    ],
    nextAction: g5Status === 'FAIL'
      ? 'Kill or reprice. Regulatory risk usually expands timeline and cost.'
      : 'Proceed to execution complexity (Gate 6).'
  });

  // Gate 6
  const cx = complexity || {};
  const cxVals = Object.values(cx);
  const anyHigh = cxVals.includes('High');
  const mediumCount = cxVals.filter(v=>v==='Medium').length;
  let g6Status = 'PASS';
  if (anyHigh && decisionSpace < 300000) g6Status = 'FAIL';
  else if (mediumCount >= 2 && decisionSpace < 250000) g6Status = 'CONDITIONAL';

  gates.push({
    id: 'G6',
    name: 'Execution Complexity',
    question: 'Is operational complexity justified by your margin and timeline sensitivity?',
    status: g6Status,
    headline: anyHigh ? 'High complexity present' : (mediumCount>=2 ? 'Multiple medium complexity drivers' : 'Complexity acceptable'),
    bullets: [
      `Complexity ratings: ${Object.entries(cx).map(([k,v])=>`${k}:${v}`).join(', ') || 'none selected'}.`,
      `Decision space: ${formatMoney(decisionSpace)} (used to judge absorbability).`,
      `Rule: any High + decision space < $300k => FAIL; 2+ Medium + decision space < $250k => CONDITIONAL; else PASS.`
    ],
    nextAction: g6Status === 'FAIL'
      ? 'Kill or reprice. Complexity without margin turns into delays and overruns.'
      : 'Proceed to capital efficiency (Gate 7).'
  });

  // Gate 7
  const cap = capital || {};
  const compVals = [cap.vsOtherDeals, cap.vsSmallerFaster, cap.vsWaiting].filter(Boolean);
  const worseCount = compVals.filter(v=>v==='Worse').length;
  const unknownCount = compVals.filter(v=>v==='Unknown').length;
  let g7Status = 'PASS';
  if (worseCount >= 1) g7Status = 'CONDITIONAL';
  else if (unknownCount >= 2) g7Status = 'CONDITIONAL';

  gates.push({
    id: 'G7',
    name: 'Capital Efficiency',
    question: 'Is this the best use of your cash and attention right now (opportunity cost)?',
    status: g7Status,
    headline: worseCount ? 'One or more comparisons are worse' : (unknownCount>=2 ? 'Too much unknown vs alternatives' : 'Better than alternatives'),
    bullets: [
      `Versus other deals: ${cap.vsOtherDeals || 'Unknown'}.`,
      `Versus smaller/faster deals: ${cap.vsSmallerFaster || 'Unknown'}.`,
      `Versus waiting: ${cap.vsWaiting || 'Unknown'}.`,
      `Rule: any Worse => CONDITIONAL; 2+ Unknown => CONDITIONAL; all Better => PASS.`
    ],
    nextAction: g7Status === 'PASS'
      ? 'Advance to full underwriting (bids, scope, timeline, financing, sensitivity).'
      : 'Compare against at least 1 alternative deal or waiting scenario before committing.'
  });

  // Final decision
  const anyFail = gates.some(g => g.status === 'FAIL');
  const conditionalCount = gates.filter(g => g.status === 'CONDITIONAL').length;
  let finalDecision = 'ADVANCE';
  if (anyFail) finalDecision = 'KILL';
  else if (conditionalCount >= 2) finalDecision = 'PASS';

  return {
    calculations,
    gates,
    finalDecision,
  };
}

export function buildShareSummary({ inputs, result }) {
  const { purchasePrice, arv } = inputs;
  const c = result.calculations;
  const lines = [];
  lines.push(`Deal Gates Summary`);
  lines.push(`Purchase: ${formatMoney(purchasePrice)} | ARV: ${formatMoney(arv)}`);
  lines.push(`Decision: ${result.finalDecision}`);
  lines.push(`Est. Profit (estimate): ${formatMoney(c.estimatedProfit)}`);
  lines.push(`Decision Space: ${formatMoney(c.decisionSpace)} (after friction + table stakes)`);
  lines.push(`Gates: ${result.gates.map(g => `${g.id}:${g.status}`).join('  ')}`);
  return lines.join('\n');
}
