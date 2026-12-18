export const FUEL_PRICES = Object.freeze({
  Petrol: 105,
  Diesel: 92,
  CNG: 80,
});

export const DEFAULT_WEIGHTS = Object.freeze({
  budget: 25,
  usage: 20,
  body: 15,
  fuel: 10,
  safety: 10,
  running: 10,
  features: 10,
});

export function estimateCostPerKm(vehicle) {
  if (vehicle.fuel_type === 'Electric') return 1.2;
  if (vehicle.fuel_type === 'CNG') return +(FUEL_PRICES.CNG / 26).toFixed(2);
  const pricePerLitre = FUEL_PRICES[vehicle.fuel_type] ?? FUEL_PRICES.Petrol;
  return +(pricePerLitre / vehicle.mileage_value).toFixed(2);
}

function hydrateVehicle(row, images = []) {
  if (!row) return null;
  const primaryImage =
    images.find((img) => img.is_primary === 1 && img.verification_status === 'verified') ||
    images.find((img) => img.verification_status === 'verified') ||
    null;

  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    manufacturer: row.manufacturer,
    model: row.model,
    generation: row.generation,
    body_type: row.body_type,
    fuel_type: row.fuel_type,
    transmission: row.transmission,
    price_lakh: row.price_lakh,
    mileage_value: row.mileage_value,
    mileage_unit: row.mileage_unit,
    seats: row.seats,
    tags: JSON.parse(row.tags_json || '[]'),
    highlights: JSON.parse(row.highlights_json || '[]'),
    safety_notes: row.safety_notes,
    is_sample_data: Boolean(row.is_sample_data),
    estimated_cost_per_km: estimateCostPerKm(row),
    primary_image: primaryImage,
    images,
  };
}

export function getImagesByVehicleIds(db, vehicleIds) {
  if (!vehicleIds.length) return new Map();
  const placeholders = vehicleIds.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT id, vehicle_id, image_url, image_type, source_name, source_url,
              license_information, is_primary, verification_status, caption
       FROM vehicle_images
       WHERE vehicle_id IN (${placeholders})
       ORDER BY is_primary DESC, id ASC`
    )
    .all(...vehicleIds);

  const grouped = new Map();
  for (const r of rows) {
    if (!grouped.has(r.vehicle_id)) grouped.set(r.vehicle_id, []);
    grouped.get(r.vehicle_id).push(r);
  }
  return grouped;
}

export function listVehicles(db, filters = {}) {
  const conditions = [];
  const params = [];

  if (filters.q) {
    const term = `%${String(filters.q).trim()}%`;
    conditions.push('(name LIKE ? OR manufacturer LIKE ? OR model LIKE ? OR body_type LIKE ?)');
    params.push(term, term, term, term);
  }
  if (filters.body_type && filters.body_type !== 'Any') {
    conditions.push('LOWER(body_type) LIKE ?');
    params.push(`%${String(filters.body_type).trim().toLowerCase()}%`);
  }
  if (filters.fuel_type && filters.fuel_type !== 'Any') {
    conditions.push('LOWER(fuel_type) = ?');
    params.push(String(filters.fuel_type).trim().toLowerCase());
  }
  if (typeof filters.min_price === 'number' && !Number.isNaN(filters.min_price)) {
    conditions.push('price_lakh >= ?');
    params.push(filters.min_price);
  }
  if (typeof filters.max_price === 'number' && !Number.isNaN(filters.max_price)) {
    conditions.push('price_lakh <= ?');
    params.push(filters.max_price);
  }
  if (typeof filters.min_seats === 'number' && !Number.isNaN(filters.min_seats)) {
    conditions.push('seats >= ?');
    params.push(filters.min_seats);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db.prepare(`SELECT * FROM vehicles ${where} ORDER BY id ASC`).all(...params);

  let hydrated = (() => {
    const imgMap = getImagesByVehicleIds(
      db,
      rows.map((r) => r.id)
    );
    return rows.map((r) => hydrateVehicle(r, imgMap.get(r.id) || []));
  })();

  if (filters.tag) {
    const wanted = String(filters.tag).trim().toLowerCase();
    hydrated = hydrated.filter((v) => v.tags.some((t) => t.toLowerCase() === wanted));
  }

  return hydrated;
}

export function getVehicleByIdentifier(db, identifier) {
  if (identifier === null || identifier === undefined) return null;
  const raw = String(identifier).trim();
  if (!raw) return null;

  let row = null;
  if (/^\d+$/.test(raw)) {
    row = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(Number(raw));
  }
  if (!row) {
    row = db
      .prepare('SELECT * FROM vehicles WHERE LOWER(slug) = ? OR LOWER(name) = ? OR LOWER(model) = ?')
      .get(raw.toLowerCase(), raw.toLowerCase(), raw.toLowerCase());
  }
  if (!row) {
    const all = db.prepare('SELECT * FROM vehicles').all();
    const norm = raw.toLowerCase();
    row =
      all.find(
        (v) =>
          v.name.toLowerCase().includes(norm) ||
          norm.includes(v.name.toLowerCase()) ||
          norm.includes(v.model.toLowerCase())
      ) || null;
  }

  if (!row) return null;
  const imgMap = getImagesByVehicleIds(db, [row.id]);
  return hydrateVehicle(row, imgMap.get(row.id) || []);
}

export function markImageStatus(db, imageId, status) {
  const allowed = ['verified', 'unavailable', 'broken'];
  if (!allowed.includes(status)) {
    throw new Error('Invalid image verification_status');
  }
  const info = db
    .prepare('UPDATE vehicle_images SET verification_status = ? WHERE id = ?')
    .run(status, Number(imageId));
  return info.changes > 0;
}

export function buildMatchReason(vehicle, prefs) {
  const parts = [];
  const min = prefs.budget_min ?? 5;
  const max = prefs.budget_max ?? 15;
  const pax = prefs.passengers ?? 4;
  const body = prefs.body_type ?? 'Any';
  const priorities = prefs.priorities || [];

  parts.push(
    vehicle.price_lakh <= max
      ? `Fits your ₹${min}–${max} lakh budget (₹${vehicle.price_lakh} lakh sample).`
      : `Above your ₹${max} lakh budget (₹${vehicle.price_lakh} lakh sample), so it ranks lower.`
  );
  parts.push(
    vehicle.seats >= pax
      ? `Seats ${vehicle.seats}, enough for ${pax} passengers.`
      : `Seats only ${vehicle.seats}, below ${pax} passengers.`
  );
  if (body !== 'Any') {
    parts.push(
      vehicle.body_type.toLowerCase().includes(body.toLowerCase())
        ? `Matches your ${body} body choice.`
        : `Body type is ${vehicle.body_type}, not ${body}.`
    );
  }
  const matchedPriorities = priorities.filter((p) => vehicle.tags.includes(p));
  if (matchedPriorities.length) {
    parts.push(`Strong on ${matchedPriorities.join(', ')}.`);
  }
  return parts.join(' ');
}

export function scoreVehicles(vehicles, prefs = {}, weights = DEFAULT_WEIGHTS) {
  const min = Number(prefs.budget_min ?? 5);
  const max = Number(prefs.budget_max ?? 15);
  const use = prefs.usage_type || 'mixed';
  const pax = Number(prefs.passengers ?? 4);
  const body = prefs.body_type || 'Any';
  const fuel = prefs.fuel_type || 'Any';
  const priorities = Array.isArray(prefs.priorities) ? prefs.priorities : [];

  const W = { ...DEFAULT_WEIGHTS, ...(weights || {}) };

  return vehicles
    .map((v) => {
      const bodyMatch = body === 'Any' || v.body_type.toLowerCase().includes(body.toLowerCase());
      const fuelMatch = fuel === 'Any' || v.fuel_type.toLowerCase() === fuel.toLowerCase();

      const budgetScore =
        v.price_lakh >= min * 0.8 && v.price_lakh <= max
          ? 1
          : v.price_lakh > max
          ? Math.max(0, 1 - ((v.price_lakh - max) / Math.max(1, max)) * 2)
          : 0.6;

      let usageScore = v.seats >= pax ? 0.6 : 0;
      if (v.tags.includes(use)) usageScore += 0.4;

      const runningScore = Math.max(0, Math.min(1, 1 - v.estimated_cost_per_km / 7));
      const featureScore = priorities.length
        ? priorities.filter((p) => v.tags.includes(p)).length / priorities.length
        : 0.5;

      const breakdown = {
        budget: budgetScore,
        usage: usageScore,
        body: bodyMatch ? 1 : 0.2,
        fuel: fuelMatch ? 1 : 0.2,
        safety: 0.5, // Held neutral because official NCAP ratings are not loaded in sample dataset
        running: runningScore,
        features: featureScore,
      };

      let total = 0;
      let weightSum = 0;
      for (const k of Object.keys(W)) {
        total += (breakdown[k] ?? 0.5) * Number(W[k]);
        weightSum += Number(W[k]);
      }

      const score = weightSum > 0 ? Math.round((total / weightSum) * 100) : 0;
      return {
        vehicle: v,
        score,
        breakdown,
        reason: buildMatchReason(v, {
          budget_min: min,
          budget_max: max,
          passengers: pax,
          body_type: body,
          priorities,
        }),
      };
    })
    .sort((a, b) => b.score - a.score);
}

export function compareVehicles(db, identifiers = []) {
  const unique = [];
  const seenIds = new Set();

  for (const id of identifiers.slice(0, 4)) {
    const v = getVehicleByIdentifier(db, id);
    if (v && !seenIds.has(v.id)) {
      seenIds.add(v.id);
      unique.push(v);
    }
  }

  if (unique.length === 0) {
    return { vehicles: [], summary: null };
  }

  const minPrice = Math.min(...unique.map((v) => v.price_lakh));
  const minRunning = Math.min(...unique.map((v) => v.estimated_cost_per_km));
  const maxSeats = Math.max(...unique.map((v) => v.seats));

  const bestPriceVehicles = unique.filter((v) => v.price_lakh === minPrice).map((v) => v.name);
  const bestRunningVehicles = unique
    .filter((v) => v.estimated_cost_per_km === minRunning)
    .map((v) => v.name);
  const mostSeatsVehicles = unique.filter((v) => v.seats === maxSeats).map((v) => v.name);

  return {
    vehicles: unique,
    summary: {
      best_value: bestPriceVehicles,
      best_running_cost: bestRunningVehicles,
      most_seats: mostSeatsVehicles,
      min_price_lakh: minPrice,
      min_running_cost_per_km: minRunning,
      max_seats: maxSeats,
    },
  };
}

export function calculateEmi({
  price_lakh,
  price_inr,
  down_payment_inr = 200000,
  years = 5,
  interest_rate = 9.5,
  monthly_income = 80000,
  monthly_km = 1000,
  fuel_cost_per_km = 6,
  maintenance_yearly = 15000,
}) {
  const resolvedPrice =
    typeof price_inr === 'number' && !Number.isNaN(price_inr)
      ? price_inr
      : typeof price_lakh === 'number' && !Number.isNaN(price_lakh)
      ? Math.round(price_lakh * 100000)
      : 1000000;

  const down = Number(down_payment_inr ?? Math.round(resolvedPrice * 0.2));
  const tenureYears = Number(years);
  const annualRate = Number(interest_rate);
  const income = Number(monthly_income);
  const km = Number(monthly_km);
  const fuelPerKm = Number(fuel_cost_per_km);
  const maintYear = Number(maintenance_yearly);

  const principal = resolvedPrice - down;
  const months = tenureYears * 12;
  const r = annualRate / 1200;

  if (principal < 0 || months <= 0 || annualRate < 0 || income <= 0) {
    return {
      error: 'Down payment cannot exceed price, years and income must be positive, and interest cannot be negative.',
    };
  }

  const emi = r ? (principal * r * Math.pow(1 + r, months)) / (Math.pow(1 + r, months) - 1) : principal / months;
  const totalRepayment = emi * months;
  const totalInterest = totalRepayment - principal;
  const monthlyFuel = km * fuelPerKm;
  const monthlyOwnershipCost = emi + monthlyFuel + maintYear / 12;
  const incomeSharePct = (monthlyOwnershipCost / income) * 100;

  const affordability =
    incomeSharePct <= 20 ? 'Comfortable' : incomeSharePct <= 35 ? 'Stretch' : 'High risk';

  return {
    price_inr: Math.round(resolvedPrice),
    down_payment_inr: Math.round(down),
    loan_principal_inr: Math.round(principal),
    years: tenureYears,
    interest_rate: annualRate,
    monthly_emi_inr: Math.round(emi),
    total_interest_inr: Math.round(totalInterest),
    total_repayment_inr: Math.round(totalRepayment),
    monthly_fuel_inr: Math.round(monthlyFuel),
    maintenance_yearly_inr: Math.round(maintYear),
    monthly_ownership_cost_inr: Math.round(monthlyOwnershipCost),
    income_share_pct: Number(incomeSharePct.toFixed(1)),
    affordability,
  };
}

export function getOrCreatePreferences(db, sessionId) {
  const row = db.prepare('SELECT * FROM user_preferences WHERE session_id = ?').get(sessionId);
  if (row) {
    return {
      session_id: row.session_id,
      budget_min: row.budget_min,
      budget_max: row.budget_max,
      usage_type: row.usage_type,
      passengers: row.passengers,
      body_type: row.body_type,
      fuel_type: row.fuel_type,
      priorities: JSON.parse(row.priorities_json || '[]'),
      weights: JSON.parse(row.weights_json || JSON.stringify(DEFAULT_WEIGHTS)),
      preferred_voice: row.preferred_voice || '',
      speech_rate: row.speech_rate ?? 1.0,
      language: row.language || 'en-IN',
      voice_mode: row.voice_mode || 'push-to-talk',
    };
  }
  db.prepare('INSERT INTO user_preferences (session_id) VALUES (?)').run(sessionId);
  return getOrCreatePreferences(db, sessionId);
}

export function updatePreferences(db, sessionId, patch = {}) {
  const current = getOrCreatePreferences(db, sessionId);
  const next = {
    budget_min: typeof patch.budget_min === 'number' ? patch.budget_min : current.budget_min,
    budget_max: typeof patch.budget_max === 'number' ? patch.budget_max : current.budget_max,
    usage_type: patch.usage_type || current.usage_type,
    passengers: typeof patch.passengers === 'number' ? patch.passengers : current.passengers,
    body_type: patch.body_type || current.body_type,
    fuel_type: patch.fuel_type || current.fuel_type,
    priorities: Array.isArray(patch.priorities) ? patch.priorities.slice(0, 3) : current.priorities,
    weights: patch.weights ? { ...current.weights, ...patch.weights } : current.weights,
    preferred_voice:
      typeof patch.preferred_voice === 'string' ? patch.preferred_voice : current.preferred_voice,
    speech_rate:
      typeof patch.speech_rate === 'number'
        ? Math.max(0.6, Math.min(1.8, patch.speech_rate))
        : current.speech_rate,
    language: typeof patch.language === 'string' ? patch.language : current.language,
    voice_mode:
      patch.voice_mode === 'hands-free' || patch.voice_mode === 'push-to-talk'
        ? patch.voice_mode
        : current.voice_mode,
  };

  db.prepare(`
    UPDATE user_preferences
    SET budget_min = ?, budget_max = ?, usage_type = ?, passengers = ?,
        body_type = ?, fuel_type = ?, priorities_json = ?, weights_json = ?,
        preferred_voice = ?, speech_rate = ?, language = ?, voice_mode = ?,
        updated_at = datetime('now')
    WHERE session_id = ?
  `).run(
    next.budget_min,
    next.budget_max,
    next.usage_type,
    next.passengers,
    next.body_type,
    next.fuel_type,
    JSON.stringify(next.priorities),
    JSON.stringify(next.weights),
    next.preferred_voice,
    next.speech_rate,
    next.language,
    next.voice_mode,
    sessionId
  );

  return { session_id: sessionId, ...next };
}

export function getSavedVehicles(db, sessionId) {
  const rows = db
    .prepare(
      `SELECT v.* FROM saved_vehicles sv
       JOIN vehicles v ON v.id = sv.vehicle_id
       WHERE sv.session_id = ?
       ORDER BY sv.created_at DESC`
    )
    .all(sessionId);
  const imgMap = getImagesByVehicleIds(
    db,
    rows.map((r) => r.id)
  );
  return rows.map((r) => hydrateVehicle(r, imgMap.get(r.id) || []));
}

export function toggleSavedVehicle(db, sessionId, identifier, forceSave = null) {
  const vehicle = getVehicleByIdentifier(db, identifier);
  if (!vehicle) return { error: `Vehicle "${identifier}" not found in database.` };

  const existing = db
    .prepare('SELECT id FROM saved_vehicles WHERE session_id = ? AND vehicle_id = ?')
    .get(sessionId, vehicle.id);

  let saved;
  if (forceSave === true) {
    if (!existing) {
      db.prepare('INSERT INTO saved_vehicles (session_id, vehicle_id) VALUES (?, ?)').run(
        sessionId,
        vehicle.id
      );
    }
    saved = true;
  } else if (forceSave === false) {
    if (existing) {
      db.prepare('DELETE FROM saved_vehicles WHERE id = ?').run(existing.id);
    }
    saved = false;
  } else if (existing) {
    db.prepare('DELETE FROM saved_vehicles WHERE id = ?').run(existing.id);
    saved = false;
  } else {
    db.prepare('INSERT INTO saved_vehicles (session_id, vehicle_id) VALUES (?, ?)').run(
      sessionId,
      vehicle.id
    );
    saved = true;
  }

  return { vehicle, saved, saved_list: getSavedVehicles(db, sessionId) };
}
