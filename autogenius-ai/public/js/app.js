import { api } from './api.js';
import {
  IMAGE_ANGLES,
  attachBrokenImageHandlers,
  escapeHtml,
  openLightbox,
  renderVehicleImageElement,
} from './components/imageGallery.js';
import { VoiceAssistantUI } from './voice/voiceAssistantUI.js';
import { VoiceController } from './voice/voiceController.js';

const $ = (s) => document.querySelector(s);
const app = $('#app');

const ROAD_SVG = `<svg width="120" height="44" viewBox="0 0 120 44" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 32h108M12 32c2-10 10-16 22-18l18-6c14 0 26 4 34 12l16 4v8"/><circle cx="34" cy="34" r="7" fill="var(--bg)"/><circle cx="92" cy="34" r="7" fill="var(--bg)"/></svg>`;

const state = {
  view: 'home',
  currentVehicleSlug: null,
  galleryAngle: 'all',
  vehicles: [],
  savedNames: new Set(),
  compareNames: [],
  discoverFilters: { q: '', body: 'Any', fuel: 'Any', maxPrice: 25 },
  finderStep: 0,
  finderAnswers: { min: 5, max: 15, use: 'mixed', pax: 4, body: 'Any', fuel: 'Any', pri: [] },
  weights: { budget: 25, usage: 20, body: 15, fuel: 10, safety: 10, running: 10, features: 10 },
  finderResults: null,
  emiInput: {
    price_inr: 1000000,
    down_payment_inr: 200000,
    years: 5,
    interest_rate: 9.5,
    monthly_income: 80000,
    monthly_km: 1000,
    fuel_cost_per_km: 6,
    maintenance_yearly: 15000,
  },
};

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.style.opacity = 1;
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => {
    t.style.opacity = 0;
  }, 2200);
}

const voiceController = new VoiceController({
  getPageContext: () => ({
    currentPage: state.view,
    currentVehicle: state.currentVehicleSlug,
    compareList: state.compareNames,
    finderAnswers: state.finderAnswers,
  }),
  onDirective: handleVoiceDirective,
  onToast: toast,
});

const voiceUI = new VoiceAssistantUI({
  controller: voiceController,
  getPageContext: () => ({
    currentPage: state.view,
    currentVehicle: state.currentVehicleSlug,
    compareList: state.compareNames,
  }),
});

async function handleVoiceDirective(directive) {
  if (!directive) return;
  switch (directive.type) {
    case 'navigate':
      if (directive.filters) {
        state.discoverFilters = {
          q: directive.filters.q || '',
          body: directive.filters.body_type || 'Any',
          fuel: directive.filters.fuel_type || 'Any',
          maxPrice: directive.filters.max_price ?? 25,
        };
      }
      await go(directive.view || 'discover');
      break;
    case 'recommendations':
      if (directive.preferences) {
        const p = directive.preferences;
        state.finderAnswers = {
          min: p.budget_min,
          max: p.budget_max,
          use: p.usage_type,
          pax: p.passengers,
          body: p.body_type,
          fuel: p.fuel_type,
          pri: p.priorities || [],
        };
      }
      if (Array.isArray(directive.recommendations)) {
        state.finderResults = directive.recommendations;
        state.finderStep = 5;
      }
      await go('finder');
      break;
    case 'compare':
      if (Array.isArray(directive.vehicleNames)) {
        state.compareNames = directive.vehicleNames.slice(0, 4);
      }
      await go('compare');
      break;
    case 'emi':
      if (directive.emiInput) {
        state.emiInput = { ...state.emiInput, ...directive.emiInput };
      }
      await go('emi');
      break;
    case 'vehicle_details':
      state.galleryAngle = 'all';
      await go('vehicle', directive.slug);
      break;
    case 'vehicle_gallery':
      state.galleryAngle = directive.angle || 'all';
      await go('vehicle', directive.slug);
      break;
    case 'saved_updated':
      if (Array.isArray(directive.savedNames)) {
        state.savedNames = new Set(directive.savedNames);
      }
      renderCurrent();
      break;
  }
}

function vehicleCardHtml(v) {
  const isSaved = state.savedNames.has(v.name);
  const inCompare = state.compareNames.includes(v.name);
  return `
    <article class="card">
      ${renderVehicleImageElement(v, v.primary_image, { clickable: false })}
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-top:4px">
        <div>
          <h3><a href="#vehicle/${escapeHtml(v.slug)}" style="color:inherit;text-decoration:none">${escapeHtml(v.name)}</a></h3>
          <div class="mut">${escapeHtml(v.body_type)} · ${escapeHtml(v.fuel_type)} · ${escapeHtml(v.transmission)}</div>
        </div>
      </div>
      <div style="margin:4px 0">
        <b>₹${v.price_lakh} lakh</b> <span class="mut">ex-showroom, sample</span>
      </div>
      <div class="mut">${v.mileage_value} ${escapeHtml(v.mileage_unit)} · ${v.seats} seats · ~₹${v.estimated_cost_per_km}/km</div>
      <div class="row" style="margin-top:auto;padding-top:6px">
        <button class="btn sm" data-open-vehicle="${escapeHtml(v.slug)}">Details &amp; Gallery</button>
        <button class="btn alt sm" data-save-vehicle="${escapeHtml(v.name)}">${isSaved ? 'Saved' : 'Save'}</button>
        <button class="btn alt sm" data-compare-vehicle="${escapeHtml(v.name)}">${inCompare ? 'In Compare' : 'Compare'}</button>
      </div>
    </article>
  `;
}

function bindCardActions(root = app) {
  root.querySelectorAll('[data-open-vehicle]').forEach((btn) => {
    btn.onclick = () => go('vehicle', btn.dataset.openVehicle);
  });
  root.querySelectorAll('[data-save-vehicle]').forEach((btn) => {
    btn.onclick = () => toggleSave(btn.dataset.saveVehicle);
  });
  root.querySelectorAll('[data-compare-vehicle]').forEach((btn) => {
    btn.onclick = () => addCompare(btn.dataset.compareVehicle);
  });
  attachBrokenImageHandlers(root);
}

async function toggleSave(name) {
  try {
    const res = await api.toggleSaved(name);
    if (res.saved) state.savedNames.add(res.vehicle.name);
    else state.savedNames.delete(res.vehicle.name);
    toast(res.saved ? `Saved ${res.vehicle.name}` : `Removed ${res.vehicle.name}`);
    renderCurrent();
  } catch (err) {
    toast(err.message);
  }
}

function addCompare(name) {
  if (state.compareNames.includes(name)) {
    toast(`${name} is already in Compare`);
    return;
  }
  if (state.compareNames.length >= 4) {
    toast('Compare holds up to 4 cars. Remove one first.');
    return;
  }
  state.compareNames.push(name);
  toast(`Added ${name} to Compare (${state.compareNames.length}/4)`);
  renderCurrent();
}

function sectionHtml(title, list) {
  return `
    <section class="sec">
      <h2>${escapeHtml(title)}</h2>
      <div class="grid">${list.map(vehicleCardHtml).join('') || '<p class="mut">No cars match yet.</p>'}</div>
    </section>
  `;
}

const Views = {
  home() {
    voiceUI.unmountInline();
    const under10 = state.vehicles.filter((c) => c.price_lakh < 10);
    const family = state.vehicles.filter((c) => c.seats >= 7 || c.tags.includes('family'));
    const evs = state.vehicles.filter((c) => c.fuel_type === 'Electric');

    app.innerHTML = `
      <section class="hero">
        <h1>Find the car that fits your life.</h1>
        <p>Answer a few questions or speak naturally with <b>AutoGenius Voice Assistant</b>. We rank cars from our database, display verified model photography, and explain every match clearly.</p>
        <div class="row">
          <button class="btn" id="hero-finder">Find my perfect car</button>
          <button class="btn or" id="hero-voice">Talk to Voice AI</button>
          <button class="btn alt" id="hero-discover">Explore all cars</button>
        </div>
        <div class="row" style="gap:8px">
          <span class="mut">Try asking Voice AI:</span>
          <button class="chip" data-voice-prompt="I want to buy an SUV under 15 lakhs">"SUV under 15 lakhs"</button>
          <button class="chip" data-voice-prompt="Compare Hyundai Creta and Kia Seltos">"Compare Creta and Seltos"</button>
          <button class="chip" data-voice-prompt="Show me the Honda City interior">"Honda City interior"</button>
        </div>
      </section>
      <div class="road" aria-hidden="true" style="color:var(--ac2)">${ROAD_SVG}</div>
      <div class="note">Prototype notice: vehicle prices, mileage, and running-cost figures are illustrative sample data for demonstration. Vehicle photographs carry per-image source attribution and verification status; unavailable angles show an explicit placeholder rather than substituting another car.</div>
      ${sectionHtml('Best cars under ₹10 lakh', under10)}
      ${sectionHtml('Best family cars', family)}
      ${sectionHtml('Best electric cars', evs)}
      <section class="sec">
        <h2>How it works</h2>
        <div class="grid">
          <div class="card"><h3>1. Speak or choose needs</h3><p class="mut">Budget, city vs highway usage, passengers, body type, and priorities.</p></div>
          <div class="card"><h3>2. We score every car</h3><p class="mut">Seven weighted factors you can tune live on the finder results page.</p></div>
          <div class="card"><h3>3. Inspect real photos &amp; EMI</h3><p class="mut">View verified galleries, side-by-side comparisons, and full ownership EMI.</p></div>
        </div>
      </section>
    `;

    $('#hero-finder').onclick = () => go('finder');
    $('#hero-discover').onclick = () => go('discover');
    $('#hero-voice').onclick = () => {
      voiceUI.openDrawer();
      voiceController.startListening();
    };
    app.querySelectorAll('[data-voice-prompt]').forEach((chip) => {
      chip.onclick = () => {
        voiceUI.openDrawer();
        voiceController.submitText(chip.dataset.voicePrompt);
      };
    });
    bindCardActions();
  },

  discover() {
    voiceUI.unmountInline();
    const bodies = ['Any', ...new Set(state.vehicles.map((v) => v.body_type))];
    const fuels = ['Any', ...new Set(state.vehicles.map((v) => v.fuel_type))];
    const f = state.discoverFilters;

    app.innerHTML = `
      <div class="row" style="justify-content:space-between">
        <h2>Discover cars</h2>
        <button class="btn alt sm" id="disc-voice">Filter by voice</button>
      </div>
      <div class="row" style="margin:14px 0">
        <input id="q" placeholder="Search a model or brand" aria-label="Search" value="${escapeHtml(f.q)}" list="dl" />
        <datalist id="dl">${state.vehicles.map((v) => `<option value="${escapeHtml(v.name)}">`).join('')}</datalist>
        <select id="fb" aria-label="Body type">${bodies.map((x) => `<option ${f.body === x ? 'selected' : ''}>${escapeHtml(x)}</option>`).join('')}</select>
        <select id="ff" aria-label="Fuel type">${fuels.map((x) => `<option ${f.fuel === x ? 'selected' : ''}>${escapeHtml(x)}</option>`).join('')}</select>
        <label>Max ₹ lakh<input id="fp" type="number" value="${f.maxPrice}" min="1" /></label>
      </div>
      <div class="grid" id="dg"></div>
    `;

    const updateGrid = () => {
      state.discoverFilters = {
        q: $('#q').value,
        body: $('#fb').value,
        fuel: $('#ff').value,
        maxPrice: Number($('#fp').value || 25),
      };
      const qLower = state.discoverFilters.q.toLowerCase();
      const filtered = state.vehicles.filter(
        (v) =>
          (v.name.toLowerCase().includes(qLower) || v.manufacturer.toLowerCase().includes(qLower)) &&
          (state.discoverFilters.body === 'Any' || v.body_type === state.discoverFilters.body) &&
          (state.discoverFilters.fuel === 'Any' || v.fuel_type === state.discoverFilters.fuel) &&
          v.price_lakh <= state.discoverFilters.maxPrice
      );
      $('#dg').innerHTML =
        filtered.map(vehicleCardHtml).join('') ||
        '<p class="mut">No cars match these filters. Raise the budget or set Body and Fuel to Any.</p>';
      bindCardActions($('#dg'));
    };

    ['q', 'fb', 'ff', 'fp'].forEach((id) => {
      $('#' + id).oninput = updateGrid;
    });
    $('#disc-voice').onclick = () => {
      voiceUI.openDrawer();
      voiceController.startListening();
    };
    updateGrid();
  },

  async vehicle(slug) {
    voiceUI.unmountInline();
    let vehicle = state.vehicles.find((v) => v.slug === slug);
    try {
      const res = await api.getVehicle(slug);
      vehicle = res.vehicle;
    } catch {
      // Fallback to cached list
    }

    if (!vehicle) {
      app.innerHTML = `<h2>Vehicle not found</h2><p class="mut">Could not locate vehicle "${escapeHtml(slug)}".</p><button class="btn" onclick="window.AutoGenius.go('discover')">Back to Discover</button>`;
      return;
    }

    const activeAngle = state.galleryAngle || 'all';
    const images = vehicle.images || [];
    const filteredImages =
      activeAngle === 'all' ? images : images.filter((img) => img.image_type === activeAngle);
    const verifiedTotal = images.filter((img) => img.verification_status === 'verified').length;
    const isSaved = state.savedNames.has(vehicle.name);

    app.innerHTML = `
      <div class="row" style="justify-content:space-between;margin-bottom:14px">
        <button class="btn alt sm" id="veh-back">← Back to Discover</button>
        <div class="row">
          <button class="btn or sm" id="veh-ask-voice">Ask Voice AI about ${escapeHtml(vehicle.model)}</button>
          <button class="btn alt sm" id="veh-emi">Calculate EMI</button>
          <button class="btn alt sm" id="veh-save">${isSaved ? 'Saved' : 'Save'}</button>
          <button class="btn alt sm" id="veh-cmp">Compare</button>
        </div>
      </div>

      <div class="card">
        <div class="row" style="justify-content:space-between;align-items:flex-start">
          <div>
            <h1>${escapeHtml(vehicle.name)}</h1>
            <div class="mut">${escapeHtml(vehicle.manufacturer)} · ${escapeHtml(vehicle.generation)} · ${escapeHtml(vehicle.body_type)}</div>
          </div>
          <div style="text-align:right">
            <div class="score" style="font-size:24px">₹${vehicle.price_lakh} lakh</div>
            <div class="mut">Ex-showroom (sample figure)</div>
          </div>
        </div>

        <div class="grid" style="margin-top:12px">
          <div class="chip">Fuel: ${escapeHtml(vehicle.fuel_type)}</div>
          <div class="chip">Transmission: ${escapeHtml(vehicle.transmission)}</div>
          <div class="chip">Efficiency / Range: ${vehicle.mileage_value} ${escapeHtml(vehicle.mileage_unit)}</div>
          <div class="chip">Seating: ${vehicle.seats} seats</div>
          <div class="chip">Est. running cost: ~₹${vehicle.estimated_cost_per_km}/km</div>
        </div>

        <div style="margin-top:10px">
          <strong>Key highlights (sample catalog):</strong>
          <ul style="margin:6px 0 0 18px;padding:0;color:var(--mut)">
            ${(vehicle.highlights || []).map((h) => `<li>${escapeHtml(h)}</li>`).join('')}
          </ul>
        </div>

        <div class="note" style="margin-bottom:0">
          <strong>Safety &amp; Verification Notice:</strong> ${escapeHtml(vehicle.safety_notes)}
        </div>
      </div>

      <section class="sec">
        <div class="row" style="justify-content:space-between">
          <h2>Verified Vehicle Gallery (${verifiedTotal} verified photos)</h2>
          <span class="mut">Click any verified photograph for full-screen view</span>
        </div>

        <div class="row" style="margin-top:10px;gap:6px">
          ${IMAGE_ANGLES.map(
            (a) =>
              `<button class="opt ${activeAngle === a.key ? 'on' : ''}" style="padding:6px 12px;font-size:13px" data-angle="${a.key}">${escapeHtml(a.label)}</button>`
          ).join('')}
        </div>

        <div class="gallery-grid" id="veh-gallery">
          ${filteredImages
            .map(
              (img) => `
            <div class="gallery-item">
              ${renderVehicleImageElement(vehicle, img, { clickable: img.verification_status === 'verified', showAngle: true })}
              <div class="gallery-meta">
                <div><b>${escapeHtml(img.image_type.toUpperCase())}</b> · ${
                img.verification_status === 'verified'
                  ? '<span style="color:var(--ok)">Verified</span>'
                  : '<span style="color:var(--ac2)">Unavailable</span>'
              }</div>
                <div>${escapeHtml(img.caption || '')}</div>
                ${
                  img.source_url
                    ? `<div>Source: <a href="${escapeHtml(img.source_url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(img.source_name)}</a></div>`
                    : `<div>${escapeHtml(img.license_information)}</div>`
                }
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      </section>
    `;

    $('#veh-back').onclick = () => go('discover');
    $('#veh-save').onclick = () => toggleSave(vehicle.name);
    $('#veh-cmp').onclick = () => addCompare(vehicle.name);
    $('#veh-emi').onclick = () => {
      state.emiInput.price_inr = Math.round(vehicle.price_lakh * 100000);
      state.emiInput.down_payment_inr = Math.round(state.emiInput.price_inr * 0.2);
      state.emiInput.fuel_cost_per_km = vehicle.estimated_cost_per_km;
      go('emi');
    };
    $('#veh-ask-voice').onclick = () => {
      voiceUI.openDrawer();
      voiceController.startListening();
    };

    app.querySelectorAll('[data-angle]').forEach((btn) => {
      btn.onclick = () => {
        state.galleryAngle = btn.dataset.angle;
        Views.vehicle(vehicle.slug);
      };
    });

    app.querySelectorAll('.car-media.clickable').forEach((box) => {
      box.onclick = () => openLightbox(vehicle, Number(box.dataset.imageId));
    });
    attachBrokenImageHandlers(app);
  },

  finder() {
    voiceUI.unmountInline();
    const A = state.finderAnswers;
    const steps = [
      [
        'Budget (₹ lakh, ex-showroom)',
        () =>
          `<div class="row"><label>Minimum<input id="a1" type="number" min="1" value="${A.min}"></label><label>Maximum<input id="a2" type="number" min="1" value="${A.max}"></label></div>`,
        () => {
          A.min = Number($('#a1').value);
          A.max = Number($('#a2').value);
          return A.min > 0 && A.max >= A.min ? '' : 'Maximum must be at least the minimum, and both above 0.';
        },
      ],
      [
        'How will you use it?',
        () =>
          optsHtml('use', [
            ['city', 'City driving'],
            ['highway', 'Highway'],
            ['mixed', 'Mixed'],
            ['family', 'Family trips'],
          ]) + `<label style="margin-top:14px">Passengers<input id="a3" type="number" min="1" max="8" value="${A.pax}"></label>`,
        () => {
          A.pax = Number($('#a3').value);
          return A.pax >= 1 && A.pax <= 8 ? '' : 'Enter 1 to 8 passengers.';
        },
      ],
      [
        'Body type',
        () => optsHtml('body', ['Any', 'Hatchback', 'Sedan', 'Compact SUV', 'SUV', 'MUV'].map((x) => [x, x])),
        () => '',
      ],
      [
        'Fuel preference',
        () => optsHtml('fuel', ['Any', 'Petrol', 'Diesel', 'CNG', 'Electric'].map((x) => [x, x])),
        () => '',
      ],
      [
        'Pick up to 3 priorities',
        () =>
          optsHtml(
            'pri',
            [
              ['mileage', 'Mileage'],
              ['comfort', 'Comfort'],
              ['tech', 'Technology'],
              ['reliability', 'Reliability'],
              ['maintenance', 'Low maintenance'],
              ['resale', 'Resale value'],
              ['performance', 'Performance'],
              ['clearance', 'Ground clearance'],
            ],
            true
          ),
        () => (A.pri.length ? '' : 'Choose at least one priority.'),
      ],
    ];

    function optsHtml(key, list, multi = false) {
      return `<div class="row">${list
        .map(([v, label]) => {
          const active = multi ? A[key].includes(v) : A[key] === v;
          return `<button class="opt ${active ? 'on' : ''}" data-pick-key="${key}" data-pick-val="${escapeHtml(v)}" data-pick-multi="${multi ? '1' : '0'}">${escapeHtml(label)}</button>`;
        })
        .join('')}</div>`;
    }

    const renderResults = async () => {
      try {
        const res = await api.scoreFinder(
          {
            budget_min: A.min,
            budget_max: A.max,
            usage_type: A.use,
            passengers: A.pax,
            body_type: A.body,
            fuel_type: A.fuel,
            priorities: A.pri,
          },
          state.weights
        );
        state.finderResults = res.results.slice(0, 5);
      } catch {
        // Keep existing results if offline
      }

      const list = state.finderResults || [];
      app.innerHTML = `
        <div class="row" style="justify-content:space-between">
          <h2>Your top 5 matches</h2>
          <button class="btn or sm" id="res-voice">Ask Voice AI why these match</button>
        </div>
        <div class="note">Scores are rule-based from sample data. Safety is held at a neutral 50% because no verified NCAP ratings are loaded. Check official ratings before buying.</div>
        <details class="card">
          <summary style="cursor:pointer;font-weight:600">Adjust scoring weights</summary>
          <div class="grid" style="margin-top:10px">
            ${Object.keys(state.weights)
              .map(
                (k) =>
                  `<label>${k} <b>${state.weights[k]}</b><input type="range" min="0" max="40" value="${state.weights[k]}" data-weight="${k}"></label>`
              )
              .join('')}
          </div>
        </details>
        <div class="grid" style="margin-top:14px">
          ${list
            .map(
              (r) => `
            <div class="card">
              ${renderVehicleImageElement(r.vehicle, r.vehicle.primary_image)}
              <div class="row" style="justify-content:space-between;align-items:baseline">
                <h3>${escapeHtml(r.vehicle.name)}</h3>
                <div class="score" style="font-size:22px">${r.score}%</div>
              </div>
              <div class="mut">${escapeHtml(r.vehicle.body_type)} · ${escapeHtml(r.vehicle.fuel_type)} · ₹${r.vehicle.price_lakh} lakh (sample)</div>
              <p style="margin:4px 0;font-size:13px">${escapeHtml(r.reason)}</p>
              <div class="mut">${r.vehicle.mileage_value} ${escapeHtml(r.vehicle.mileage_unit)} · ~₹${r.vehicle.estimated_cost_per_km}/km est.</div>
              <div class="row" style="margin-top:auto">
                <button class="btn sm" data-open-vehicle="${escapeHtml(r.vehicle.slug)}">Details</button>
                <button class="btn alt sm" data-save-vehicle="${escapeHtml(r.vehicle.name)}">${state.savedNames.has(r.vehicle.name) ? 'Saved' : 'Save'}</button>
                <button class="btn alt sm" data-compare-vehicle="${escapeHtml(r.vehicle.name)}">Compare</button>
              </div>
            </div>`
            )
            .join('')}
        </div>
        <div class="row" style="margin-top:18px">
          <button class="btn alt" id="finder-reset">Start over</button>
          <button class="btn or" id="finder-cmp">Open compare</button>
        </div>
      `;

      $('#res-voice').onclick = () => {
        voiceUI.openDrawer();
        voiceController.submitText('Why are you recommending this vehicle?');
      };
      $('#finder-reset').onclick = () => {
        state.finderStep = 0;
        Views.finder();
      };
      $('#finder-cmp').onclick = () => go('compare');
      app.querySelectorAll('[data-weight]').forEach((sl) => {
        sl.onchange = () => {
          state.weights[sl.dataset.weight] = Number(sl.value);
          renderResults();
        };
      });
      bindCardActions();
    };

    const drawWizard = () => {
      if (state.finderStep >= steps.length) {
        renderResults();
        return;
      }
      const [title, renderBody, validate] = steps[state.finderStep];
      app.innerHTML = `
        <div class="row" style="justify-content:space-between">
          <h2>${escapeHtml(title)}</h2>
          <button class="btn alt sm" id="finder-voice">Tell Voice AI instead</button>
        </div>
        <div class="bar"><b style="width:${((state.finderStep + 1) / steps.length) * 100}%"></b></div>
        <p class="mut">Step ${state.finderStep + 1} of ${steps.length}. Use Back to edit earlier answers.</p>
        <div style="margin:18px 0">${renderBody()}</div>
        <p id="er" style="color:var(--ac2)"></p>
        <div class="row">
          <button class="btn alt" ${state.finderStep ? '' : 'disabled'} id="bk">Back</button>
          <button class="btn" id="nx">${state.finderStep === steps.length - 1 ? 'Show my matches' : 'Next'}</button>
        </div>
      `;

      app.querySelectorAll('[data-pick-key]').forEach((btn) => {
        btn.onclick = () => {
          const k = btn.dataset.pickKey;
          const v = btn.dataset.pickVal;
          const multi = btn.dataset.pickMulti === '1';
          if (multi) {
            if (A[k].includes(v)) A[k] = A[k].filter((x) => x !== v);
            else if (A[k].length < 3) A[k] = [...A[k], v];
            else toast('Maximum 3 priorities');
          } else {
            A[k] = v;
          }
          drawWizard();
        };
      });

      $('#finder-voice').onclick = () => {
        voiceUI.openDrawer();
        voiceController.startListening();
      };
      $('#bk').onclick = () => {
        state.finderStep--;
        drawWizard();
      };
      $('#nx').onclick = () => {
        const err = validate();
        if (err) {
          $('#er').textContent = err;
          return;
        }
        state.finderStep++;
        drawWizard();
      };
    };

    drawWizard();
  },

  compare() {
    voiceUI.unmountInline();
    const list = state.compareNames
      .map((n) => state.vehicles.find((v) => v.name === n))
      .filter(Boolean);

    if (!list.length) {
      app.innerHTML = `
        <h2>Compare</h2>
        <p class="mut">Nothing to compare yet. Add up to 4 cars from Discover, or ask Voice AI: "Compare Hyundai Creta and Kia Seltos".</p>
        <div class="row">
          <button class="btn" id="cmp-browse">Browse cars</button>
          <button class="btn or" id="cmp-voice">Compare via Voice AI</button>
        </div>
      `;
      $('#cmp-browse').onclick = () => go('discover');
      $('#cmp-voice').onclick = () => {
        voiceUI.openDrawer();
        voiceController.startListening();
      };
      return;
    }

    const bestMask = (fn, isMin) => {
      const vals = list.map(fn);
      const target = isMin ? Math.min(...vals) : Math.max(...vals);
      return vals.map((x) => x === target);
    };
    const bp = bestMask((v) => v.price_lakh, true);
    const bm = bestMask((v) => v.estimated_cost_per_km, true);
    const bs = bestMask((v) => v.seats, false);

    const rows = [
      ['Photo', (v) => `<div style="width:150px">${renderVehicleImageElement(v, v.primary_image)}</div>`],
      ['Price (₹ lakh, sample)', (v) => v.price_lakh, bp],
      ['Body', (v) => escapeHtml(v.body_type)],
      ['Fuel', (v) => escapeHtml(v.fuel_type)],
      ['Transmission', (v) => escapeHtml(v.transmission)],
      ['Mileage / range', (v) => `${v.mileage_value} ${escapeHtml(v.mileage_unit)}`],
      ['Est. running cost (₹/km)', (v) => v.estimated_cost_per_km, bm],
      ['Seats', (v) => v.seats, bs],
    ];

    app.innerHTML = `
      <div class="row" style="justify-content:space-between;margin-bottom:12px">
        <h2>Compare (${list.length}/4)</h2>
        <button class="btn or sm" id="cmp-voice-ask">Ask Voice AI to summarize comparison</button>
      </div>
      <div class="sc">
        <table>
          <tr>
            <th></th>
            ${list
              .map(
                (v) =>
                  `<th><a href="#vehicle/${escapeHtml(v.slug)}" style="color:inherit">${escapeHtml(v.name)}</a> <button class="opt" style="padding:2px 8px" data-remove-cmp="${escapeHtml(v.name)}" aria-label="Remove ${escapeHtml(v.name)}">x</button></th>`
              )
              .join('')}
          </tr>
          ${rows
            .map(
              ([label, fn, mask]) =>
                `<tr><td class="mut">${label}</td>${list
                  .map((v, i) => `<td class="${mask && mask[i] && list.length > 1 ? 'best' : ''}">${fn(v)}</td>`)
                  .join('')}</tr>`
            )
            .join('')}
        </table>
      </div>
      <div class="note">Green marks the best value in that row. Engine power, boot volume, and official NCAP star ratings are omitted where verified data is not loaded.</div>
      <p><b>Best upfront value:</b> ${escapeHtml(list[bp.indexOf(true)].name)}. <b>Best estimated running cost:</b> ${escapeHtml(list[bm.indexOf(true)].name)}. <b>Most seats:</b> ${escapeHtml(list[bs.indexOf(true)].name)}.</p>
    `;

    app.querySelectorAll('[data-remove-cmp]').forEach((btn) => {
      btn.onclick = () => {
        state.compareNames = state.compareNames.filter((x) => x !== btn.dataset.removeCmp);
        Views.compare();
      };
    });
    $('#cmp-voice-ask').onclick = () => {
      voiceUI.openDrawer();
      if (list.length >= 2) {
        voiceController.submitText(`Compare ${list.map((v) => v.name).join(' and ')}`);
      } else {
        voiceController.startListening();
      }
    };
    attachBrokenImageHandlers(app);
  },

  assistant() {
    app.innerHTML = `
      <h2>AutoGenius Voice Assistant</h2>
      <div class="note">Interactive voice &amp; text consultant backed by verified database queries and validated actions. Speech recognition uses the Web Speech API (with server fallback hooks); paid AI/TTS keys stay strictly on the server.</div>
      <div id="inline-voice-mount"></div>
    `;
    voiceUI.mountInline($('#inline-voice-mount'));
  },

  emi() {
    voiceUI.unmountInline();
    const E = state.emiInput;
    app.innerHTML = `
      <div class="row" style="justify-content:space-between;margin-bottom:12px">
        <h2>EMI and ownership cost</h2>
        <button class="btn or sm" id="emi-voice">Calculate by voice</button>
      </div>
      <div class="card">
        <div class="row">
          <label>Price (₹)<input id="e1" type="number" value="${E.price_inr}"></label>
          <label>Down payment (₹)<input id="e2" type="number" value="${E.down_payment_inr}"></label>
          <label>Years<input id="e3" type="number" value="${E.years}" min="1" max="10"></label>
          <label>Interest % p.a.<input id="e4" type="number" value="${E.interest_rate}" step="0.1"></label>
          <label>Monthly income (₹)<input id="e5" type="number" value="${E.monthly_income}"></label>
          <label>km per month<input id="e6" type="number" value="${E.monthly_km}"></label>
          <label>Fuel ₹/km<input id="e7" type="number" value="${E.fuel_cost_per_km}" step="0.1"></label>
          <label>Maintenance ₹/yr<input id="e8" type="number" value="${E.maintenance_yearly}"></label>
        </div>
      </div>
      <div class="card" id="eo" style="margin-top:14px"></div>
    `;

    const calc = async () => {
      const g = (id) => Number($('#' + id).value);
      state.emiInput = {
        price_inr: g('e1'),
        down_payment_inr: g('e2'),
        years: g('e3'),
        interest_rate: g('e4'),
        monthly_income: g('e5'),
        monthly_km: g('e6'),
        fuel_cost_per_km: g('e7'),
        maintenance_yearly: g('e8'),
      };

      const P = state.emiInput.price_inr - state.emiInput.down_payment_inr;
      const n = state.emiInput.years * 12;
      const r = state.emiInput.interest_rate / 1200;
      if (P < 0 || n <= 0 || state.emiInput.interest_rate < 0 || state.emiInput.monthly_income <= 0) {
        $('#eo').innerHTML = '<p style="color:var(--ac2)">Down payment cannot exceed the price, and years/income must be above 0.</p>';
        return;
      }

      const emi = r ? (P * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1) : P / n;
      const tot = emi * n;
      const fuel = state.emiInput.monthly_km * state.emiInput.fuel_cost_per_km;
      const own = emi + fuel + state.emiInput.maintenance_yearly / 12;
      const pc = (own / state.emiInput.monthly_income) * 100;
      const tag = pc <= 20 ? ['Comfortable', 'var(--ok)'] : pc <= 35 ? ['Stretch', 'var(--ac2)'] : ['High risk', 'var(--err)'];
      const fmt = (x) => '₹' + Math.round(x).toLocaleString('en-IN');

      $('#eo').innerHTML = `
        <div class="grid">
          <div><div class="mut">Monthly EMI</div><div class="score">${fmt(emi)}</div></div>
          <div><div class="mut">Total interest</div><b>${fmt(tot - P)}</b></div>
          <div><div class="mut">Total repayment</div><b>${fmt(tot)}</b></div>
          <div><div class="mut">Fuel per month</div><b>${fmt(fuel)}</b></div>
          <div><div class="mut">Maintenance per year</div><b>${fmt(state.emiInput.maintenance_yearly)}</b></div>
          <div><div class="mut">Monthly ownership cost</div><b>${fmt(own)}</b></div>
        </div>
        <p style="margin-bottom:4px">Affordability: <b style="color:${tag[1]}">${tag[0]}</b> (${pc.toFixed(0)}% of monthly income)</p>
        <p class="mut" style="margin:0">Estimate only, not loan approval. Thresholds are a general rule of thumb.</p>
      `;
    };

    app.querySelectorAll('input').forEach((inp) => {
      inp.oninput = calc;
    });
    $('#emi-voice').onclick = () => {
      voiceUI.openDrawer();
      voiceController.startListening();
    };
    calc();
  },

  async saved() {
    voiceUI.unmountInline();
    let prefs = null;
    try {
      const [savRes, prefRes] = await Promise.all([api.getSaved(), api.getPreferences()]);
      state.savedNames = new Set((savRes.saved || []).map((v) => v.name));
      prefs = prefRes.preferences;
    } catch {
      // keep local cache
    }

    const savedList = state.vehicles.filter((v) => state.savedNames.has(v.name));
    app.innerHTML = `
      <div class="row" style="justify-content:space-between;margin-bottom:12px">
        <h2>User Dashboard &amp; Saved Cars</h2>
        <button class="btn or sm" id="dash-voice">Ask Voice AI for suggestions</button>
      </div>
      ${
        prefs
          ? `<div class="card" style="margin-bottom:16px">
              <h3>Saved Consultant Preferences</h3>
              <div class="row" style="margin-top:6px">
                <span class="chip">Budget: ₹${prefs.budget_min}–${prefs.budget_max} lakh</span>
                <span class="chip">Usage: ${escapeHtml(prefs.usage_type)}</span>
                <span class="chip">Passengers: ${prefs.passengers}</span>
                <span class="chip">Body: ${escapeHtml(prefs.body_type)}</span>
                <span class="chip">Fuel: ${escapeHtml(prefs.fuel_type)}</span>
                <span class="chip">Voice language: ${escapeHtml(prefs.language)}</span>
              </div>
            </div>`
          : ''
      }
      ${
        savedList.length
          ? `<div class="grid">${savedList.map(vehicleCardHtml).join('')}</div>`
          : '<p class="mut">No saved cars yet. Save cars from Discover, Car Finder, or Voice AI.</p><button class="btn" id="dash-browse">Browse cars</button>'
      }
      <div class="note">Session preferences, saved cars, and conversation history persist in the local SQLite database for your browser session.</div>
    `;

    $('#dash-voice').onclick = () => {
      voiceUI.openDrawer();
      voiceController.startListening();
    };
    const browseBtn = $('#dash-browse');
    if (browseBtn) browseBtn.onclick = () => go('discover');
    bindCardActions();
  },
};

function renderCurrent() {
  document.querySelectorAll('nav button[data-v]').forEach((b) => {
    const active = b.dataset.v === state.view || (state.view === 'vehicle' && b.dataset.v === 'discover');
    b.classList.toggle('on', active);
  });

  if (state.view === 'vehicle') {
    Views.vehicle(state.currentVehicleSlug);
  } else if (Views[state.view]) {
    Views[state.view]();
  }
  voiceUI.render();
}

async function go(view, param = null) {
  state.view = view;
  state.currentVehicleSlug = view === 'vehicle' ? param : null;
  location.hash = view === 'vehicle' && param ? `vehicle/${param}` : view;
  renderCurrent();
  window.scrollTo(0, 0);
}

function parseHash() {
  const h = location.hash.replace(/^#/, '');
  if (h.startsWith('vehicle/')) {
    return { view: 'vehicle', param: h.slice('vehicle/'.length) };
  }
  if (h && Views[h]) return { view: h, param: null };
  return { view: 'home', param: null };
}

document.querySelectorAll('nav button[data-v]').forEach((b) => {
  b.onclick = () => go(b.dataset.v);
});

$('#th').onclick = () => {
  const r = document.documentElement;
  const dark = getComputedStyle(r).getPropertyValue('--bg').trim() === '#0e1116';
  r.dataset.theme = dark ? 'light' : 'dark';
};

window.addEventListener('hashchange', () => {
  const { view, param } = parseHash();
  state.view = view;
  state.currentVehicleSlug = param;
  renderCurrent();
});

window.AutoGenius = { go };

async function bootstrap() {
  try {
    const [vehRes, savedRes] = await Promise.all([api.listVehicles(), api.getSaved()]);
    state.vehicles = vehRes.vehicles || [];
    state.savedNames = new Set((savedRes.saved || []).map((v) => v.name));
  } catch (err) {
    toast('Failed to load vehicles: ' + err.message);
  }

  await voiceController.init();
  const { view, param } = parseHash();
  state.view = view;
  state.currentVehicleSlug = param;
  renderCurrent();
}

bootstrap();
