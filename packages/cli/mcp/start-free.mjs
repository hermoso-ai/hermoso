
export const freeCreditsFloor = (total) => `${Math.floor(Math.max(0, Number(total) || 0) / 10) * 10}+`;

export function startCreditsPhrase(facts, earned = 'then earned as the account sets up and creates') {
  const total = Math.max(0, Number(facts && facts.freeTotal) || 0), signup = Math.max(0, Number(facts && facts.freeSignup) || 0);
  if (!total) return `free credits to start (${signup ? `${signup.toLocaleString('en-US')} at signup, ` : ''}${earned})`;
  return `${freeCreditsFloor(total)} credits to start (${signup ? `${signup.toLocaleString('en-US')} at signup, ` : ''}${earned})`;
}

export function noMarkupPlanNames(billing = {}) {
  const plans = Array.isArray(billing.plans) ? billing.plans : [];
  return plans
    .filter((p) => p && p.noMarkup === true && !p.legacy && !p.legacyPrice && !p.cohort && Number(p.priceUsd) > 0)
    .sort((a, b) => Number(a.priceUsd) - Number(b.priceUsd))
    .map((p) => p.name);
}

export function freeCreditFigures(billing = {}, rewards = {}) {
  const plans = Array.isArray(billing.plans) ? billing.plans : [];
  const free = plans.find((p) => p && (p.id === 'free' || Number(p.priceUsd) === 0));
  const atSignup = Math.max(0, Number(free?.credits || 0));
  const total = atSignup + Object.values(rewards || {}).reduce((a, v) => a + (Number(v) || 0), 0);
  return { atSignup, total };
}

export function startFreeLine(billing = {}, rewards = {}) {
  const { atSignup, total } = freeCreditFigures(billing, rewards);
  const fmt = (v) => Number(v).toLocaleString('en-US');
  return `Start free, no card: ${fmt(atSignup)} credits at signup, up to ${fmt(total)} as you set up.${noMarkupPlanNames(billing).length ? ' No markup on models.' : ''}`;
}

export const START_FREE_LINE = 'Start free, no card: 30 credits at signup, up to 165 as you set up. No markup on models.';
