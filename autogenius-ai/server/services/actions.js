import {
  calculateEmi,
  compareVehicles,
  getOrCreatePreferences,
  getVehicleByIdentifier,
  listVehicles,
  scoreVehicles,
  toggleSavedVehicle,
  updatePreferences,
} from './vehicleService.js';

export const ALLOWED_BODY_TYPES = ['Any', 'Hatchback', 'Sedan', 'Compact SUV', 'SUV', 'MUV'];
export const ALLOWED_FUEL_TYPES = ['Any', 'Petrol', 'Diesel', 'CNG', 'Electric'];
export const ALLOWED_USAGE_TYPES = ['city', 'highway', 'mixed', 'family'];
export const ALLOWED_GALLERY_ANGLES = [
  'all',
  'exterior',
  'front',
  'rear',
  'side',
  'interior',
  'dashboard',
  'seating',
  'boot',
  'detail',
];

export const ACTION_SCHEMAS = [
  {
    name: 'search_vehicles',
    description:
      'Search the verified AutoGenius vehicle database by keyword, body type, fuel type, max budget in lakhs, or minimum seats.',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional model or manufacturer keyword' },
        body_type: { type: 'string', enum: ALLOWED_BODY_TYPES },
        fuel_type: { type: 'string', enum: ALLOWED_FUEL_TYPES },
        max_price_lakh: { type: 'number', description: 'Maximum ex-showroom price in INR lakhs' },
        min_seats: { type: 'integer', description: 'Minimum seat capacity' },
      },
    },
  },
  {
    name: 'recommend_vehicles',
    description:
      'Rank top vehicles using user preferences (budget, usage, passengers, body type, fuel preference, priorities) and store updated preferences.',
    input_schema: {
      type: 'object',
      properties: {
        budget_min: { type: 'number' },
        budget_max: { type: 'number' },
        usage_type: { type: 'string', enum: ALLOWED_USAGE_TYPES },
        passengers: { type: 'integer' },
        body_type: { type: 'string', enum: ALLOWED_BODY_TYPES },
        fuel_type: { type: 'string', enum: ALLOWED_FUEL_TYPES },
        priorities: {
          type: 'array',
          items: { type: 'string' },
          description: 'Up to 3 priorities from mileage, comfort, tech, reliability, maintenance, resale, performance, clearance',
        },
        limit: { type: 'integer', description: 'Number of matches to return (1-5)' },
      },
    },
  },
  {
    name: 'compare_vehicles',
    description: 'Compare 2 to 4 vehicles side-by-side and open the comparison dashboard.',
    input_schema: {
      type: 'object',
      properties: {
        vehicle_names: {
          type: 'array',
          items: { type: 'string' },
          description: 'List of 2 to 4 vehicle names or slugs to compare',
        },
      },
      required: ['vehicle_names'],
    },
  },
  {
    name: 'calculate_emi',
    description:
      'Calculate monthly EMI, total interest, fuel cost, and affordability status for a vehicle or price.',
    input_schema: {
      type: 'object',
      properties: {
        vehicle_name: { type: 'string', description: 'Optional vehicle name to prefill price and fuel ₹/km' },
        price_lakh: { type: 'number' },
        down_payment_inr: { type: 'number' },
        years: { type: 'integer' },
        interest_rate: { type: 'number' },
        monthly_income: { type: 'number' },
        monthly_km: { type: 'number' },
      },
    },
  },
  {
    name: 'save_vehicle',
    description: 'Save or bookmark a vehicle into the current user session dashboard.',
    input_schema: {
      type: 'object',
      properties: {
        vehicle_name: { type: 'string' },
        saved: { type: 'boolean', description: 'Defaults to true (save vehicle)' },
      },
      required: ['vehicle_name'],
    },
  },
  {
    name: 'show_vehicle_details',
    description: 'Open the full vehicle details page for a specific vehicle.',
    input_schema: {
      type: 'object',
      properties: {
        vehicle_name: { type: 'string' },
      },
      required: ['vehicle_name'],
    },
  },
  {
    name: 'filter_by_budget',
    description: 'Filter vehicles in Discover by maximum (and optional minimum) budget in INR lakhs.',
    input_schema: {
      type: 'object',
      properties: {
        max_price_lakh: { type: 'number' },
        min_price_lakh: { type: 'number' },
      },
      required: ['max_price_lakh'],
    },
  },
  {
    name: 'filter_by_fuel',
    description: 'Filter vehicles in Discover by fuel type (Petrol, Diesel, CNG, Electric, or Any).',
    input_schema: {
      type: 'object',
      properties: {
        fuel_type: { type: 'string', enum: ALLOWED_FUEL_TYPES },
      },
      required: ['fuel_type'],
    },
  },
  {
    name: 'show_vehicle_gallery',
    description:
      'Open the verified photo gallery for a specific vehicle, optionally focused on an angle such as interior, dashboard, front, rear, or side.',
    input_schema: {
      type: 'object',
      properties: {
        vehicle_name: { type: 'string' },
        angle: { type: 'string', enum: ALLOWED_GALLERY_ANGLES },
      },
      required: ['vehicle_name'],
    },
  },
  {
    name: 'explain_vehicle_features',
    description:
      'Retrieve verified specs, highlights, running cost estimate, and safety notes for a vehicle so the consultant can explain why it fits or does not fit.',
    input_schema: {
      type: 'object',
      properties: {
        vehicle_name: { type: 'string' },
      },
      required: ['vehicle_name'],
    },
  },
];

const VALID_ACTIONS = new Set(ACTION_SCHEMAS.map((a) => a.name));

function safeNumber(val, min, max, fallback = undefined) {
  if (val === undefined || val === null || val === '') return fallback;
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  if (min !== undefined && num < min) return min;
  if (max !== undefined && num > max) return max;
  return num;
}

export function executeValidatedAction(db, sessionId, actionName, rawInput = {}) {
  if (!VALID_ACTIONS.has(actionName)) {
    throw new Error(`Unauthorized or unknown action: ${actionName}`);
  }
  if (!sessionId || typeof sessionId !== 'string' || sessionId.length > 100) {
    throw new Error('Invalid session identifier');
  }

  const input = rawInput && typeof rawInput === 'object' ? rawInput : {};

  switch (actionName) {
    case 'search_vehicles': {
      const filters = {
        q: typeof input.query === 'string' ? input.query.slice(0, 80) : undefined,
        body_type: ALLOWED_BODY_TYPES.includes(input.body_type) ? input.body_type : 'Any',
        fuel_type: ALLOWED_FUEL_TYPES.includes(input.fuel_type) ? input.fuel_type : 'Any',
        max_price: safeNumber(input.max_price_lakh, 1, 200),
        min_seats: safeNumber(input.min_seats, 1, 10),
      };
      const vehicles = listVehicles(db, filters);
      return {
        action: actionName,
        ok: true,
        data: { count: vehicles.length, filters, vehicles },
        uiDirective: {
          type: 'navigate',
          view: 'discover',
          filters: {
            q: filters.q || '',
            body_type: filters.body_type,
            fuel_type: filters.fuel_type,
            max_price: filters.max_price ?? 25,
          },
        },
      };
    }

    case 'recommend_vehicles': {
      const patch = {};
      if (input.budget_min !== undefined) patch.budget_min = safeNumber(input.budget_min, 1, 200);
      if (input.budget_max !== undefined) patch.budget_max = safeNumber(input.budget_max, 1, 200);
      if (ALLOWED_USAGE_TYPES.includes(input.usage_type)) patch.usage_type = input.usage_type;
      if (input.passengers !== undefined) patch.passengers = safeNumber(input.passengers, 1, 8);
      if (ALLOWED_BODY_TYPES.includes(input.body_type)) patch.body_type = input.body_type;
      if (ALLOWED_FUEL_TYPES.includes(input.fuel_type)) patch.fuel_type = input.fuel_type;
      if (Array.isArray(input.priorities)) {
        patch.priorities = input.priorities
          .map((p) => String(p).toLowerCase().trim())
          .filter(Boolean)
          .slice(0, 3);
      }

      const prefs = Object.keys(patch).length
        ? updatePreferences(db, sessionId, patch)
        : getOrCreatePreferences(db, sessionId);

      const limit = safeNumber(input.limit, 1, 5, 5);
      const ranked = scoreVehicles(listVehicles(db), prefs, prefs.weights).slice(0, limit);
      return {
        action: actionName,
        ok: true,
        data: { preferences: prefs, recommendations: ranked },
        uiDirective: {
          type: 'recommendations',
          view: 'finder',
          preferences: prefs,
          recommendations: ranked,
        },
      };
    }

    case 'compare_vehicles': {
      const names = Array.isArray(input.vehicle_names)
        ? input.vehicle_names.map((n) => String(n).trim()).filter(Boolean).slice(0, 4)
        : [];
      const comparison = compareVehicles(db, names);
      if (comparison.vehicles.length < 2) {
        return {
          action: actionName,
          ok: false,
          error: 'Could not find at least two matching vehicles to compare.',
          data: comparison,
          uiDirective: null,
        };
      }
      return {
        action: actionName,
        ok: true,
        data: comparison,
        uiDirective: {
          type: 'compare',
          view: 'compare',
          vehicleNames: comparison.vehicles.map((v) => v.name),
        },
      };
    }

    case 'calculate_emi': {
      const vehicle = input.vehicle_name ? getVehicleByIdentifier(db, input.vehicle_name) : null;
      const priceLakh = vehicle ? vehicle.price_lakh : safeNumber(input.price_lakh, 1, 500, 10);
      const priceInr = Math.round(priceLakh * 100000);
      const emiParams = {
        price_inr: priceInr,
        down_payment_inr: safeNumber(input.down_payment_inr, 0, priceInr, Math.round(priceInr * 0.2)),
        years: safeNumber(input.years, 1, 10, 5),
        interest_rate: safeNumber(input.interest_rate, 0, 25, 9.5),
        monthly_income: safeNumber(input.monthly_income, 1000, 10000000, 80000),
        monthly_km: safeNumber(input.monthly_km, 0, 20000, 1000),
        fuel_cost_per_km: vehicle ? vehicle.estimated_cost_per_km : 6,
        maintenance_yearly: 15000,
      };
      const result = calculateEmi(emiParams);
      if (result.error) {
        return { action: actionName, ok: false, error: result.error, uiDirective: null };
      }
      return {
        action: actionName,
        ok: true,
        data: { vehicle: vehicle ? { name: vehicle.name, slug: vehicle.slug } : null, ...result },
        uiDirective: {
          type: 'emi',
          view: 'emi',
          emiInput: emiParams,
        },
      };
    }

    case 'save_vehicle': {
      const savedFlag = input.saved === undefined ? true : Boolean(input.saved);
      const result = toggleSavedVehicle(db, sessionId, input.vehicle_name, savedFlag);
      if (result.error) {
        return { action: actionName, ok: false, error: result.error, uiDirective: null };
      }
      return {
        action: actionName,
        ok: true,
        data: {
          vehicle_name: result.vehicle.name,
          saved: result.saved,
          saved_count: result.saved_list.length,
        },
        uiDirective: {
          type: 'saved_updated',
          savedNames: result.saved_list.map((v) => v.name),
        },
      };
    }

    case 'show_vehicle_details': {
      const vehicle = getVehicleByIdentifier(db, input.vehicle_name);
      if (!vehicle) {
        return {
          action: actionName,
          ok: false,
          error: `Vehicle "${input.vehicle_name}" was not found.`,
          uiDirective: null,
        };
      }
      return {
        action: actionName,
        ok: true,
        data: { vehicle },
        uiDirective: {
          type: 'vehicle_details',
          view: 'vehicle',
          slug: vehicle.slug,
        },
      };
    }

    case 'filter_by_budget': {
      const maxPrice = safeNumber(input.max_price_lakh, 1, 200, 15);
      const minPrice = safeNumber(input.min_price_lakh, 1, maxPrice);
      updatePreferences(db, sessionId, {
        budget_max: maxPrice,
        ...(minPrice ? { budget_min: minPrice } : {}),
      });
      const vehicles = listVehicles(db, { min_price: minPrice, max_price: maxPrice });
      return {
        action: actionName,
        ok: true,
        data: { min_price_lakh: minPrice, max_price_lakh: maxPrice, vehicles },
        uiDirective: {
          type: 'navigate',
          view: 'discover',
          filters: {
            q: '',
            body_type: 'Any',
            fuel_type: 'Any',
            max_price: maxPrice,
          },
        },
      };
    }

    case 'filter_by_fuel': {
      const fuel = ALLOWED_FUEL_TYPES.includes(input.fuel_type) ? input.fuel_type : 'Any';
      updatePreferences(db, sessionId, { fuel_type: fuel });
      const vehicles = listVehicles(db, { fuel_type: fuel });
      return {
        action: actionName,
        ok: true,
        data: { fuel_type: fuel, vehicles },
        uiDirective: {
          type: 'navigate',
          view: 'discover',
          filters: {
            q: '',
            body_type: 'Any',
            fuel_type: fuel,
            max_price: 25,
          },
        },
      };
    }

    case 'show_vehicle_gallery': {
      const vehicle = getVehicleByIdentifier(db, input.vehicle_name);
      if (!vehicle) {
        return {
          action: actionName,
          ok: false,
          error: `Vehicle "${input.vehicle_name}" was not found.`,
          uiDirective: null,
        };
      }
      const angle = ALLOWED_GALLERY_ANGLES.includes(input.angle) ? input.angle : 'all';
      const matchingImages =
        angle === 'all'
          ? vehicle.images
          : vehicle.images.filter((img) => img.image_type === angle);

      return {
        action: actionName,
        ok: true,
        data: {
          vehicle_name: vehicle.name,
          slug: vehicle.slug,
          angle,
          images: matchingImages,
          verified_count: matchingImages.filter((i) => i.verification_status === 'verified').length,
        },
        uiDirective: {
          type: 'vehicle_gallery',
          view: 'vehicle',
          slug: vehicle.slug,
          angle,
        },
      };
    }

    case 'explain_vehicle_features': {
      const vehicle = getVehicleByIdentifier(db, input.vehicle_name);
      if (!vehicle) {
        return {
          action: actionName,
          ok: false,
          error: `Vehicle "${input.vehicle_name}" was not found.`,
          uiDirective: null,
        };
      }
      const prefs = getOrCreatePreferences(db, sessionId);
      const [scored] = scoreVehicles([vehicle], prefs, prefs.weights);
      return {
        action: actionName,
        ok: true,
        data: {
          vehicle,
          match_score: scored.score,
          match_reason: scored.reason,
          safety_notes: vehicle.safety_notes,
        },
        uiDirective: {
          type: 'vehicle_details',
          view: 'vehicle',
          slug: vehicle.slug,
        },
      };
    }
  }
}
