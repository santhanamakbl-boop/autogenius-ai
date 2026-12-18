import assert from 'node:assert/strict';
import test from 'node:test';
import { createDatabase } from '../server/db/database.js';
import { seedDatabase } from '../server/db/seed.js';
import { runLocalGroundedConsultant } from '../server/ai/localConsultant.js';
import { executeValidatedAction } from '../server/services/actions.js';

function setup() {
  const db = createDatabase(':memory:');
  seedDatabase(db);
  return { db, sessionId: 'test-session-1' };
}

test('executes all 10 validated voice-to-action functions and rejects unauthorized actions', () => {
  const { db, sessionId } = setup();

  assert.throws(
    () => executeValidatedAction(db, sessionId, 'drop_database', {}),
    /Unauthorized or unknown action/
  );

  // 1. search_vehicles
  const search = executeValidatedAction(db, sessionId, 'search_vehicles', { max_price_lakh: 10 });
  assert.equal(search.ok, true);
  assert.ok(search.data.vehicles.every((v) => v.price_lakh <= 10));

  // 2. recommend_vehicles
  const rec = executeValidatedAction(db, sessionId, 'recommend_vehicles', {
    budget_min: 8,
    budget_max: 14,
    usage_type: 'mixed',
    priorities: ['comfort', 'tech'],
  });
  assert.equal(rec.ok, true);
  assert.equal(rec.data.recommendations.length, 5);

  // 3. compare_vehicles
  const cmp = executeValidatedAction(db, sessionId, 'compare_vehicles', {
    vehicle_names: ['Hyundai Creta', 'Kia Seltos'],
  });
  assert.equal(cmp.ok, true);
  assert.equal(cmp.data.vehicles.length, 2);
  assert.equal(cmp.uiDirective.type, 'compare');

  // 4. calculate_emi
  const emi = executeValidatedAction(db, sessionId, 'calculate_emi', {
    vehicle_name: 'Hyundai Creta',
    years: 5,
  });
  assert.equal(emi.ok, true);
  assert.ok(emi.data.monthly_emi_inr > 10000);
  assert.equal(emi.uiDirective.view, 'emi');

  // 5. save_vehicle
  const save = executeValidatedAction(db, sessionId, 'save_vehicle', {
    vehicle_name: 'Hyundai Creta',
    saved: true,
  });
  assert.equal(save.ok, true);
  assert.equal(save.data.saved, true);

  // 6. show_vehicle_details
  const det = executeValidatedAction(db, sessionId, 'show_vehicle_details', {
    vehicle_name: 'Honda City',
  });
  assert.equal(det.ok, true);
  assert.equal(det.uiDirective.slug, 'honda-city');

  // 7. filter_by_budget
  const bud = executeValidatedAction(db, sessionId, 'filter_by_budget', { max_price_lakh: 9 });
  assert.equal(bud.ok, true);
  assert.ok(bud.data.vehicles.every((v) => v.price_lakh <= 9));

  // 8. filter_by_fuel
  const fuel = executeValidatedAction(db, sessionId, 'filter_by_fuel', { fuel_type: 'Electric' });
  assert.equal(fuel.ok, true);
  assert.ok(fuel.data.vehicles.length >= 2);
  assert.ok(fuel.data.vehicles.every((v) => v.fuel_type === 'Electric'));

  // 9. show_vehicle_gallery
  const gal = executeValidatedAction(db, sessionId, 'show_vehicle_gallery', {
    vehicle_name: 'Hyundai Creta',
    angle: 'interior',
  });
  assert.equal(gal.ok, true);
  assert.equal(gal.uiDirective.angle, 'interior');
  assert.equal(gal.data.verified_count, 1);

  // 10. explain_vehicle_features
  const exp = executeValidatedAction(db, sessionId, 'explain_vehicle_features', {
    vehicle_name: 'Tata Nexon EV',
  });
  assert.equal(exp.ok, true);
  assert.ok(exp.data.safety_notes.length > 10);
});

test('natural multi-turn conversation remembers budget and usage context', () => {
  const { db, sessionId } = setup();
  const history = [];

  const turn1 = runLocalGroundedConsultant({
    db,
    sessionId,
    message: 'I want to buy an SUV under 15 lakhs.',
    history,
  });
  assert.match(turn1.reply, /city driving|highway/i);
  history.push({ role: 'user', content: 'I want to buy an SUV under 15 lakhs.' });
  history.push({ role: 'assistant', content: turn1.reply });

  const turn2 = runLocalGroundedConsultant({
    db,
    sessionId,
    message: 'Mostly Bangalore traffic, but sometimes highway trips.',
    history,
  });
  assert.match(turn2.reply, /city comfort|highway stability/i);
  assert.match(turn2.reply, /petrol|diesel|fuel/i);
  history.push({ role: 'user', content: 'Mostly Bangalore traffic, but sometimes highway trips.' });
  history.push({ role: 'assistant', content: turn2.reply });

  const turn3 = runLocalGroundedConsultant({
    db,
    sessionId,
    message: 'Compare Hyundai Creta and Kia Seltos.',
    history,
  });
  assert.equal(turn3.actions[0].action, 'compare_vehicles');
  assert.equal(turn3.uiDirectives[0].view, 'compare');
});
