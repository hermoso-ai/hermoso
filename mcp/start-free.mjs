
export const freeCreditsFloor = (total) => `${Math.floor(Math.max(0, Number(total) || 0) / 10) * 10}+`;

export function noMarkupPlanNames(billing = {}) {
  const plans = Array.isArray(billing.plans) ? billing.plans : [];
  return plans
    .filter((p) => p && p.noMarkup === true && !p.legacy && !p.legacyPrice && !p.cohort && Number(p.priceUsd) > 0)
    .sort((a, b) => Number(a.priceUsd) - Number(b.priceUsd))
    .map((p) => p.name);
}

export function startFreeLine(billing = {}, rewards = {}) {
  const plans = Array.isArray(billing.plans) ? billing.plans : [];
  const free = plans.find((p) => p && (p.id === 'free' || Number(p.priceUsd) === 0));
  const total = Number(free?.credits || 0) + Object.values(rewards || {}).reduce((a, v) => a + (Number(v) || 0), 0);
  return `Start free: ${freeCreditsFloor(total)} free credits, no card.${noMarkupPlanNames(billing).length ? ' No markup on models.' : ''}`;
}

export const START_FREE_LINE = 'Start free: 160+ free credits, no card. No markup on models.';
