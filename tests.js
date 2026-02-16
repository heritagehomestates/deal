import assert from 'node:assert/strict';
import { evaluateDeal } from './engine.js';

function baseInputs() {
  return {
    purchasePrice: 1000000,
    arv: 1500000,
    holdingMonths: 7,
    partnerMode: true,
    arvConfidence: 'high',
    sqft: 2000,
    refreshRatePerSqft: 35,
    renoScopeAdditional: 200000,
    riskClasses: {
      foundation: 'A', waterDrainage: 'A', roof: 'A', electrical: 'A', hvac: 'A', sewerPlumbing: 'A', unpermittedStructural: 'A'
    },
    levers: {
      bedBathChange: true, layoutNormalization: false, addLegalSqft: false, unitReconfiguration: false, aduJadu: false, lotOptionality: false
    },
    regulatory: { zoningUse: 'Clean', permits: 'Clean', disclosures: 'Clean', reports: 'Clean', floodFireHoa: 'Clean' },
    complexity: { tradeCount: 'Low', sequencing: 'Low', cityInteraction: 'Low', timelineSensitivity: 'Low' },
    capital: { vsOtherDeals: 'Unknown', vsSmallerFaster: 'Unknown', vsWaiting: 'Unknown' },
  };
}

// Gate 2 thresholds
{
  const i = baseInputs();
  const r = evaluateDeal(i);
  const g2 = r.gates.find(g => g.id === 'G2');
  assert.ok(g2);
}

// Any C triggers Gate 3 FAIL
{
  const i = baseInputs();
  i.riskClasses.roof = 'C';
  const r = evaluateDeal(i);
  const g3 = r.gates.find(g => g.id === 'G3');
  assert.equal(g3.status, 'FAIL');
  assert.equal(r.finalDecision, 'KILL');
}

// Any Toxic triggers Gate 5 FAIL
{
  const i = baseInputs();
  i.regulatory.permits = 'Toxic';
  const r = evaluateDeal(i);
  const g5 = r.gates.find(g => g.id === 'G5');
  assert.equal(g5.status, 'FAIL');
  assert.equal(r.finalDecision, 'KILL');
}

// No levers + low decision space => Gate 4 FAIL
{
  const i = baseInputs();
  i.levers = { bedBathChange: false, layoutNormalization: false, addLegalSqft: false, unitReconfiguration: false, aduJadu: false, lotOptionality: false };
  // Make decision space thin by pushing purchase up
  i.purchasePrice = 1350000;
  const r = evaluateDeal(i);
  const g4 = r.gates.find(g => g.id === 'G4');
  assert.equal(g4.status, 'FAIL');
}

console.log('All tests passed');
