import { executeValidatedAction } from '../services/actions.js';
import {
  getOrCreatePreferences,
  getVehicleByIdentifier,
  listVehicles,
  scoreVehicles,
  updatePreferences,
} from '../services/vehicleService.js';

function findVehiclesInText(db, text) {
  const lower = text.toLowerCase();
  const all = listVehicles(db);
  const found = [];
  for (const v of all) {
    const modelToken = v.model.toLowerCase().replace('.ev', '');
    const fullToken = v.name.toLowerCase();
    if (lower.includes(fullToken) || lower.includes(modelToken)) {
      found.push(v);
    }
  }
  return found;
}

function resolveContextVehicle(db, text, pageContext = {}, history = []) {
  const mentioned = findVehiclesInText(db, text);
  if (mentioned.length) return mentioned[0];

  if (pageContext?.currentVehicle) {
    const v = getVehicleByIdentifier(db, pageContext.currentVehicle);
    if (v) return v;
  }

  for (let i = history.length - 1; i >= 0; i--) {
    const msg = history[i];
    const fromHistory = findVehiclesInText(db, msg.content || '');
    if (fromHistory.length) return fromHistory[0];
  }
  return null;
}

function extractBudgetLakh(text) {
  const underMatch = text.match(/(?:under|below|within|max|upto|up to|<)\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(?:lakh|lakhs|lac|lacs|l)\b/i);
  if (underMatch) return Number(underMatch[1]);
  const plainMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:lakh|lakhs|lac|lacs)\b/i);
  if (plainMatch) return Number(plainMatch[1]);
  return null;
}

function extractBodyType(text) {
  const s = text.toLowerCase();
  if (/\bcompact\s*suv\b/.test(s)) return 'Compact SUV';
  if (/\bsuvs?\b/.test(s)) return 'SUV';
  if (/\bsedans?\b/.test(s)) return 'Sedan';
  if (/\bhatchbacks?\b|\bhatch\b/.test(s)) return 'Hatchback';
  if (/\bmuvs?\b|\bmpvs?\b|\b7[\s-]*seater\b/.test(s)) return 'MUV';
  return null;
}

function extractFuelType(text) {
  const s = text.toLowerCase();
  if (/\b(?:open to all|any fuel|all fuel|no preference|anything)\b/.test(s)) return 'Any';
  if (/\belectric\b|\bevs?\b/.test(s)) return 'Electric';
  if (/\bdiesel\b/.test(s)) return 'Diesel';
  if (/\bpetrol\b/.test(s)) return 'Petrol';
  if (/\bcng\b/.test(s)) return 'CNG';
  return null;
}

function extractUsageType(text) {
  const s = text.toLowerCase();
  const hasCity = /\b(city|traffic|bangalore|bengaluru|mumbai|delhi|commute|urban)\b/.test(s);
  const hasHighway = /\b(highway|tour|long\s*trip|trips|expressway|outstation)\b/.test(s);
  const hasFamily = /\b(family|kids|parents)\b/.test(s);
  if (hasCity && hasHighway) return 'mixed';
  if (/\bboth\b/.test(s)) return 'mixed';
  if (hasFamily) return 'family';
  if (hasHighway) return 'highway';
  if (hasCity) return 'city';
  return null;
}

export function runLocalGroundedConsultant({ db, sessionId, message, pageContext = {}, history = [] }) {
  const text = String(message || '').trim();
  const lower = text.toLowerCase();
  const prefs = getOrCreatePreferences(db, sessionId);
  const actions = [];
  const uiDirectives = [];

  const mentioned = findVehiclesInText(db, text);
  const budgetCap = extractBudgetLakh(text);
  const bodyType = extractBodyType(text);
  const fuelType = extractFuelType(text);
  const usageType = extractUsageType(text);
  const lastAssistantMsg = [...history].reverse().find((m) => m.role === 'assistant')?.content?.toLowerCase() || '';

  // 1. Compare intent
  if (/\b(compare|vs|versus|difference between)\b/.test(lower) || mentioned.length >= 2) {
    let targets = mentioned.map((v) => v.name);
    if (targets.length < 2 && Array.isArray(pageContext.compareList) && pageContext.compareList.length >= 2) {
      targets = pageContext.compareList.slice(0, 4);
    }
    if (targets.length >= 2) {
      const res = executeValidatedAction(db, sessionId, 'compare_vehicles', {
        vehicle_names: targets.slice(0, 4),
      });
      actions.push(res);
      if (res.ok) {
        uiDirectives.push(res.uiDirective);
        const [a, b] = res.data.vehicles;
        const s = res.data.summary;
        const reply = [
          `I've opened the side-by-side comparison for ${res.data.vehicles.map((v) => v.name).join(' vs ')} (illustrative sample figures).`,
          `${a.name} is priced at ₹${a.price_lakh} lakh (${a.fuel_type}, ${a.mileage_value} ${a.mileage_unit}, ~₹${a.estimated_cost_per_km}/km est.) versus ${b.name} at ₹${b.price_lakh} lakh (${b.fuel_type}, ${b.mileage_value} ${b.mileage_unit}, ~₹${b.estimated_cost_per_km}/km est.).`,
          `Upfront value leader: ${s.best_value.join(', ')} (₹${s.min_price_lakh} lakh). Lowest estimated running cost: ${s.best_running_cost.join(', ')} (~₹${s.min_running_cost_per_km}/km).`,
        ].join(' ');
        return { reply, actions, uiDirectives, provider: 'local-grounded' };
      }
    }
    return {
      reply: 'Tell me which two cars you want to compare — for example, "Compare Hyundai Creta and Kia Seltos" or "Compare Tata Nexon EV and Tata Punch EV".',
      actions,
      uiDirectives,
      provider: 'local-grounded',
    };
  }

  // 2. Gallery / Interior / Exterior photo intent
  if (/\b(interior|dashboard|exterior|rear|side|gallery|photo|photos|pictures|images|show me its)\b/.test(lower)) {
    const target = resolveContextVehicle(db, text, pageContext, history);
    if (target) {
      let angle = 'all';
      if (/interior|cabin/.test(lower)) angle = 'interior';
      else if (/dashboard|cockpit/.test(lower)) angle = 'dashboard';
      else if (/rear|back/.test(lower)) angle = 'rear';
      else if (/side/.test(lower)) angle = 'side';
      else if (/front/.test(lower)) angle = 'front';
      else if (/boot|trunk|luggage/.test(lower)) angle = 'boot';
      else if (/seat/.test(lower)) angle = 'seating';

      const res = executeValidatedAction(db, sessionId, 'show_vehicle_gallery', {
        vehicle_name: target.name,
        angle,
      });
      actions.push(res);
      if (res.ok) {
        uiDirectives.push(res.uiDirective);
        const verifiedCount = res.data.verified_count;
        const reply =
          verifiedCount > 0
            ? `Opening the ${target.name} gallery focused on ${angle === 'all' ? 'all views' : angle}. I found ${verifiedCount} verified photograph${verifiedCount > 1 ? 's' : ''} with source attribution.`
            : `Opening the ${target.name} gallery. A verified ${angle} photograph is not available in our database for this model yet, so I've shown a clear unavailable notice rather than displaying the wrong car — you can still inspect the verified exterior angles available.`;
        return { reply, actions, uiDirectives, provider: 'local-grounded' };
      }
    }
    return {
      reply: 'Which vehicle gallery would you like to view? For example, say "Show me the Hyundai Creta interior" or open a car first.',
      actions,
      uiDirectives,
      provider: 'local-grounded',
    };
  }

  // 3. EMI / ownership cost intent
  if (/\b(emi|loan|installment|monthly cost|down payment|ownership cost|afford)\b/.test(lower)) {
    const target = resolveContextVehicle(db, text, pageContext, history);
    const res = executeValidatedAction(db, sessionId, 'calculate_emi', {
      vehicle_name: target ? target.name : undefined,
      price_lakh: target ? target.price_lakh : budgetCap || undefined,
    });
    actions.push(res);
    if (res.ok) {
      uiDirectives.push(res.uiDirective);
      const d = res.data;
      const label = target ? `the ${target.name} (₹${target.price_lakh} lakh sample price)` : `₹${(d.price_inr / 100000).toFixed(1)} lakh`;
      const reply = `For ${label} with a ₹${d.down_payment_inr.toLocaleString('en-IN')} down payment over ${d.years} years at ${d.interest_rate}% interest, the estimated monthly EMI is ₹${d.monthly_emi_inr.toLocaleString('en-IN')}. Including estimated fuel (~₹${d.monthly_fuel_inr.toLocaleString('en-IN')}/mo) and maintenance (₹${d.maintenance_yearly_inr.toLocaleString('en-IN')}/yr), total monthly ownership cost is around ₹${d.monthly_ownership_cost_inr.toLocaleString('en-IN')} (${d.affordability} at ${d.income_share_pct}% of ₹80,000/mo sample income). These are estimates only — you can fine-tune every slider in the EMI calculator I just opened.`;
      return { reply, actions, uiDirectives, provider: 'local-grounded' };
    }
  }

  // 4. Save vehicle intent
  if (/\b(save|bookmark|shortlist|favorite)\b/.test(lower)) {
    const target = resolveContextVehicle(db, text, pageContext, history);
    if (target) {
      const res = executeValidatedAction(db, sessionId, 'save_vehicle', {
        vehicle_name: target.name,
        saved: true,
      });
      actions.push(res);
      if (res.ok) {
        uiDirectives.push(res.uiDirective);
        return {
          reply: `Saved ${target.name} to your dashboard. You now have ${res.data.saved_count} saved vehicle${res.data.saved_count === 1 ? '' : 's'}.`,
          actions,
          uiDirectives,
          provider: 'local-grounded',
        };
      }
    }
  }

  // 5. Explain safety features / why recommending / vehicle details
  if (/\b(safety|airbag|ncap|crash|why are you recommending|why this|explain|details|specs|tell me about)\b/.test(lower)) {
    const target = resolveContextVehicle(db, text, pageContext, history);
    if (/why are you recommending|why this/.test(lower) && !target) {
      const rec = executeValidatedAction(db, sessionId, 'recommend_vehicles', { limit: 3 });
      actions.push(rec);
      uiDirectives.push(rec.uiDirective);
      const top = rec.data.recommendations[0];
      return {
        reply: `My top match is ${top.vehicle.name} (${top.score}% score) based on your current preferences (₹${prefs.budget_min}–${prefs.budget_max} lakh, ${prefs.usage_type} driving, ${prefs.passengers} seats): ${top.reason} Keep in mind these figures are illustrative sample data.`,
        actions,
        uiDirectives,
        provider: 'local-grounded',
      };
    }

    if (target) {
      const res = executeValidatedAction(db, sessionId, 'explain_vehicle_features', {
        vehicle_name: target.name,
      });
      actions.push(res);
      if (res.ok) {
        uiDirectives.push(res.uiDirective);
        if (/safety|ncap|airbag|crash/.test(lower)) {
          return {
            reply: `Regarding safety for the ${target.name}: ${target.safety_notes} In our sample prototype database, safety is held at a neutral 50% weight rather than inventing NCAP stars. Always verify the exact variant's airbag, ESC, and official Bharat NCAP / Global NCAP rating before buying.`,
            actions,
            uiDirectives,
            provider: 'local-grounded',
          };
        }
        return {
          reply: `${target.name} (${target.generation}) is a ${target.body_type} in ${target.fuel_type} (${target.transmission}) listed at ₹${target.price_lakh} lakh (sample data), rated at ${target.mileage_value} ${target.mileage_unit} (~₹${target.estimated_cost_per_km}/km est.) with ${target.seats} seats. Key highlights: ${target.highlights.join('; ')}. Match reason for your profile (${res.data.match_score}%): ${res.data.match_reason}`,
          actions,
          uiDirectives,
          provider: 'local-grounded',
        };
      }
    }
  }

  // 6. Mileage / running cost comparison question
  if (/\b(better mileage|best mileage|fuel efficient|cheapest to run|mileage)\b/.test(lower)) {
    const pool = mentioned.length >= 2 ? mentioned : listVehicles(db, { max_price: prefs.budget_max });
    const sorted = [...pool].sort((a, b) => a.estimated_cost_per_km - b.estimated_cost_per_km);
    if (sorted.length) {
      const best = sorted[0];
      const runnerUp = sorted[1];
      const res = executeValidatedAction(db, sessionId, 'search_vehicles', {
        max_price_lakh: prefs.budget_max,
      });
      actions.push(res);
      return {
        reply: `Based on our sample dataset, ${best.name} (${best.fuel_type}, ${best.mileage_value} ${best.mileage_unit}) has the lowest estimated running cost at ~₹${best.estimated_cost_per_km}/km${runnerUp ? `, followed by ${runnerUp.name} (~₹${runnerUp.estimated_cost_per_km}/km)` : ''}. Note that real-world mileage varies with traffic and driving style.`,
        actions,
        uiDirectives,
        provider: 'local-grounded',
      };
    }
  }

  // 7. Conversational follow-up: answering usage question ("Mostly Bangalore traffic, sometimes highway")
  if (usageType && !budgetCap && !bodyType && !fuelType) {
    const updated = updatePreferences(db, sessionId, {
      usage_type: usageType,
      priorities:
        usageType === 'mixed'
          ? ['comfort', 'mileage', 'comfort']
          : usageType === 'city'
          ? ['mileage', 'clearance']
          : ['comfort', 'reliability'],
    });
    const res = executeValidatedAction(db, sessionId, 'recommend_vehicles', {
      usage_type: usageType,
      limit: 3,
    });
    actions.push(res);
    uiDirectives.push(res.uiDirective);

    const tone =
      usageType === 'mixed'
        ? "Understood. I'll prioritize city comfort, manageable running costs, safety, and highway stability."
        : usageType === 'city'
        ? "Got it — I'll focus on easy city manoeuvrability, smooth automatic or light clutch options, and low urban running costs."
        : "Got it — I'll prioritize highway stability, cabin comfort, and long-distance efficiency.";

    if (lastAssistantMsg.includes('city driving') || lastAssistantMsg.includes('highway')) {
      return {
        reply: `${tone} Do you prefer petrol, diesel, EV, CNG, or are you open to all fuel types?`,
        actions,
        uiDirectives,
        provider: 'local-grounded',
      };
    }

    const topNames = res.data.recommendations.slice(0, 3).map((r) => `${r.vehicle.name} (₹${r.vehicle.price_lakh}L)`).join(', ');
    return {
      reply: `${tone} Within your ₹${updated.budget_min}–${updated.budget_max} lakh range, top matches include ${topNames}. Would you like to narrow by fuel type or compare two of them?`,
      actions,
      uiDirectives,
      provider: 'local-grounded',
    };
  }

  // 8. Conversational follow-up: answering fuel preference question
  if (fuelType && !budgetCap && !bodyType) {
    const res = executeValidatedAction(db, sessionId, 'recommend_vehicles', {
      fuel_type: fuelType,
      limit: 4,
    });
    actions.push(res);
    uiDirectives.push(res.uiDirective);
    const matches = res.data.recommendations.slice(0, 3);
    const summary = matches
      .map((r) => `${r.vehicle.name} (${r.score}% match, ₹${r.vehicle.price_lakh}L, ~₹${r.vehicle.estimated_cost_per_km}/km est.)`)
      .join('; ');
    return {
      reply: `Great — filtering with ${fuelType === 'Any' ? 'all fuel types' : fuelType} in mind. Based on your preferences (₹${res.data.preferences.budget_min}–${res.data.preferences.budget_max} lakh, ${res.data.preferences.usage_type} use), your strongest matches are: ${summary}. Ask me to explain why any of these fits, open its gallery, or compare two side-by-side.`,
      actions,
      uiDirectives,
      provider: 'local-grounded',
    };
  }

  // 9. Budget / Body / Family / Fuel search or natural consultant discovery
  if (budgetCap || bodyType || fuelType || /\bfamily\b|\bbest\b|\bfind\b|\bshow\b|\bsuggest\b|\brecommend\b/.test(lower)) {
    const patch = {};
    if (budgetCap) {
      patch.budget_min = Math.max(1, Math.round(budgetCap * 0.4));
      patch.budget_max = budgetCap;
    }
    if (bodyType) patch.body_type = bodyType;
    if (fuelType) patch.fuel_type = fuelType;
    if (/\bfamily\b/.test(lower)) {
      patch.usage_type = 'family';
      patch.passengers = Math.max(prefs.passengers, 5);
    }

    if (Object.keys(patch).length) {
      updatePreferences(db, sessionId, patch);
    }

    let actionRes;
    if (budgetCap && !bodyType && !fuelType) {
      actionRes = executeValidatedAction(db, sessionId, 'filter_by_budget', { max_price_lakh: budgetCap });
    } else if (fuelType && !budgetCap && !bodyType) {
      actionRes = executeValidatedAction(db, sessionId, 'filter_by_fuel', { fuel_type: fuelType });
    } else {
      actionRes = executeValidatedAction(db, sessionId, 'search_vehicles', {
        body_type: bodyType === 'SUV' ? 'SUV' : bodyType || 'Any',
        fuel_type: fuelType || 'Any',
        max_price_lakh: budgetCap || undefined,
        min_seats: /\b7[\s-]*seater\b/.test(lower) ? 7 : undefined,
      });
    }
    actions.push(actionRes);
    if (actionRes.uiDirective) uiDirectives.push(actionRes.uiDirective);

    let matches = actionRes.data.vehicles || [];
    if (/\bfamily\b/.test(lower) && !bodyType) {
      matches = matches.filter((v) => v.seats >= 7 || v.tags.includes('family'));
    }

    if (!matches.length) {
      return {
        reply: `I didn't find any cars in our sample database matching those exact limits. Would you like me to broaden the budget or include Compact SUVs?`,
        actions,
        uiDirectives,
        provider: 'local-grounded',
      };
    }

    const preview = matches
      .slice(0, 4)
      .map((v) => `${v.name} (₹${v.price_lakh}L, ${v.fuel_type}, ~₹${v.estimated_cost_per_km}/km)`)
      .join(', ');

    // Natural single follow-up question rather than a long questionnaire
    if (!usageType) {
      return {
        reply: `Sure — in our sample catalog, options matching that include ${preview}. Are you mainly going to use it for city driving, highway journeys, or both?`,
        actions,
        uiDirectives,
        provider: 'local-grounded',
      };
    }

    return {
      reply: `Here are the matching vehicles from our sample database: ${preview}. Would you like to compare any two of them, check EMI, or view photos?`,
      actions,
      uiDirectives,
      provider: 'local-grounded',
    };
  }

  // 10. Open a specific mentioned vehicle
  if (mentioned.length === 1) {
    const v = mentioned[0];
    const res = executeValidatedAction(db, sessionId, 'show_vehicle_details', { vehicle_name: v.name });
    actions.push(res);
    uiDirectives.push(res.uiDirective);
    return {
      reply: `Opening ${v.name}. It's a ${v.body_type} (${v.fuel_type}, ${v.transmission}) listed at ₹${v.price_lakh} lakh (sample data), ${v.mileage_value} ${v.mileage_unit}, seating ${v.seats}. You can ask me to show its interior photos, calculate EMI, or compare it with another model.`,
      actions,
      uiDirectives,
      provider: 'local-grounded',
    };
  }

  return {
    reply: `I'm your AutoGenius automotive consultant. Tell me your budget, driving mix (city vs highway), or ask me to compare models, show interior photos, or calculate EMI.`,
    actions,
    uiDirectives,
    provider: 'local-grounded',
  };
}
